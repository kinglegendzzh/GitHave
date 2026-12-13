import { withVerifiedInstallerArtifact } from './PaperclipInstallerGate.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const FINGERPRINT_PATTERN = /^[A-F0-9]{64}$/u
const DESCRIPTOR_KEYS = [
  'adapterId',
  'arch',
  'artifactDigest',
  'artifactName',
  'artifactType',
  'builderToolchainDigest',
  'descriptorDigest',
  'destinationPolicy',
  'elfArchitecture',
  'fileIdentity',
  'platform',
  'publisherPolicy',
  'runtimeManifestDigest'
]
const PUBLISHER_KEYS = [
  'checksumAlgorithm',
  'detachedSignatureRequired',
  'publisherKeyFingerprint',
  'signatureKind'
]
const FILE_IDENTITY_KEYS = ['device', 'fileId', 'inode', 'mtimeMs', 'platform', 'size']

export class LinuxInstallerAdapterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LinuxInstallerAdapterError'
    this.code = code
  }
}

function fail(code, message) {
  throw new LinuxInstallerAdapterError(code, message)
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
  if (!isPlainObject(value)) fail('LINUX_INSTALLER_CONTRACT_INVALID', `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('LINUX_INSTALLER_CONTRACT_INVALID', `${label} is not closed`)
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
  exactKeys(descriptor, DESCRIPTOR_KEYS, 'Linux installer descriptor')
  exactKeys(descriptor.publisherPolicy, PUBLISHER_KEYS, 'Linux publisher policy')
  exactKeys(descriptor.fileIdentity, FILE_IDENTITY_KEYS, 'Linux file identity')
  if (
    descriptor.adapterId !== 'linux-appimage-v1' ||
    descriptor.platform !== 'linux' ||
    !['arm64', 'x64'].includes(descriptor.arch) ||
    !SHA256_PATTERN.test(descriptor.artifactDigest) ||
    !SHA256_PATTERN.test(descriptor.builderToolchainDigest) ||
    !SHA256_PATTERN.test(descriptor.descriptorDigest) ||
    !SHA256_PATTERN.test(descriptor.runtimeManifestDigest) ||
    descriptor.fileIdentity.platform !== 'linux' ||
    descriptor.fileIdentity.fileId !== null ||
    typeof descriptor.fileIdentity.device !== 'string' ||
    typeof descriptor.fileIdentity.inode !== 'string' ||
    !/^(?:0|[1-9][0-9]*)$/u.test(descriptor.fileIdentity.device) ||
    !/^(?:0|[1-9][0-9]*)$/u.test(descriptor.fileIdentity.inode)
  ) {
    fail('LINUX_INSTALLER_CONTRACT_INVALID', 'Linux installer identity is invalid')
  }
}

function packagingFailure(descriptor) {
  const policy = descriptor.publisherPolicy
  const expectedElf = descriptor.arch === 'arm64' ? 'aarch64' : 'x86_64'
  if (
    descriptor.artifactType !== 'appimage' ||
    descriptor.elfArchitecture !== expectedElf ||
    !descriptor.artifactName.endsWith(`-linux-${descriptor.arch}.AppImage`)
  ) {
    return 'linux_arch_specific_appimage_required'
  }
  if (descriptor.destinationPolicy !== 'same_directory_new_inode_atomic_rename') {
    return 'linux_atomic_install_policy_required'
  }
  if (
    policy.signatureKind !== 'detached_signature' ||
    !policy.detachedSignatureRequired ||
    policy.checksumAlgorithm !== 'sha256' ||
    typeof policy.publisherKeyFingerprint !== 'string' ||
    !FINGERPRINT_PATTERN.test(policy.publisherKeyFingerprint)
  ) {
    return 'linux_publisher_policy_unverified'
  }
  return null
}

function unsupported(reason) {
  return Object.freeze({ reason, status: 'Unsupported' })
}

const SUPPORTED = Object.freeze({ reason: null, status: 'Supported' })

export function createLinuxInstallerAdapter({ descriptor, nativeDriver } = {}) {
  if (typeof nativeDriver !== 'function' || nativeDriver.length !== 1) {
    fail('LINUX_INSTALLER_CONTRACT_INVALID', 'Linux native driver is invalid')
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
          'LINUX_INSTALLER_BINDING_MISMATCH',
          'Linux artifact does not match its locked descriptor'
        )
      }
      return callback(record)
    })
  }

  function run(record, operation) {
    return nativeDriver(
      Object.freeze({
        artifactDigest: record.artifactDigest,
        artifactName: descriptor.artifactName,
        expectedDevice: record.fileIdentity.device,
        expectedElfArchitecture: descriptor.elfArchitecture,
        expectedInode: record.fileIdentity.inode,
        inputFd: record.fd,
        operation
      })
    )
  }

  function verificationFailure(receipt) {
    const policy = descriptor.publisherPolicy
    if (receipt?.status !== 0 || !receipt.detachedSignatureValid) {
      return 'linux_detached_signature_unverified'
    }
    if (
      receipt.artifactDigest !== descriptor.artifactDigest ||
      receipt.elfArchitecture !== descriptor.elfArchitecture
    ) {
      return 'linux_artifact_identity_mismatch'
    }
    if (receipt.publisherKeyFingerprint !== policy.publisherKeyFingerprint) {
      return 'linux_publisher_mismatch'
    }
    return null
  }

  function installFailure(receipt, requireAtomicRename) {
    const signatureReason = verificationFailure(receipt)
    if (signatureReason !== null) return signatureReason
    if (
      receipt.installedDevice !== descriptor.fileIdentity.device ||
      receipt.installedInode === descriptor.fileIdentity.inode ||
      typeof receipt.installedInode !== 'string' ||
      !/^(?:0|[1-9][0-9]*)$/u.test(receipt.installedInode)
    ) {
      return 'linux_new_inode_unverified'
    }
    if (!receipt.fileFsynced || !receipt.directoryFsynced) {
      return 'linux_durable_copy_unverified'
    }
    if (requireAtomicRename && !receipt.atomicRename) return 'linux_atomic_rename_unverified'
    return null
  }

  function verifyPublisher(artifact) {
    return withBinding(artifact, (record) => {
      if (staticFailure !== null) return unsupported(staticFailure)
      const reason = verificationFailure(run(record, 'verify_detached_signature'))
      if (reason !== null) return unsupported(reason)
      verifiedArtifacts.add(artifact)
      return SUPPORTED
    })
  }

  function launch(artifact) {
    return withBinding(artifact, (record) => {
      if (!verifiedArtifacts.has(artifact)) {
        return unsupported('linux_publisher_verification_required')
      }
      let reason = installFailure(run(record, 'copy_fsync_new_inode'), false)
      if (reason !== null) return unsupported(reason)
      reason = installFailure(run(record, 'atomic_rename'), true)
      if (reason !== null) return unsupported(reason)
      launchedArtifacts.add(artifact)
      return SUPPORTED
    })
  }

  function confirmHandoff(artifact) {
    return withBinding(artifact, (record) => {
      if (!launchedArtifacts.has(artifact)) return unsupported('linux_launch_required')
      const reason = installFailure(run(record, 'confirm_handoff'), true)
      if (reason !== null) return unsupported(reason)
      return SUPPORTED
    })
  }

  return Object.freeze({
    adapterId: 'linux-appimage-v1',
    confirmHandoff,
    launch,
    verifyPublisher
  })
}
