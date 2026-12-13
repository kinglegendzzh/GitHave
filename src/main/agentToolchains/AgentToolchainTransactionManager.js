import path from 'node:path'
import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u

export class AgentToolchainTransactionError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentToolchainTransactionError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentToolchainTransactionError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('TOOLCHAIN_TRANSACTION_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('TOOLCHAIN_TRANSACTION_INVALID', `${label} has unknown or missing fields`)
  }
}

function validateAcquisition(value, selection, input) {
  exactKeys(
    value,
    [
      'toolId',
      'platformId',
      'channelId',
      'version',
      'artifactPath',
      'artifactDigest',
      'byteLength',
      'registryDigest'
    ],
    'asset acquisition receipt'
  )
  if (
    value.toolId !== input.toolId ||
    value.platformId !== input.platformId ||
    value.channelId !== input.channelId ||
    value.version !== selection.platform.channels[input.channelId].version ||
    typeof value.artifactPath !== 'string' ||
    !path.isAbsolute(value.artifactPath) ||
    value.artifactDigest !== selection.platform.channels[input.channelId].sha256 ||
    value.byteLength !== selection.platform.channels[input.channelId].byteLength ||
    value.registryDigest !== selection.registryDigest
  ) {
    fail('TOOLCHAIN_TRANSACTION_INVALID', 'Asset acquisition receipt drifted')
  }
}

function validateProbeResult(result, probe) {
  exactKeys(result, ['exitCode', 'signal', 'stdout', 'stderr'], 'tool probe result')
  if (
    result.exitCode !== 0 ||
    result.signal !== null ||
    typeof result.stdout !== 'string' ||
    typeof result.stderr !== 'string' ||
    Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) > probe.maxOutputBytes
  ) {
    fail('TOOLCHAIN_PROBE_FAILED', 'Managed tool probe failed')
  }
  const selected = probe.outputStream === 'stdout' ? result.stdout : result.stderr
  const expression = new RegExp(probe.outputRegex, 'u')
  if (!expression.test(selected))
    fail('TOOLCHAIN_PROBE_FAILED', 'Managed tool probe output drifted')
}

function failureCode(error) {
  if (error?.code === 'TOOLCHAIN_PROBE_FAILED') return 'probe_failed'
  if (error?.code === 'TOOLCHAIN_ASSET_INVALID') return 'asset_invalid'
  if (error?.code === 'TOOLCHAIN_IN_USE') return 'in_use'
  return 'transaction_failed'
}

