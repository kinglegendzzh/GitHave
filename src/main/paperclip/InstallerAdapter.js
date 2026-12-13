import { withVerifiedInstallerArtifact } from './PaperclipInstallerGate.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const SAFE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/u
const TARGETS = new Set(['darwin:arm64', 'darwin:x64', 'linux:arm64', 'linux:x64', 'win32:x64'])
const ARTIFACT_TYPES = new Set(['appimage', 'dmg', 'nsis', 'zip'])
const ADAPTER_KEYS = ['adapterId', 'confirmHandoff', 'launch', 'verifyPublisher']
const DESCRIPTOR_KEYS = [
  'adapterId',
  'arch',
  'artifactDigest',
  'artifactType',
  'builderToolchainDigest',
  'descriptorDigest',
  'fileIdentity',
  'platform',
  'runtimeManifestDigest'
]
const FILE_IDENTITY_KEYS = ['device', 'fileId', 'inode', 'mtimeMs', 'platform', 'size']

export class InstallerAdapterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'InstallerAdapterError'
    this.code = code
  }
}

function fail(code, message) {
  throw new InstallerAdapterError(code, message)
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

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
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

function validateFileIdentity(identity, platform) {
  exactKeys(identity, FILE_IDENTITY_KEYS, 'INSTALLER_DESCRIPTOR_INVALID', 'installer file identity')
  if (
    identity.platform !== platform ||
    !Number.isSafeInteger(identity.size) ||
    identity.size < 0 ||
    typeof identity.mtimeMs !== 'number' ||
    !Number.isFinite(identity.mtimeMs) ||
    identity.mtimeMs < 0
  ) {
    fail('INSTALLER_DESCRIPTOR_INVALID', 'Installer file identity metadata is invalid')
  }
  if (platform === 'win32') {
    if (
      typeof identity.fileId !== 'string' ||
      identity.fileId.length === 0 ||
      identity.device !== null ||
      identity.inode !== null
    ) {
      fail('INSTALLER_DESCRIPTOR_INVALID', 'Windows installer identity is unavailable')
    }
    return
  }
  if (
    identity.fileId !== null ||
    typeof identity.device !== 'string' ||
    typeof identity.inode !== 'string' ||
    !/^(?:0|[1-9][0-9]*)$/u.test(identity.device) ||
    !/^(?:0|[1-9][0-9]*)$/u.test(identity.inode)
  ) {
    fail('INSTALLER_DESCRIPTOR_INVALID', 'POSIX installer identity is unavailable')
  }
}

function validateDescriptor(descriptor) {
  exactKeys(descriptor, DESCRIPTOR_KEYS, 'INSTALLER_DESCRIPTOR_INVALID', 'installer descriptor')
  if (
    typeof descriptor.adapterId !== 'string' ||
    !SAFE_ID_PATTERN.test(descriptor.adapterId) ||
    !TARGETS.has(`${descriptor.platform}:${descriptor.arch}`) ||
    typeof descriptor.artifactType !== 'string' ||
    !ARTIFACT_TYPES.has(descriptor.artifactType) ||
    !SHA256_PATTERN.test(descriptor.artifactDigest) ||
    !SHA256_PATTERN.test(descriptor.builderToolchainDigest) ||
    !SHA256_PATTERN.test(descriptor.descriptorDigest) ||
    !SHA256_PATTERN.test(descriptor.runtimeManifestDigest)
  ) {
    fail('INSTALLER_DESCRIPTOR_INVALID', 'Installer descriptor identity is invalid')
  }
  validateFileIdentity(descriptor.fileIdentity, descriptor.platform)
  return Object.freeze({
    ...descriptor,
    fileIdentity: Object.freeze({ ...descriptor.fileIdentity })
  })
}

function validateAdapter(adapter) {
  exactKeys(adapter, ADAPTER_KEYS, 'INSTALLER_ADAPTER_CONTRACT_INVALID', 'installer adapter')
  if (typeof adapter.adapterId !== 'string' || !SAFE_ID_PATTERN.test(adapter.adapterId)) {
    fail('INSTALLER_ADAPTER_CONTRACT_INVALID', 'Installer adapter identity is invalid')
  }
  for (const action of ['confirmHandoff', 'launch', 'verifyPublisher']) {
    if (typeof adapter[action] !== 'function' || adapter[action].length !== 1) {
      fail(
        'INSTALLER_ADAPTER_CONTRACT_INVALID',
        `Installer adapter ${action} must accept exactly one opaque artifact`
      )
    }
  }
  return adapter
}

function bindingKey({ artifactDigest, fileIdentity, manifestDigest }) {
  return canonicalJson({ artifactDigest, fileIdentity, manifestDigest })
}

export function createInstallerAdapterRegistry(options) {
  exactKeys(
    options,
    ['adapters', 'artifactDescriptors'],
    'INSTALLER_ADAPTER_CONTRACT_INVALID',
    'installer adapter registry'
  )
  if (
    !Array.isArray(options.adapters) ||
    options.adapters.length === 0 ||
    !Array.isArray(options.artifactDescriptors) ||
    options.artifactDescriptors.length === 0
  ) {
    fail('INSTALLER_ADAPTER_CONTRACT_INVALID', 'Installer registry inputs are invalid')
  }

  const adapters = new Map()
  for (const candidate of options.adapters) {
    const adapter = validateAdapter(candidate)
    if (adapters.has(adapter.adapterId)) {
      fail('INSTALLER_ADAPTER_CONTRACT_INVALID', 'Installer adapter identity is duplicated')
    }
    adapters.set(adapter.adapterId, adapter)
  }

  const bindings = new Map()
  for (const candidate of options.artifactDescriptors) {
    const descriptor = validateDescriptor(candidate)
    if (!adapters.has(descriptor.adapterId)) {
      fail('INSTALLER_ADAPTER_CONTRACT_INVALID', 'Installer descriptor has no adapter')
    }
    const key = bindingKey({
      artifactDigest: descriptor.artifactDigest,
      fileIdentity: descriptor.fileIdentity,
      manifestDigest: descriptor.runtimeManifestDigest
    })
    if (bindings.has(key)) {
      fail('INSTALLER_DESCRIPTOR_INVALID', 'Installer descriptor binding is duplicated')
    }
    bindings.set(key, descriptor)
  }

  function resolve(artifact) {
    return withVerifiedInstallerArtifact(artifact, (record) => {
      const descriptor = bindings.get(bindingKey(record))
      if (descriptor === undefined) {
        fail(
          'INSTALLER_DESCRIPTOR_BINDING_MISMATCH',
          'Verified installer artifact has no exact descriptor binding'
        )
      }
      return descriptor
    })
  }

  function invoke(action, artifact) {
    const descriptor = resolve(artifact)
    return adapters.get(descriptor.adapterId)[action](artifact)
  }

  return Object.freeze({
    confirmHandoff: (artifact) => invoke('confirmHandoff', artifact),
    inspectBinding: (artifact) => resolve(artifact),
    launch: (artifact) => invoke('launch', artifact),
    verifyPublisher: (artifact) => invoke('verifyPublisher', artifact)
  })
}
