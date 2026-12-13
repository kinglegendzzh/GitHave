import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

import { verifyCcSwitchCoreBundle } from '../../../scripts/agent-toolchains/build-cc-switch-core.mjs'
import { acquireLockedAsset } from '../../../scripts/agent-toolchains/acquire-asset.mjs'
import { verifyLockedAssetDirectory } from '../../../scripts/agent-toolchains/verify-lock.mjs'
import {
  createAppPrivateManagedCliAuthorityComposition,
  createLocalAgentCliProbeDriver,
  probeAgentCliCompatibility,
  validateAgentCliCompatibilityLock
} from '../paperclip/agentCliCompatibilityLock.js'
import { createAdapterRuntimeResolver } from './AdapterRuntimeResolver.js'
import { createAgentCliAuthenticationProbe } from './AgentCliAuthenticationProbe.js'
import { createAgentCliLoginHandoff } from './AgentCliLoginHandoff.js'
import { createAgentToolchainController } from './AgentToolchainController.js'
import { createAgentToolchainTransactionManager } from './AgentToolchainTransactionManager.js'
import { createCcSwitchCoreManager } from './CcSwitchCoreManager.js'
import {
  AGENT_TOOLCHAIN_CLI_IDS,
  MANAGED_AGENT_TOOL_IDS,
  loadLockedToolRegistry
} from './LockedToolRegistry.js'
import { createPrivateToolStore } from './PrivateToolStore.js'
import { createLockedAssetExtractor, createLockedProbeDriver } from './LockedToolRuntime.js'
import { createToolchainJournal } from './ToolchainJournal.js'
import { createToolMutationLeaseRegistry } from './ToolMutationLeaseRegistry.js'
import { frozenClone } from './durableJson.js'
import { resolveAgentToolchainPlatformId } from './hostPlatform.js'

export class AgentToolchainMainServiceError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentToolchainMainServiceError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentToolchainMainServiceError(code, message)
}

function requireAbsoluteDirectory(directory, label, { create = false } = {}) {
  if (
    typeof directory !== 'string' ||
    !path.isAbsolute(directory) ||
    directory === path.parse(directory).root
  ) {
    fail('AGENT_TOOLCHAIN_SERVICE_INVALID', `${label} must be a non-root absolute directory`)
  }
  if (create) fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  let stat
  try {
    stat = fs.lstatSync(directory)
  } catch {
    fail('AGENT_TOOLCHAIN_SERVICE_INVALID', `${label} is absent`)
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('AGENT_TOOLCHAIN_SERVICE_INVALID', `${label} is unsafe`)
  }
  return fs.realpathSync(directory)
}

function safeFileSize(fileName) {
  try {
    const stat = fs.lstatSync(fileName)
    return stat.isFile() && !stat.isSymbolicLink() ? stat.size : null
  } catch {
    return null
  }
}

function unavailableCcSwitchManager(code = 'CC_SWITCH_CORE_UNAVAILABLE') {
  return Object.freeze({
    snapshot: () =>
      Object.freeze({ status: 'unavailable', generation: null, diagnosticCode: code }),
    async request() {
      const error = new Error('CC Switch Core is unavailable')
      error.code = code
      throw error
    },
    async mutate() {
      const error = new Error('CC Switch Core is unavailable')
      error.code = code
      throw error
    },
    async stop() {
      return Object.freeze({ status: 'stopped' })
    }
  })
}

