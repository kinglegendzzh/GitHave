import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

import { createDarwinInstallerAdapter } from '../../src/main/paperclip/DarwinInstallerAdapter.js'
import { createInstallerAdapterRegistry } from '../../src/main/paperclip/InstallerAdapter.js'
import { createLinuxInstallerAdapter } from '../../src/main/paperclip/LinuxInstallerAdapter.js'
import { createPaperclipInstallerGate } from '../../src/main/paperclip/PaperclipInstallerGate.js'
import { createPaperclipUpgradeCoordinator } from '../../src/main/paperclip/PaperclipUpgradeCoordinator.js'
import { createUpgradeJournal } from '../../src/main/paperclip/UpgradeJournal.js'
import { createWindowsInstallerAdapter } from '../../src/main/paperclip/WindowsInstallerAdapter.js'
import { packageArtifact } from './package-artifact.mjs'
import { inspectMacRelease, MAC_PUBLISHER_POLICY } from './verify-mac-release.mjs'
import { verifyActualPackagedHostResourcesWithArtifact } from './verify-packaged-host-resources.mjs'

const OPTION_KEYS = Object.freeze(['arch', 'descriptorOut', 'mode', 'offline', 'platform'])
const PLAN_KEYS = Object.freeze([
  'cacheDirectory',
  'descriptorPath',
  'outputDirectory',
  'repositoryRoot',
  'runtimeRoot',
  'target'
])
const AUTHORITY_KEYS = Object.freeze([
  'commandRunner',
  'createDarwinInstallerAdapter',
  'createInstallerAdapterRegistry',
  'createLinuxInstallerAdapter',
  'createPaperclipInstallerGate',
  'createPaperclipUpgradeCoordinator',
  'createUpgradeJournal',
  'createWindowsInstallerAdapter',
  'packageArtifact',
  'verifyActualPackagedHostResourcesWithArtifact'
])
const TARGETS = new Set(['darwin:arm64', 'darwin:x64', 'linux:arm64', 'linux:x64', 'win32:x64'])
const SOURCE_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const SOURCE_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'

