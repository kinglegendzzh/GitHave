import { withVerifiedInstallerArtifact } from './PaperclipInstallerGate.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const THUMBPRINT_PATTERN = /^(?:[A-F0-9]{40}|[A-F0-9]{64})$/u
const DESCRIPTOR_KEYS = [
  'adapterId',
  'arch',
  'artifactDigest',
  'artifactType',
  'builderToolchainDigest',
  'descriptorDigest',
  'fileIdentity',
  'handlePolicy',
  'peArchitecture',
  'platform',
  'publisherPolicy',
  'runtimeManifestDigest'
]
const PUBLISHER_KEYS = ['certificateThumbprint', 'publisher', 'signatureKind', 'timestampRequired']
const FILE_IDENTITY_KEYS = ['device', 'fileId', 'inode', 'mtimeMs', 'platform', 'size']

export class WindowsInstallerAdapterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'WindowsInstallerAdapterError'
    this.code = code
  }
}

function fail(code, message) {
  throw new WindowsInstallerAdapterError(code, message)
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

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('WINDOWS_INSTALLER_CONTRACT_INVALID', `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('WINDOWS_INSTALLER_CONTRACT_INVALID', `${label} is not closed`)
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

function validateDescriptorShape(descriptor) {
  exactKeys(descriptor, DESCRIPTOR_KEYS, 'Windows installer descriptor')
  exactKeys(descriptor.publisherPolicy, PUBLISHER_KEYS, 'Windows publisher policy')
  exactKeys(descriptor.fileIdentity, FILE_IDENTITY_KEYS, 'Windows file identity')
  if (
    descriptor.adapterId !== 'win32-nsis-x64-v1' ||
    descriptor.platform !== 'win32' ||
    !SHA256_PATTERN.test(descriptor.artifactDigest) ||
    !SHA256_PATTERN.test(descriptor.builderToolchainDigest) ||
    !SHA256_PATTERN.test(descriptor.descriptorDigest) ||
    !SHA256_PATTERN.test(descriptor.runtimeManifestDigest) ||
    descriptor.fileIdentity.platform !== 'win32' ||
    typeof descriptor.fileIdentity.fileId !== 'string' ||
    descriptor.fileIdentity.fileId.length === 0 ||
    descriptor.fileIdentity.device !== null ||
    descriptor.fileIdentity.inode !== null
  ) {
    fail('WINDOWS_INSTALLER_CONTRACT_INVALID', 'Windows installer identity is invalid')
  }
}

function packagingFailure(descriptor) {
  const policy = descriptor.publisherPolicy
  if (
    descriptor.arch !== 'x64' ||
    descriptor.peArchitecture !== 'x64' ||
    descriptor.artifactType !== 'nsis'
  ) {
    return 'windows_nsis_x64_required'
  }
  if (descriptor.handlePolicy !== 'deny_write_delete') {
    return 'windows_exclusive_handle_required'
  }
  if (
    policy.signatureKind !== 'authenticode' ||
    typeof policy.publisher !== 'string' ||
    policy.publisher.length === 0 ||
    typeof policy.certificateThumbprint !== 'string' ||
    !THUMBPRINT_PATTERN.test(policy.certificateThumbprint)
  ) {
    return 'windows_authenticode_policy_unverified'
  }
  if (!policy.timestampRequired) return 'windows_timestamp_policy_unverified'
  return null
}

function unsupported(reason) {
  return Object.freeze({ reason, status: 'Unsupported' })
}

const SUPPORTED = Object.freeze({ reason: null, status: 'Supported' })

export function createWindowsInstallerAdapter({ descriptor, nativeDriver } = {}) {
  if (typeof nativeDriver !== 'function' || nativeDriver.length !== 1) {
    fail('WINDOWS_INSTALLER_CONTRACT_INVALID', 'Windows native driver is invalid')
  }
  validateDescriptorShape(descriptor)
  const staticFailure = packagingFailure(descriptor)
  const verifiedArtifacts = new WeakSet()
  const launchedArtifacts = new WeakSet()

  function withBinding(artifact, callback) {
    return withVerifiedInstallerArtifact(artifact, (record) => {
      if (
        record.artifactDigest !== descriptor.artifactDigest ||
        record.manifestDigest !== descriptor.runtimeManifestDigest ||
        canonicalJson(record.fileIdentity) !== canonicalJson(descriptor.fileIdentity)
      ) {
        fail(
          'WINDOWS_INSTALLER_BINDING_MISMATCH',
          'Windows artifact does not match its locked descriptor'
        )
      }
      return callback(record)
    })
  }

  function run(record, operation) {
    return nativeDriver(
      Object.freeze({
        artifactDigest: record.artifactDigest,
        expectedFileId: record.fileIdentity.fileId,
        inputHandle: record.fd,
        operation
      })
    )
  }

  function receiptFailure(receipt) {
    const policy = descriptor.publisherPolicy
    if (receipt?.status !== 0 || !receipt.signatureValid) {
      return 'windows_authenticode_unverified'
    }
    if (
      receipt.artifactType !== 'nsis' ||
      receipt.peArchitecture !== 'x64' ||
      receipt.fileId !== descriptor.fileIdentity.fileId
    ) {
      return 'windows_installer_identity_mismatch'
    }
    if (
      receipt.publisher !== policy.publisher ||
      receipt.certificateThumbprint !== policy.certificateThumbprint
    ) {
      return 'windows_publisher_mismatch'
    }
    if (!receipt.timestampValid) return 'windows_timestamp_unverified'
    return null
  }

  function verifyPublisher(artifact) {
    return withBinding(artifact, (record) => {
      if (staticFailure !== null) return unsupported(staticFailure)
      const reason = receiptFailure(run(record, 'verify_authenticode'))
      if (reason !== null) return unsupported(reason)
      verifiedArtifacts.add(artifact)
      return SUPPORTED
    })
  }

  function launch(artifact) {
    return withBinding(artifact, (record) => {
      if (!verifiedArtifacts.has(artifact)) {
        return unsupported('windows_publisher_verification_required')
      }
      const reason = receiptFailure(run(record, 'launch_exact_installer'))
      if (reason !== null) return unsupported(reason)
      launchedArtifacts.add(artifact)
      return SUPPORTED
    })
  }

  function confirmHandoff(artifact) {
    return withBinding(artifact, (record) => {
      if (!launchedArtifacts.has(artifact)) return unsupported('windows_launch_required')
      const reason = receiptFailure(run(record, 'confirm_process_identity'))
      if (reason !== null) return unsupported(reason)
      return SUPPORTED
    })
  }

  return Object.freeze({
    adapterId: 'win32-nsis-x64-v1',
    confirmHandoff,
    launch,
    verifyPublisher
  })
}