export function createExternalCcSwitchWriterProbe({
  execFileSyncImpl = execFileSync,
  platform = process.platform,
  processId = process.pid
} = {}) {
  if (typeof execFileSyncImpl !== 'function') {
    fail('AGENT_TOOLCHAIN_SERVICE_INVALID', 'External writer probe authority is invalid')
  }
  return async function probe() {
    if (!['darwin', 'win32'].includes(platform)) {
      return Object.freeze({ status: 'blocked', writerId: 'unsupported-platform' })
    }
    let output
    try {
      const command = platform === 'win32' ? 'tasklist.exe' : '/bin/ps'
      const args = platform === 'win32' ? ['/FO', 'CSV', '/NH'] : ['-axo', 'pid=,comm=']
      output = execFileSyncImpl(command, args, {
        encoding: 'utf8',
        env:
          platform === 'win32'
            ? {
                SystemRoot: process.env.SystemRoot ?? '',
                PATH: process.env.SystemRoot ? `${process.env.SystemRoot}\\System32` : ''
              }
            : { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
        maxBuffer: 1024 * 1024,
        shell: false,
        timeout: 2_000
      })
    } catch {
      return Object.freeze({ status: 'blocked', writerId: 'probe-unavailable' })
    }
    for (const line of output.split(/\r?\n/u)) {
      const match =
        platform === 'win32'
          ? line.trim().match(/^"([^"]+)","(\d+)"/u)
          : line.trim().match(/^(\d+)\s+(.+)$/u)
      if (!match) continue
      const pid = Number(platform === 'win32' ? match[2] : match[1])
      const commandValue = platform === 'win32' ? match[1] : match[2]
      if (pid === processId) continue
      const command = path
        .basename(commandValue)
        .toLowerCase()
        .replace(/\.exe$/u, '')
      if (
        (command.includes('ccswitch') || command.includes('cc-switch')) &&
        command !== 'githave-cc-switch-core'
      ) {
        return Object.freeze({ status: 'blocked', writerId: `pid-${pid}` })
      }
    }
    return Object.freeze({ status: 'clear', writerId: null })
  }
}