export class ReleasePlatformProductionError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ReleasePlatformProductionError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ReleasePlatformProductionError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} is not closed`)
  }
}

function requireRealDirectory(directory, code, label) {
  let stat
  try {
    stat = fs.lstatSync(directory)
  } catch {
    fail(code, `${label} is absent`)
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) fail(code, `${label} is invalid`)
}

function requireRegularFile(filePath, code, label) {
  let stat
  try {
    stat = fs.lstatSync(filePath)
  } catch {
    fail(code, `${label} is absent`)
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    fail(code, `${label} is invalid`)
  }
  return stat
}

function validateCompositionInput({ options, plan } = {}) {
  exactKeys(
    options,
    OPTION_KEYS,
    'RELEASE_PLATFORM_PRODUCTION_INPUT_INVALID',
    'Release platform options'
  )
  exactKeys(plan, PLAN_KEYS, 'RELEASE_PLATFORM_PRODUCTION_INPUT_INVALID', 'Release platform plan')
  if (
    options.offline !== true ||
    !['development', 'release'].includes(options.mode) ||
    !TARGETS.has(`${options.platform}:${options.arch}`) ||
    typeof plan.repositoryRoot !== 'string' ||
    !path.isAbsolute(plan.repositoryRoot) ||
    plan.target !== `${options.platform}-${options.arch}`
  ) {
    fail('RELEASE_PLATFORM_PRODUCTION_INPUT_INVALID', 'Release platform binding is invalid')
  }
  requireRealDirectory(
    plan.repositoryRoot,
    'RELEASE_PLATFORM_PRODUCTION_LAYOUT_INVALID',
    'Repository root'
  )
  requireRealDirectory(
    path.dirname(plan.descriptorPath),
    'RELEASE_PLATFORM_PRODUCTION_LAYOUT_INVALID',
    'Descriptor parent'
  )
}

function defaultCommandRunner(invocation) {
  return spawnSync(invocation.executable, invocation.args, {
    cwd: invocation.cwd,
    encoding: 'utf8',
    env: invocation.env,
    maxBuffer: 64 * 1024 * 1024,
    shell: invocation.shell
  })
}

function createAuthorities(overrides) {
  if (!isPlainObject(overrides)) {
    fail('RELEASE_PLATFORM_PRODUCTION_AUTHORITY_INVALID', 'Authority overrides are invalid')
  }
  for (const key of Object.keys(overrides)) {
    if (!AUTHORITY_KEYS.includes(key) || typeof overrides[key] !== 'function') {
      fail('RELEASE_PLATFORM_PRODUCTION_AUTHORITY_INVALID', 'Authority override is invalid')
    }
  }
  return Object.freeze({
    commandRunner: defaultCommandRunner,
    createDarwinInstallerAdapter,
    createInstallerAdapterRegistry,
    createLinuxInstallerAdapter,
    createPaperclipInstallerGate,
    createPaperclipUpgradeCoordinator,
    createUpgradeJournal,
    createWindowsInstallerAdapter,
    packageArtifact,
    verifyActualPackagedHostResourcesWithArtifact,
    ...overrides
  })
}

function closedEnvironment() {
  return Object.freeze({
    HOME: process.env.HOME ?? '',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: process.env.TMPDIR ?? '/tmp'
  })
}

function runCommand(authorities, plan, operation, script, args) {
  const result = authorities.commandRunner(
    Object.freeze({
      args: Object.freeze([path.join(plan.repositoryRoot, script), ...args]),
      cwd: plan.repositoryRoot,
      env: closedEnvironment(),
      executable: process.execPath,
      operation,
      shell: false
    })
  )
  if (result?.status !== 0 || result.signal !== null) {
    fail('RELEASE_PLATFORM_PRODUCTION_COMMAND_FAILED', `${operation} failed`)
  }
  return result
}

function parseReceipt(result, operation) {
  try {
    const lines = String(result?.stdout ?? '')
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean)
    return JSON.parse(lines.at(-1))
  } catch {
    fail('RELEASE_PLATFORM_PRODUCTION_EVIDENCE_INVALID', `${operation} receipt is invalid`)
  }
}

function developmentRuntimeDescriptor({ arch, artifactDigest, manifestDigest, platform, role }) {
  const old = role === 'old'
  return Object.freeze({
    acquisition: Object.freeze({
      kind: 'repo_content_addressed',
      repositoryRelativePath: `tests/fixtures/paperclip-upgrade/${platform}-${arch}-${role}.artifact`,
      sha256: artifactDigest
    }),
    arch,
    artifactDigest,
    evidenceClass: 'development_fixture',
    patchEpoch: 10,
    platform,
    protocolVersion: 1,
    runtimeInputLockDigest: sha256(`development:${platform}:${arch}:${role}:input`),
    runtimeManifestDigest: manifestDigest,
    schemaVersion: old ? 1 : 2,
    sourceCommit: SOURCE_COMMIT,
    sourceTree: SOURCE_TREE,
    version: old ? '1.0.0' : '2.0.0'
  })
}

function createDevelopmentRuntimePolicy(descriptor) {
  const oldArtifactDigest = sha256(`development:${descriptor.platform}:${descriptor.arch}:old`)
  const oldManifestDigest = sha256(
    `development:${descriptor.platform}:${descriptor.arch}:old-manifest`
  )
  return Object.freeze({
    evidenceClass: 'development_fixture',
    fixtureId: `release-platform-${descriptor.platform}-${descriptor.arch}`,
    fixtureSchemaVersion: 1,
    newRuntime: developmentRuntimeDescriptor({
      arch: descriptor.arch,
      artifactDigest: descriptor.artifactDigest,
      manifestDigest: descriptor.runtimeManifestDigest,
      platform: descriptor.platform,
      role: 'new'
    }),
    oldRuntime: developmentRuntimeDescriptor({
      arch: descriptor.arch,
      artifactDigest: oldArtifactDigest,
      manifestDigest: oldManifestDigest,
      platform: descriptor.platform,
      role: 'old'
    }),
    target: Object.freeze({ arch: descriptor.arch, platform: descriptor.platform })
  })
}

function loadReleaseRuntimePolicy(repositoryRoot, descriptor) {
  const lockPath = path.join(repositoryRoot, 'config/paperclip-upgrade-runtimes.lock.json')
  requireRegularFile(lockPath, 'RELEASE_PLATFORM_PRODUCTION_LOCK_INVALID', 'Upgrade runtime lock')
  let lock
  try {
    lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  } catch {
    fail('RELEASE_PLATFORM_PRODUCTION_LOCK_INVALID', 'Upgrade runtime lock is invalid')
  }
  const entry = lock.entries?.find(
    (candidate) =>
      candidate?.target?.platform === descriptor.platform &&
      candidate?.target?.arch === descriptor.arch
  )
  if (entry === undefined) {
    fail('RELEASE_PLATFORM_PRODUCTION_LOCK_INVALID', 'Upgrade runtime target is absent')
  }
  return entry
}

function expectedTokenBinding(token) {
  return Object.freeze({
    arch: token.arch,
    artifactDigest: token.artifactDigest,
    attemptId: token.attemptId,
    backupDigest: token.backupDigest,
    fromManifestDigest: token.fromManifestDigest,
    installerAdapterId: token.installerAdapterId,
    manifestDigest: token.manifestDigest,
    nonce: token.nonce,
    platform: token.platform,
    stagedFileIdentity: token.stagedFileIdentity,
    toSchemaVersion: token.toSchemaVersion,
    toVersion: token.toVersion,
    userDataIdentity: token.userDataIdentity,
    writeFenceEpoch: token.writeFenceEpoch
  })
}

function adapterBindingDescriptor(descriptor) {
  return Object.freeze({
    adapterId: descriptor.adapterId,
    arch: descriptor.arch,
    artifactDigest: descriptor.artifactDigest,
    artifactType: descriptor.artifactType,
    builderToolchainDigest: descriptor.builderToolchainDigest,
    descriptorDigest: descriptor.descriptorDigest,
    fileIdentity: descriptor.fileIdentity,
    platform: descriptor.platform,
    runtimeManifestDigest: descriptor.runtimeManifestDigest
  })
}

function createPlatformAdapter(authorities, descriptor) {
  if (descriptor.platform === 'darwin') {
    const appManifestDigest = descriptor.runtimeManifestDigest
    const darwinBinding = { ...adapterBindingDescriptor(descriptor) }
    delete darwinBinding.artifactType
    return authorities.createDarwinInstallerAdapter({
      commandRunner(invocation) {
        return authorities.commandRunner({
          ...invocation,
          cwd: undefined,
          env: closedEnvironment()
        })
      },
      descriptor: {
        ...darwinBinding,
        distribution: { appManifestDigest, artifactType: 'dmg' },
        publisherPolicy: MAC_PUBLISHER_POLICY,
        update: { appManifestDigest, artifactType: 'zip' }
      }
    })
  }
  if (descriptor.platform === 'linux') {
    return authorities.createLinuxInstallerAdapter({
      descriptor: {
        ...adapterBindingDescriptor(descriptor),
        artifactName: descriptor.artifactName,
        destinationPolicy: 'same_directory_new_inode_atomic_rename',
        elfArchitecture: descriptor.arch === 'arm64' ? 'aarch64' : 'x86_64',
        publisherPolicy: {
          checksumAlgorithm: 'sha256',
          detachedSignatureRequired: true,
          publisherKeyFingerprint: '',
          signatureKind: 'detached_signature'
        }
      },
      nativeDriver() {
        return { status: 1 }
      }
    })
  }
  return authorities.createWindowsInstallerAdapter({
    descriptor: {
      ...adapterBindingDescriptor(descriptor),
      handlePolicy: 'deny_write_delete',
      peArchitecture: 'x64',
      publisherPolicy: {
        certificateThumbprint: '',
        publisher: '',
        signatureKind: 'authenticode',
        timestampRequired: true
      }
    },
    nativeDriver() {
      return { status: 1 }
    }
  })
}

function createUpgradeCoordinator(authorities, stagingRoot) {
  const journal = authorities.createUpgradeJournal({
    journalPath: path.join(stagingRoot, 'upgrade-journal.json')
  })
  return authorities.createPaperclipUpgradeCoordinator({
    backupService: {
      async backup(request) {
        return Object.freeze({
          categories: request.categories,
          digest: sha256(canonicalJson(request)),
          status: 'verified',
          userDataIdentity: request.userDataIdentity,
          writeFenceEpoch: request.writeFenceEpoch
        })
      }
    },
    journal,
    lifecycle: {
      inspectBlockers() {
        return Object.freeze({
          activeRunCount: 0,
          handActive: false,
          snapshotLeaseActive: false
        })
      },
      async stop() {}
    },
    mutatingBarrier: {
      async quiesce() {
        return Object.freeze({ status: 'quiesced' })
      }
    },
    stagingRoot
  })
}

function boundReceipt(descriptor, status, extras = {}) {
  return Object.freeze({
    collected: 1,
    descriptorDigest: descriptor.descriptorDigest,
    fileIdentity: Object.freeze(structuredClone(descriptor.fileIdentity)),
    skipped: 0,
    status,
    ...extras
  })
}

function oneArgument(callback) {
  return function productionDependency(input) {
    return callback(input)
  }
}

export function createProductionReleasePlatformDependencies(input, authorityOverrides = {}) {
  validateCompositionInput(input)
  const { options, plan } = input
  const authorities = createAuthorities(authorityOverrides)
  const state = {
    artifact: null,
    descriptor: null,
    installAuthorization: null,
    installerGate: null,
    ownsStagingRoot: false,
    runtimeManifestPath: path.join(plan.runtimeRoot, 'runtime-manifest.json'),
    stagedArtifactPath: null,
    tokenPath: null
  }
  const stagingRoot = path.join(plan.outputDirectory, '.upgrade-staging')

  const dependencies = {
    assembleRuntime: oneArgument(() => {
      runCommand(authorities, plan, 'assemble-runtime', 'scripts/paperclip/assemble-runtime.mjs', [
        `--platform=${options.platform}`,
        `--arch=${options.arch}`,
        '--offline',
        '--verify-output'
      ])
      requireRegularFile(
        state.runtimeManifestPath,
        'RELEASE_PLATFORM_PRODUCTION_ASSEMBLY_INVALID',
        'Runtime manifest'
      )
      return Object.freeze({
        runtimeManifestDigest: sha256(fs.readFileSync(state.runtimeManifestPath)),
        status: 'Verified'
      })
    }),
    consumeInstallToken: oneArgument(() => {
      if (state.installerGate === null || state.tokenPath === null) {
        fail('RELEASE_PLATFORM_PRODUCTION_TOKEN_INVALID', 'Install authorization is absent')
      }
      const token = state.installAuthorization.installAllowedToken
      state.artifact = state.installerGate.consume({
        expectedBinding: expectedTokenBinding(token),
        tokenPath: state.tokenPath
      })
      return state.artifact
    }),
    createAdapter: oneArgument(() => {
      if (state.descriptor === null || state.artifact === null) {
        fail('RELEASE_PLATFORM_PRODUCTION_ADAPTER_INVALID', 'Verified artifact is absent')
      }
      const registry = authorities.createInstallerAdapterRegistry({
        adapters: [createPlatformAdapter(authorities, state.descriptor)],
        artifactDescriptors: [adapterBindingDescriptor(state.descriptor)]
      })
      return Object.freeze({
        confirmHandoff(artifact) {
          return registry.confirmHandoff(artifact)
        },
        launch(artifact) {
          return registry.launch(artifact)
        },
        verifyPublisher(artifact) {
          return registry.verifyPublisher(artifact)
        }
      })
    }),
    packageArtifact: oneArgument(() => {
      try {
        fs.mkdirSync(plan.outputDirectory, { mode: 0o700 })
      } catch {
        fail(
          'RELEASE_PLATFORM_PRODUCTION_OUTPUT_INVALID',
          'Package output directory must be newly owned'
        )
      }
      state.descriptor = authorities.packageArtifact(
        {
          arch: options.arch,
          cacheDirectory: plan.cacheDirectory,
          ccSwitchCoreRoot: process.env.GITHAVE_CC_SWITCH_CORE_ROOT ?? '',
          mode: options.mode,
          outputDirectory: plan.outputDirectory,
          platform: options.platform,
          repositoryRoot: plan.repositoryRoot,
          runtimeManifestPath: state.runtimeManifestPath,
          version: '2.0.0'
        },
        { descriptorPath: plan.descriptorPath }
      )
      return state.descriptor
    }),
    releaseGate: oneArgument(() => {
      if (state.descriptor === null) {
        fail('RELEASE_PLATFORM_PRODUCTION_GATE_INVALID', 'Artifact descriptor is absent')
      }
      if (options.mode === 'development') {
        return boundReceipt(state.descriptor, 'DevelopmentOnly')
      }
      const result = runCommand(
        authorities,
        plan,
        'release-gate',
        'scripts/paperclip/release-gate.mjs',
        [`--artifact-descriptor=${state.descriptor.descriptorPath}`]
      )
      const receipt = parseReceipt(result, 'release-gate')
      return boundReceipt(state.descriptor, receipt.status, receipt)
    }),
    stageInstall: oneArgument(async () => {
      if (state.descriptor === null) {
        fail('RELEASE_PLATFORM_PRODUCTION_STAGE_INVALID', 'Artifact descriptor is absent')
      }
      fs.mkdirSync(stagingRoot, { mode: 0o700 })
      state.ownsStagingRoot = true
      const coordinator = createUpgradeCoordinator(authorities, stagingRoot)
      state.installerGate = authorities.createPaperclipInstallerGate({ stagingRoot })
      const runtimePolicy =
        options.mode === 'development'
          ? createDevelopmentRuntimePolicy(state.descriptor)
          : loadReleaseRuntimePolicy(plan.repositoryRoot, state.descriptor)
      state.installAuthorization = await coordinator.authorizeInstall({
        attemptId: `release-${options.mode}-${state.descriptor.descriptorDigest.slice(0, 20)}`,
        epoch: 1,
        installerAdapterId: state.descriptor.adapterId,
        installerSourcePath: state.descriptor.artifactPath,
        mode: options.mode,
        runtimePolicy,
        timeoutMs: 30_000,
        tokenTtlMs: 5 * 60 * 1_000,
        userDataIdentity: sha256(`release-platform:${state.descriptor.descriptorDigest}`)
      })
      state.stagedArtifactPath = state.installAuthorization.stagedArtifactPath
      state.tokenPath = state.installAuthorization.tokenPath
      return Object.freeze({
        descriptorDigest: state.descriptor.descriptorDigest,
        fileIdentity: state.descriptor.fileIdentity,
        tokenPath: state.tokenPath
      })
    }),
    verifyLocks: oneArgument(() => {
      if (options.mode === 'release' && options.platform === 'darwin') {
        const preflight = inspectMacRelease({
          repositoryRoot: plan.repositoryRoot,
          arch: options.arch
        })
        // assembleRuntime owns the manifest and checks it before packaging.
        const missing = preflight.missing.filter((name) => name !== 'runtimeManifestPresent')
        missing.push(...preflight.prerequisites)
        if (missing.length !== 0) {
          fail(
            'DARWIN_RELEASE_PREFLIGHT_BLOCKED',
            `Missing macOS release inputs: ${missing.join(', ')}`
          )
        }
      }
      runCommand(authorities, plan, 'verify-locks', 'scripts/paperclip/verify-source-lock.mjs', [
        '--mode=release'
      ])
      return Object.freeze({ status: 'Verified' })
    }),
    verifyPackagedHostResources: oneArgument(() => {
      if (state.descriptor === null || state.artifact === null) {
        fail('RELEASE_PLATFORM_PRODUCTION_HOST_INVALID', 'Packaged Host artifact is absent')
      }
      return authorities.verifyActualPackagedHostResourcesWithArtifact({
        artifactDescriptor: state.descriptor,
        mode: options.mode,
        repositoryRoot: plan.repositoryRoot,
        verifiedArtifact: state.artifact
      })
    }),
    verifyUpgrade: oneArgument(() => {
      if (state.descriptor === null) {
        fail('RELEASE_PLATFORM_PRODUCTION_UPGRADE_INVALID', 'Artifact descriptor is absent')
      }
      const result = runCommand(
        authorities,
        plan,
        'verify-upgrade',
        'scripts/paperclip/verify-upgrade.mjs',
        [`--mode=${options.mode}`]
      )
      const receipt = parseReceipt(result, 'verify-upgrade')
      if (
        receipt.status !== 'Verified' ||
        receipt.skipped !== 0 ||
        !Number.isSafeInteger(receipt.collected) ||
        receipt.collected < 1
      ) {
        fail('RELEASE_PLATFORM_PRODUCTION_UPGRADE_INVALID', 'Upgrade evidence is incomplete')
      }
      return boundReceipt(state.descriptor, 'Verified', {
        collected: receipt.collected,
        evidenceClass: receipt.evidenceClass
      })
    })
  }

  Object.defineProperty(dependencies, 'cleanup', {
    enumerable: false,
    async value() {
      if (state.artifact !== null && state.installerGate !== null) {
        state.installerGate.release(state.artifact)
        state.artifact = null
      }
      if (state.stagedArtifactPath !== null && fs.existsSync(state.stagedArtifactPath)) {
        if (state.descriptor === null || fs.existsSync(state.descriptor.artifactPath)) {
          fail('RELEASE_PLATFORM_PRODUCTION_CLEANUP_FAILED', 'Artifact restore target is unsafe')
        }
        fs.renameSync(state.stagedArtifactPath, state.descriptor.artifactPath)
      }
      if (state.ownsStagingRoot && fs.existsSync(stagingRoot)) {
        fs.rmSync(stagingRoot, { force: true, recursive: true })
        state.ownsStagingRoot = false
      }
    }
  })
  return Object.freeze(dependencies)
}