export function createAgentToolchainTransactionManager({
  registry,
  store,
  journal,
  leases,
  assetAcquirer,
  extractor,
  assetVerifier,
  probeDriver,
  idFactory,
  clock
} = {}) {
  if (
    registry === null ||
    typeof registry?.select !== 'function' ||
    typeof store?.prepareStaging !== 'function' ||
    typeof store?.promoteVersion !== 'function' ||
    typeof journal?.write !== 'function' ||
    typeof leases?.acquireMutationLease !== 'function' ||
    typeof assetAcquirer !== 'function' ||
    typeof extractor?.extract !== 'function' ||
    typeof assetVerifier !== 'function' ||
    typeof probeDriver?.run !== 'function' ||
    typeof idFactory !== 'function' ||
    typeof clock !== 'function'
  ) {
    fail('TOOLCHAIN_TRANSACTION_INVALID', 'Transaction manager dependencies are incomplete')
  }

  function now() {
    const value = clock()
    if (
      typeof value !== 'string' ||
      Number.isNaN(Date.parse(value)) ||
      new Date(value).toISOString() !== value
    ) {
      fail('TOOLCHAIN_TRANSACTION_INVALID', 'Transaction clock is invalid')
    }
    return value
  }

  function journalRecord(base, state, manifestDigest = null, errorCode = null) {
    return {
      journalSchemaVersion: 1,
      attemptId: base.attemptId,
      toolId: base.toolId,
      platformId: base.platformId,
      channelId: base.channelId,
      version: base.version,
      registryDigest: base.registryDigest,
      artifactDigest: base.artifactDigest,
      manifestDigest,
      state,
      previousVersion: base.previousVersion,
      failureCode: errorCode,
      updatedAt: now()
    }
  }

  async function install(input) {
    exactKeys(input, ['toolId', 'platformId', 'channelId'], 'install input')
    const selection = registry.select(input.toolId, input.platformId)
    if (selection.platform.availability !== 'locked_assets') {
      fail('TOOLCHAIN_INSTALL_FORBIDDEN', 'Tool does not have a locked install asset')
    }
    const channel = selection.platform.channels[input.channelId]
    if (channel === undefined) fail('TOOLCHAIN_INSTALL_FORBIDDEN', 'Tool channel is not locked')
    const attemptId = idFactory('attempt')
    const installationId = idFactory('installation')
    if (!ID_PATTERN.test(attemptId) || !ID_PATTERN.test(installationId)) {
      fail('TOOLCHAIN_TRANSACTION_INVALID', 'Transaction IDs are invalid')
    }
    const lease = leases.acquireMutationLease({
      toolId: input.toolId,
      action: store.readPointer(input.toolId, 'active') === null ? 'install' : 'update',
      ownerId: attemptId
    })
    let base = null
    let manifestDigest = null
    let stagingPrepared = false
    try {
      const previous = store.readPointer(input.toolId, 'active')
      const acquisition = await assetAcquirer({
        registry,
        toolId: input.toolId,
        platformId: input.platformId,
        channelId: input.channelId
      })
      validateAcquisition(acquisition, selection, input)
      base = {
        attemptId,
        toolId: input.toolId,
        platformId: input.platformId,
        channelId: input.channelId,
        version: channel.version,
        registryDigest: selection.registryDigest,
        artifactDigest: acquisition.artifactDigest,
        previousVersion: previous?.version ?? null
      }
      journal.write(journalRecord(base, 'downloaded'))
      journal.write(journalRecord(base, 'verified'))
      const staging = store.prepareStaging({ toolId: input.toolId, attemptId })
      stagingPrepared = true
      await extractor.extract({
        toolId: input.toolId,
        version: channel.version,
        artifactPath: acquisition.artifactPath,
        assetName: channel.assetName,
        stagingPath: staging.stagingPath
      })
      const verified = assetVerifier({
        registry,
        toolId: input.toolId,
        platformId: input.platformId,
        channelId: input.channelId,
        assetRoot: staging.stagingPath
      })
      manifestDigest = verified.manifestDigest
      if (
        !SHA256_PATTERN.test(manifestDigest) ||
        verified.registryDigest !== selection.registryDigest
      ) {
        fail('TOOLCHAIN_TRANSACTION_INVALID', 'Verified asset receipt drifted')
      }
      journal.write(journalRecord(base, 'staged', manifestDigest))
      const entrypointPath = path.join(staging.stagingPath, channel.entrypoint)
      const probeResult = await probeDriver.run({
        executablePath: entrypointPath,
        argv: [...channel.probe.argv],
        env: {},
        shell: false,
        timeoutMs: channel.probe.timeoutMs,
        maxOutputBytes: channel.probe.maxOutputBytes
      })
      validateProbeResult(probeResult, channel.probe)
      journal.write(journalRecord(base, 'probed', manifestDigest))
      const entrypointRecord = channel.files.find((file) => file.path === channel.entrypoint)
      const promoted = store.promoteVersion({
        toolId: input.toolId,
        platformId: input.platformId,
        version: channel.version,
        attemptId,
        installationId,
        registryDigest: selection.registryDigest,
        manifestDigest,
        entrypoint: channel.entrypoint,
        entrypointDigest: entrypointRecord.sha256,
        updatedAt: now()
      })
      stagingPrepared = false
      journal.write(journalRecord(base, 'promoted', manifestDigest))
      return frozenClone({
        state: 'promoted',
        toolId: input.toolId,
        version: channel.version,
        installationId,
        entrypointPath: promoted.entrypointPath,
        manifestDigest
      })
    } catch (error) {
      if (stagingPrepared) {
        try {
          store.cleanupStaging({ toolId: input.toolId, attemptId })
        } catch {
          // The journal remains the recovery authority if cleanup itself fails.
        }
      }
      if (base !== null) {
        try {
          journal.write(journalRecord(base, 'failed', manifestDigest, failureCode(error)))
        } catch {
          // Preserve the original failure; corrupt journal handling is fail closed on restart.
        }
      }
      throw error
    } finally {
      lease.release()
    }
  }

  function uninstall(input) {
    exactKeys(input, ['toolId'], 'uninstall input')
    const lease = leases.acquireMutationLease({
      toolId: input.toolId,
      action: 'uninstall',
      ownerId: `uninstall-${input.toolId}`
    })
    try {
      const active = store.inspectActive(input.toolId)
      if (active === null) return frozenClone({ toolId: input.toolId, state: 'absent' })
      store.removeManagedRuntime({ toolId: input.toolId, version: active.receipt.version })
      return frozenClone({ toolId: input.toolId, state: 'uninstalled', userDataPreserved: true })
    } finally {
      lease.release()
    }
  }

  function purge(input) {
    exactKeys(input, ['toolId', 'confirmation'], 'purge input')
    const lease = leases.acquireMutationLease({
      toolId: input.toolId,
      action: 'purge',
      ownerId: `purge-${input.toolId}`
    })
    try {
      return store.purgeUserData(input)
    } finally {
      lease.release()
    }
  }

  function rollback(input) {
    exactKeys(input, ['toolId'], 'rollback input')
    const predecessor = store.readPointer(input.toolId, 'predecessor')
    if (predecessor === null)
      fail('TOOLCHAIN_ROLLBACK_UNAVAILABLE', 'No verified predecessor exists')
    const lease = leases.acquireMutationLease({
      toolId: input.toolId,
      action: 'rollback',
      ownerId: `rollback-${input.toolId}`
    })
    try {
      const activated = store.activateVersion({
        toolId: input.toolId,
        version: predecessor.version,
        updatedAt: now()
      })
      return frozenClone({ toolId: input.toolId, state: 'rolled_back', version: activated.version })
    } finally {
      lease.release()
    }
  }

  function recover(toolId) {
    const plan = journal.recoveryPlan(toolId)
    if (plan.action === 'none') return plan
    store.cleanupStaging({ toolId, attemptId: plan.attemptId })
    return frozenClone({ action: 'cleaned_partial_attempt', attemptId: plan.attemptId })
  }

  return Object.freeze({ install, uninstall, purge, rollback, recover })
}