export function createAgentToolchainMainService({
  repositoryRoot,
  resourceRoot,
  userDataRoot,
  ccSwitchCoreRoot,
  paperclipProbe,
  paperclipMetadata,
  compatibilityLock,
  onProgress = () => undefined,
  requestIdFactory,
  externalWriterProbe,
  authenticationProbe,
  openPath,
  platformId = resolveAgentToolchainPlatformId()
} = {}) {
  const canonicalRepositoryRoot = requireAbsoluteDirectory(repositoryRoot, 'Repository root')
  const canonicalResourceRoot = requireAbsoluteDirectory(resourceRoot, 'Resource root')
  const canonicalUserDataRoot = requireAbsoluteDirectory(userDataRoot, 'User data root', {
    create: true
  })
  if (
    typeof paperclipProbe !== 'function' ||
    typeof onProgress !== 'function' ||
    typeof requestIdFactory !== 'function' ||
    typeof openPath !== 'function' ||
    compatibilityLock === null ||
    typeof compatibilityLock !== 'object' ||
    paperclipMetadata === null ||
    typeof paperclipMetadata !== 'object'
  ) {
    fail('AGENT_TOOLCHAIN_SERVICE_INVALID', 'Service dependencies are incomplete')
  }
  const cliCompatibilityLock = validateAgentCliCompatibilityLock(compatibilityLock)

  const packagedRegistryPath = path.join(
    canonicalResourceRoot,
    'agent-toolchains',
    'agent-toolchains.lock.json'
  )
  const registryPath = fs.existsSync(packagedRegistryPath)
    ? packagedRegistryPath
    : path.join(canonicalRepositoryRoot, 'config', 'agent-toolchains.lock.json')
  const registryAuthorityRoot =
    registryPath === packagedRegistryPath ? canonicalResourceRoot : canonicalRepositoryRoot
  const registry = loadLockedToolRegistry({
    repositoryRoot: registryAuthorityRoot,
    lockPath: registryPath
  })
  const privateRoot = path.join(canonicalUserDataRoot, 'agent-toolchains')
  const store = createPrivateToolStore({
    binaryRoot: path.join(privateRoot, 'runtimes'),
    userDataRoot: path.join(privateRoot, 'tool-data'),
    allowedToolIds: MANAGED_AGENT_TOOL_IDS
  })
  const leases = createToolMutationLeaseRegistry({ allowedToolIds: registry.toolIds })
  const packagedNoticeRoot = path.join(canonicalResourceRoot, 'agent-toolchains', 'notices')
  const noticeRoot = fs.existsSync(packagedNoticeRoot)
    ? packagedNoticeRoot
    : path.join(canonicalRepositoryRoot, 'third_party', 'agent-toolchains')
  const journal = createToolchainJournal({
    journalRoot: path.join(privateRoot, 'journal'),
    allowedToolIds: MANAGED_AGENT_TOOL_IDS
  })
  const extractor = createLockedAssetExtractor({
    registry,
    noticeRoot,
    npmCacheRoot: path.join(privateRoot, 'npm-cache'),
    platformId
  })
  const probeHome = requireAbsoluteDirectory(path.join(privateRoot, 'probe-home'), 'Probe home', {
    create: true
  })
  const probeDriver = createLockedProbeDriver({ probeHome })
  const externalProbeDriver = createLocalAgentCliProbeDriver()
  const authProbe = authenticationProbe ?? createAgentCliAuthenticationProbe()
  const loginHandoff = createAgentCliLoginHandoff({
    handoffRoot: path.join(privateRoot, 'login-handoff'),
    openPath
  })
  if (typeof authProbe?.inspect !== 'function') {
    fail('AGENT_TOOLCHAIN_SERVICE_INVALID', 'Authentication probe is unavailable')
  }
  const transactionManager = createAgentToolchainTransactionManager({
    registry,
    store,
    journal,
    leases,
    assetAcquirer: (input) =>
      acquireLockedAsset({
        ...input,
        downloadRoot: path.join(privateRoot, 'downloads')
      }),
    extractor,
    assetVerifier: verifyLockedAssetDirectory,
    probeDriver,
    idFactory: (kind) => `${kind}-${requestIdFactory()}`,
    clock: () => new Date().toISOString()
  })
  for (const toolId of MANAGED_AGENT_TOOL_IDS) {
    const selection = registry.select(toolId, platformId)
    if (selection.platform.availability === 'locked_assets') transactionManager.recover(toolId)
  }

  const coreBundleRoot =
    typeof ccSwitchCoreRoot === 'string' && ccSwitchCoreRoot.length > 0
      ? ccSwitchCoreRoot
      : path.join(canonicalResourceRoot, 'cc-switch-core')
  const packagedCoreLock = path.join(
    canonicalResourceRoot,
    'agent-toolchains',
    'cc-switch-core.lock.json'
  )
  const coreLockPath = fs.existsSync(packagedCoreLock)
    ? packagedCoreLock
    : path.join(canonicalRepositoryRoot, 'config', 'cc-switch-core.lock.json')
  const coreLockAuthorityRoot =
    coreLockPath === packagedCoreLock ? canonicalResourceRoot : canonicalRepositoryRoot
  const coreHostPlatform = platformId.startsWith('win32-') ? 'win32' : 'darwin'
  let coreVerification = null
  let coreVerificationError = null
  try {
    coreVerification = verifyCcSwitchCoreBundle({
      bundleRoot: coreBundleRoot,
      repositoryRoot: coreLockAuthorityRoot,
      lockPath: coreLockPath,
      platformId
    })
  } catch (error) {
    coreVerificationError = error?.code ?? 'CC_SWITCH_CORE_UNAVAILABLE'
  }
  const ccSwitchManager =
    coreVerification === null
      ? unavailableCcSwitchManager(coreVerificationError)
      : createCcSwitchCoreManager({
          launch: {
            command: coreVerification.executablePath,
            args: [],
            bundleDigest: coreVerification.bundleDigest
          },
          dataRoot: path.join(privateRoot, 'cc-switch'),
          verifyBundle: async () => {
            const verified = verifyCcSwitchCoreBundle({
              bundleRoot: coreBundleRoot,
              repositoryRoot: coreLockAuthorityRoot,
              lockPath: coreLockPath,
              platformId
            })
            return Object.freeze({
              bundleDigest: verified.bundleDigest,
              executablePath: verified.executablePath
            })
          },
          externalWriterProbe:
            externalWriterProbe ??
            createExternalCcSwitchWriterProbe({ platform: coreHostPlatform }),
          requestIdFactory,
          platform: coreHostPlatform
        })

  const authorityHandles = new Set()

  function managedCompatibilityDriver(toolId, active) {
    const policy = cliCompatibilityLock.clis[toolId]?.distributionPolicy
    if (policy === undefined) {
      fail('AGENT_TOOLCHAIN_RUNTIME_UNSUPPORTED', 'Managed tool has no Paperclip adapter')
    }
    const distribution = frozenClone({
      packageName: policy.packageName,
      publisher: policy.publisher,
      registry: policy.registry,
      provenance: `${policy.provenancePrefix}@${active.receipt.version}`,
      artifactDigest: active.receipt.entrypointDigest
    })
    return Object.freeze({
      async locate() {
        return Object.freeze({ executablePath: active.entrypointPath, distribution })
      },
      run: probeDriver.run
    })
  }

  async function evaluateManagedCli(toolId) {
    const active = store.inspectActive(toolId)
    if (active === null)
      return Object.freeze({ active: null, compatibility: null, authentication: null })
    const compatibility = await probeAgentCliCompatibility(cliCompatibilityLock, {
      cliId: toolId,
      platform: platformId,
      driver: managedCompatibilityDriver(toolId, active)
    })
    const authentication =
      compatibility.status === 'verified'
        ? await authProbe.inspect({ toolId, executablePath: active.entrypointPath })
        : null
    return Object.freeze({ active, compatibility, authentication })
  }

  async function evaluateExternalCli(toolId) {
    const compatibility = await probeAgentCliCompatibility(cliCompatibilityLock, {
      cliId: toolId,
      platform: platformId,
      driver: externalProbeDriver
    })
    const authentication =
      compatibility.status === 'verified'
        ? await authProbe.inspect({ toolId, executablePath: compatibility.executablePath })
        : null
    return Object.freeze({ active: null, compatibility, authentication })
  }

  async function evaluateAvailableCli(toolId) {
    const managed = await evaluateManagedCli(toolId)
    return managed.active === null ? evaluateExternalCli(toolId) : managed
  }

  async function evaluateManagedHarness(toolId) {
    const active = store.inspectActive(toolId)
    if (active === null) return Object.freeze({ active: null, healthy: false })
    const selection = registry.select(toolId, platformId)
    const channel = selection.platform.channels.stable
    if (selection.tool.category !== 'agent_harness' || channel === undefined) {
      fail('AGENT_TOOLCHAIN_RUNTIME_UNSUPPORTED', 'Managed tool is not a locked standalone harness')
    }
    const result = await probeDriver.run({
      executablePath: active.entrypointPath,
      argv: [...channel.probe.argv],
      env: {},
      shell: false,
      timeoutMs: channel.probe.timeoutMs,
      maxOutputBytes: channel.probe.maxOutputBytes
    })
    const output = channel.probe.outputStream === 'stdout' ? result.stdout : result.stderr
    const healthy =
      result.exitCode === 0 &&
      result.signal === null &&
      Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) <=
        channel.probe.maxOutputBytes &&
      new RegExp(channel.probe.outputRegex, 'u').test(output)
    return Object.freeze({ active, healthy })
  }

  async function releaseAuthorityHandles() {
    const handles = [...authorityHandles]
    authorityHandles.clear()
    for (const handle of handles) handle.release()
  }

  async function provisionManagedCliAuthorities(input) {
    await releaseAuthorityHandles()
    const results = {}
    for (const toolId of AGENT_TOOLCHAIN_CLI_IDS) {
      const selection = registry.select(toolId, platformId)
      if (selection.platform.availability !== 'locked_assets') {
        results[toolId] = Object.freeze({
          cliId: toolId,
          status:
            selection.platform.availability === 'unsupported'
              ? 'unsupported'
              : 'external_prerequisite',
          reason:
            selection.platform.availability === 'unsupported'
              ? 'managed_asset_unsupported'
              : 'managed_runtime_unavailable'
        })
        continue
      }
      let evaluated
      try {
        evaluated = await evaluateAvailableCli(toolId)
      } catch (error) {
        results[toolId] = Object.freeze({
          cliId: toolId,
          status: 'external_prerequisite',
          reason: error?.code ?? 'managed_runtime_invalid'
        })
        continue
      }
      if (evaluated.compatibility?.status !== 'verified') {
        results[toolId] = Object.freeze({
          cliId: toolId,
          status: 'external_prerequisite',
          reason: 'managed_runtime_absent'
        })
        continue
      }
      if (evaluated.authentication?.status !== 'authenticated') {
        results[toolId] = Object.freeze({
          cliId: toolId,
          status: 'external_prerequisite',
          reason: 'authentication_required'
        })
        continue
      }
      const resolver = createAdapterRuntimeResolver({
        compatibilityLock: cliCompatibilityLock,
        privateToolStore: store,
        leaseRegistry: leases,
        externalAuthorityBinding: {
          runtimeManifestDigest: input.runtimeManifestDigest,
          sourceLockDigest: input.sourceLockDigest
        }
      })
      let handle
      try {
        handle = resolver.resolve({
          toolId,
          source: evaluated.active === null ? 'external_adopted' : 'managed',
          compatibilityResult: evaluated.compatibility,
          authentication: {
            status: 'authenticated',
            evidenceDigest: evaluated.authentication.evidenceDigest
          },
          ownerId: `paperclip-${input.generation}-${toolId}`,
          generation: input.generation
        })
        await input.install(handle.authorityReceipt)
        authorityHandles.add(handle)
        results[toolId] = Object.freeze({ cliId: toolId, status: 'verified', reason: null })
      } catch (error) {
        handle?.release()
        results[toolId] = Object.freeze({
          cliId: toolId,
          status: 'external_prerequisite',
          reason: error?.code ?? 'authority_install_failed'
        })
      }
    }
    return frozenClone(results)
  }

  const managedCliAuthority = createAppPrivateManagedCliAuthorityComposition({
    provision: provisionManagedCliAuthorities,
    release: releaseAuthorityHandles
  })

  async function observe(toolId, selection = registry.select(toolId, platformId)) {
    const leaseState = leases.inspect(toolId)
    const activeLeaseCount = leaseState.runLeaseCount + (leaseState.mutation === null ? 0 : 1)
    const standaloneHarness = selection.tool.category === 'agent_harness'
    if (toolId === 'paperclip') {
      let ready = false
      try {
        ready = (await paperclipProbe()) === true
      } catch {
        ready = false
      }
      return frozenClone({
        facts: {
          adapterStatus: 'available',
          runtimeStatus: ready ? 'embedded' : 'absent',
          authStatus: 'not_required',
          healthStatus: ready ? 'ready' : 'failed',
          updateStatus: 'not_applicable',
          installedReceiptDigest: null,
          observedReceiptDigest: null,
          activeLeaseCount
        },
        metadata: {
          version: paperclipMetadata.version ?? null,
          license: paperclipMetadata.license ?? null,
          diskBytes: paperclipMetadata.diskBytes ?? null,
          lastVerifiedAt: paperclipMetadata.lastVerifiedAt ?? null,
          authority: 'paperclip_epoch'
        }
      })
    }
    if (toolId === 'cc-switch') {
      const managerState = ccSwitchManager.snapshot()
      const available = coreVerification !== null
      return frozenClone({
        facts: {
          adapterStatus: 'not_applicable',
          runtimeStatus: available ? 'embedded' : 'absent',
          authStatus: 'not_required',
          healthStatus:
            available && managerState.status !== 'recovery_required' ? 'ready' : 'failed',
          updateStatus: 'not_applicable',
          installedReceiptDigest: null,
          observedReceiptDigest: null,
          activeLeaseCount
        },
        metadata: {
          version: coreVerification?.coreVersion ?? null,
          license: available ? 'MIT' : null,
          diskBytes:
            coreVerification === null ? null : safeFileSize(coreVerification.executablePath),
          lastVerifiedAt: null,
          authority: 'cc_switch_core'
        }
      })
    }

    if (selection.platform.availability === 'unsupported') {
      return frozenClone({
        facts: {
          adapterStatus: 'unavailable',
          runtimeStatus: 'unsupported',
          authStatus: 'unknown',
          healthStatus: 'unchecked',
          updateStatus: 'not_applicable',
          installedReceiptDigest: null,
          observedReceiptDigest: null,
          activeLeaseCount
        },
        metadata: {
          version: null,
          license: null,
          diskBytes: null,
          lastVerifiedAt: null,
          authority: 'upstream_relocatable_asset_unavailable'
        }
      })
    }

    const stableChannel = selection.platform.channels.stable

    try {
      const active = store.inspectActive(toolId)
      if (active === null) {
        let external = null
        if (!standaloneHarness) {
          try {
            external = await evaluateExternalCli(toolId)
          } catch {
            external = null
          }
        }
        if (external?.compatibility?.status === 'verified') {
          const externalAuth = external.authentication?.status ?? 'unknown'
          return frozenClone({
            facts: {
              adapterStatus: 'available',
              runtimeStatus: 'external_adopted',
              authStatus: externalAuth,
              healthStatus: 'ready',
              updateStatus: 'not_applicable',
              installedReceiptDigest: null,
              observedReceiptDigest: null,
              activeLeaseCount
            },
            metadata: {
              version: external.compatibility.exactVersion,
              license: stableChannel?.license.spdx ?? null,
              diskBytes: safeFileSize(external.compatibility.executablePath),
              lastVerifiedAt: null,
              authority: 'external_read_only'
            }
          })
        }
        return frozenClone({
          facts: {
            adapterStatus: standaloneHarness ? 'not_applicable' : 'available',
            runtimeStatus: 'absent',
            authStatus: standaloneHarness ? 'not_required' : 'unknown',
            healthStatus: 'unchecked',
            updateStatus: 'unknown',
            installedReceiptDigest: null,
            observedReceiptDigest: null,
            activeLeaseCount
          },
          metadata: {
            version: stableChannel?.version ?? null,
            license: stableChannel?.license.spdx ?? null,
            diskBytes: null,
            lastVerifiedAt: null,
            authority: 'managed_private'
          }
        })
      }
      let evaluated
      try {
        evaluated = standaloneHarness
          ? await evaluateManagedHarness(toolId)
          : await evaluateManagedCli(toolId)
      } catch (error) {
        return frozenClone({
          facts: {
            adapterStatus: standaloneHarness ? 'not_applicable' : 'available',
            runtimeStatus: 'repair_required',
            authStatus: standaloneHarness ? 'not_required' : 'unknown',
            healthStatus: 'failed',
            updateStatus: 'blocked',
            installedReceiptDigest: active.pointer.receiptDigest,
            observedReceiptDigest: active.receiptDigest,
            activeLeaseCount
          },
          metadata: {
            version: active.receipt.version,
            license: stableChannel?.license.spdx ?? null,
            diskBytes: active.receipt.fileIdentity.size,
            lastVerifiedAt: active.receipt.updatedAt,
            authority: error?.code ?? 'managed_private_probe_failed'
          }
        })
      }
      const healthy = standaloneHarness
        ? evaluated.healthy
        : evaluated.compatibility?.status === 'verified'
      return frozenClone({
        facts: {
          adapterStatus: standaloneHarness ? 'not_applicable' : 'available',
          runtimeStatus: 'installed',
          authStatus: standaloneHarness
            ? 'not_required'
            : healthy
              ? (evaluated.authentication?.status ?? 'unknown')
              : 'unknown',
          healthStatus: healthy ? 'ready' : 'failed',
          updateStatus: 'current',
          installedReceiptDigest: active.pointer.receiptDigest,
          observedReceiptDigest: active.receiptDigest,
          activeLeaseCount
        },
        metadata: {
          version: active.receipt.version,
          license: stableChannel?.license.spdx ?? null,
          diskBytes: active.receipt.fileIdentity.size,
          lastVerifiedAt: active.receipt.updatedAt,
          authority: 'managed_private'
        }
      })
    } catch (error) {
      return frozenClone({
        facts: {
          adapterStatus: standaloneHarness ? 'not_applicable' : 'available',
          runtimeStatus: 'repair_required',
          authStatus: standaloneHarness ? 'not_required' : 'unknown',
          healthStatus: 'failed',
          updateStatus: 'blocked',
          installedReceiptDigest: null,
          observedReceiptDigest: null,
          activeLeaseCount
        },
        metadata: {
          version: null,
          license: null,
          diskBytes: null,
          lastVerifiedAt: null,
          authority: error?.code ?? 'managed_private_invalid'
        }
      })
    }
  }

  async function verifyTool(input) {
    if (input.toolId === 'paperclip') {
      if ((await paperclipProbe()) !== true)
        fail('PAPERCLIP_RUNTIME_UNAVAILABLE', 'Paperclip runtime is unavailable')
      return Object.freeze({ state: 'verified', toolId: input.toolId })
    }
    if (input.toolId === 'cc-switch') {
      const result = await ccSwitchManager.request('system.snapshot', {})
      return Object.freeze({
        state: 'verified',
        toolId: input.toolId,
        generation: result.generation
      })
    }
    if (registry.select(input.toolId, platformId).tool.category === 'agent_harness') {
      const evaluated = await evaluateManagedHarness(input.toolId)
      if (evaluated.active === null || !evaluated.healthy) {
        fail('AGENT_TOOLCHAIN_RUNTIME_DRIFT', 'Managed harness probe failed')
      }
      return Object.freeze({
        state: 'verified',
        toolId: input.toolId,
        version: evaluated.active.receipt.version,
        source: 'managed',
        authStatus: 'not_required'
      })
    }
    const evaluated = await evaluateAvailableCli(input.toolId)
    if (evaluated.compatibility?.status !== 'verified') {
      fail('AGENT_TOOLCHAIN_RUNTIME_DRIFT', 'Managed tool probe failed')
    }
    return Object.freeze({
      state: 'verified',
      toolId: input.toolId,
      version: evaluated.active?.receipt.version ?? evaluated.compatibility.exactVersion,
      source: evaluated.active === null ? 'external_adopted' : 'managed',
      authStatus: evaluated.authentication?.status ?? 'unknown'
    })
  }

  function uninstallTool(input) {
    return transactionManager.uninstall({ toolId: input.toolId })
  }

  function purgeTool(input) {
    return transactionManager.purge({ toolId: input.toolId, confirmation: input.confirmation })
  }

  function rollbackTool(input) {
    return transactionManager.rollback({ toolId: input.toolId })
  }

  async function installTool(input) {
    if (input.action === 'repair') {
      const pointer = store.readPointer(input.toolId, 'active')
      if (pointer !== null) {
        store.removeManagedRuntime({ toolId: input.toolId, version: pointer.version })
      }
    }
    return transactionManager.install({
      toolId: input.toolId,
      platformId,
      channelId: input.channelId
    })
  }

  async function loginTool(input) {
    const active = store.inspectActive(input.toolId)
    if (active === null) fail('AGENT_TOOLCHAIN_RUNTIME_ABSENT', 'Managed tool is absent')
    return loginHandoff.launch({ toolId: input.toolId, executablePath: active.entrypointPath })
  }

  const controller = createAgentToolchainController({
    registry,
    factsProvider: observe,
    actionHandlers: {
      install: installTool,
      install_managed: installTool,
      verify: verifyTool,
      login: loginTool,
      repair: installTool,
      update: installTool,
      rollback: rollbackTool,
      uninstall_preserve_data: uninstallTool,
      purge: purgeTool
    },
    ccSwitchManager,
    onProgress,
    platformId
  })

  return Object.freeze({
    controller,
    registryDigest: registry.registryDigest,
    managedCliAuthority,
    ccSwitchState: () => ccSwitchManager.snapshot(),
    async stop() {
      await releaseAuthorityHandles()
      return ccSwitchManager.stop()
    }
  })
}
