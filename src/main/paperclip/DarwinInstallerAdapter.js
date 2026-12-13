import { withVerifiedInstallerArtifact } from './PaperclipInstallerGate.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const TEAM_ID_PATTERN = /^[A-Z0-9]{10}$/u
const DESCRIPTOR_KEYS = [
  'adapterId',
  'arch',
  'artifactDigest',
  'builderToolchainDigest',
  'descriptorDigest',
  'distribution',
  'fileIdentity',
  'platform',
  'publisherPolicy',
  'runtimeManifestDigest',
  'update'
]
const ARTIFACT_KEYS = ['appManifestDigest', 'artifactType']
const PUBLISHER_KEYS = [
  'applicationIdentity',
  'installerIdentity',
  'notarized',
  'signatureKind',
  'stapled',
  'teamId'
]
const FILE_IDENTITY_KEYS = ['device', 'fileId', 'inode', 'mtimeMs', 'platform', 'size']

export class DarwinInstallerAdapterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'DarwinInstallerAdapterError'
    this.code = code
  }
}

function fail(code, message) {
  throw new DarwinInstallerAdapterError(code, message)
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
  if (!isPlainObject(value)) fail('DARWIN_INSTALLER_CONTRACT_INVALID', `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('DARWIN_INSTALLER_CONTRACT_INVALID', `${label} is not closed`)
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
  exactKeys(descriptor, DESCRIPTOR_KEYS, 'Darwin installer descriptor')
  exactKeys(descriptor.distribution, ARTIFACT_KEYS, 'Darwin distribution descriptor')
  exactKeys(descriptor.update, ARTIFACT_KEYS, 'Darwin update descriptor')
  exactKeys(descriptor.publisherPolicy, PUBLISHER_KEYS, 'Darwin publisher policy')
  exactKeys(descriptor.fileIdentity, FILE_IDENTITY_KEYS, 'Darwin file identity')
  if (
    descriptor.adapterId !== 'darwin-signed-zip-v1' ||
    descriptor.platform !== 'darwin' ||
    !['arm64', 'x64'].includes(descriptor.arch) ||
    !SHA256_PATTERN.test(descriptor.artifactDigest) ||
    !SHA256_PATTERN.test(descriptor.builderToolchainDigest) ||
    !SHA256_PATTERN.test(descriptor.descriptorDigest) ||
    !SHA256_PATTERN.test(descriptor.runtimeManifestDigest) ||
    !SHA256_PATTERN.test(descriptor.distribution.appManifestDigest) ||
    !SHA256_PATTERN.test(descriptor.update.appManifestDigest)
  ) {
    fail('DARWIN_INSTALLER_CONTRACT_INVALID', 'Darwin installer identity is invalid')
  }
}

function packagingFailure(descriptor) {
  const policy = descriptor.publisherPolicy
  if (
    descriptor.distribution.artifactType !== 'dmg' ||
    descriptor.update.artifactType !== 'zip' ||
    descriptor.distribution.appManifestDigest !== descriptor.update.appManifestDigest
  ) {
    return 'darwin_app_manifest_binding_unverified'
  }
  if (
    policy.signatureKind !== 'developer_id' ||
    typeof policy.applicationIdentity !== 'string' ||
    !policy.applicationIdentity.startsWith('Developer ID Application: ') ||
    typeof policy.installerIdentity !== 'string' ||
    !policy.installerIdentity.startsWith('Developer ID Installer: ') ||
    !TEAM_ID_PATTERN.test(policy.teamId)
  ) {
    return 'darwin_developer_id_unverified'
  }
  if (!policy.notarized) return 'darwin_notarization_unverified'
  if (!policy.stapled) return 'darwin_staple_unverified'
  return null
}

function unsupported(reason) {
  return Object.freeze({ reason, status: 'Unsupported' })
}

const SUPPORTED = Object.freeze({ reason: null, status: 'Supported' })

export function createDarwinInstallerAdapter({ commandRunner, descriptor } = {}) {
  if (typeof commandRunner !== 'function' || commandRunner.length !== 1) {
    fail('DARWIN_INSTALLER_CONTRACT_INVALID', 'Darwin command runner is invalid')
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
          'DARWIN_INSTALLER_BINDING_MISMATCH',
          'Darwin artifact does not match its locked descriptor'
        )
      }
      return callback(record)
    })
  }

  function run(record, operation, executable, args) {
    return commandRunner(
      Object.freeze({
        args: Object.freeze([...args, `/dev/fd/${record.fd}`]),
        artifactDigest: record.artifactDigest,
        executable,
        inputFd: record.fd,
        operation,
        shell: false
      })
    )
  }

  function verifyPublisher(artifact) {
    return withBinding(artifact, (record) => {
      if (staticFailure !== null) return unsupported(staticFailure)
      const policy = descriptor.publisherPolicy
      const application = run(record, 'verify_application', '/usr/bin/codesign', [
        '--verify',
        '--deep',
        '--strict',
        '--verbose=2'
      ])
      const applicationOutput = `${application?.stdout ?? ''}\n${application?.stderr ?? ''}`
      if (
        application?.status !== 0 ||
        !applicationOutput.includes(`TeamIdentifier=${policy.teamId}`) ||
        !applicationOutput.includes(policy.applicationIdentity)
      ) {
        return unsupported('darwin_application_signature_unverified')
      }

      const installer = run(record, 'verify_installer', '/usr/sbin/spctl', [
        '--assess',
        '--type',
        'install',
        '--verbose=4'
      ])
      const installerOutput = `${installer?.stdout ?? ''}\n${installer?.stderr ?? ''}`
      if (
        installer?.status !== 0 ||
        !installerOutput.includes('Notarized Developer ID') ||
        !installerOutput.includes(policy.installerIdentity)
      ) {
        return unsupported('darwin_installer_signature_unverified')
      }

      const staple = run(record, 'verify_staple', '/usr/bin/xcrun', ['stapler', 'validate'])
      const stapleOutput = `${staple?.stdout ?? ''}\n${staple?.stderr ?? ''}`
      if (staple?.status !== 0 || !stapleOutput.includes('validate action worked')) {
        return unsupported('darwin_staple_unverified')
      }
      verifiedArtifacts.add(artifact)
      return SUPPORTED
    })
  }

  function launch(artifact) {
    return withBinding(artifact, (record) => {
      if (!verifiedArtifacts.has(artifact)) {
        return unsupported('darwin_publisher_verification_required')
      }
      const result = run(record, 'launch', '/usr/bin/open', ['--wait-apps'])
      if (result?.status !== 0) return unsupported('darwin_launch_failed')
      launchedArtifacts.add(artifact)
      return SUPPORTED
    })
  }

  function confirmHandoff(artifact) {
    return withBinding(artifact, (record) => {
      if (!launchedArtifacts.has(artifact)) {
        return unsupported('darwin_launch_required')
      }
      const result = run(record, 'confirm_handoff', '/usr/bin/codesign', [
        '--verify',
        '--deep',
        '--strict'
      ])
      if (result?.status !== 0) return unsupported('darwin_handoff_unverified')
      return SUPPORTED
    })
  }

  return Object.freeze({
    adapterId: 'darwin-signed-zip-v1',
    confirmHandoff,
    launch,
    verifyPublisher
  })
}
