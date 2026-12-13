import path from 'node:path'

import {
  canonicalSourceLockDigest,
  validateSourceLock
} from './verify-source-lock.mjs'

export class RuntimeSourceProfileError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuntimeSourceProfileError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RuntimeSourceProfileError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function frozenPatchRecords(records) {
  return Object.freeze(
    records.map((record) => Object.freeze({ file: record.file, sha256: record.sha256 }))
  )
}

export function createRuntimeSourceProfiles({ repositoryRoot, sourceLock, sourceLockPath } = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    !path.isAbsolute(repositoryRoot) ||
    typeof sourceLockPath !== 'string' ||
    sourceLockPath.length === 0 ||
    !isPlainObject(sourceLock)
  ) {
    fail('RUNTIME_SOURCE_PROFILE_INVALID', 'Runtime source profile inputs are incomplete')
  }
  const resolvedRepositoryRoot = path.resolve(repositoryRoot)
  const verification = validateSourceLock({
    lock: sourceLock,
    mode: 'release',
    repositoryRoot: resolvedRepositoryRoot,
    sourceLockPath,
    through: null
  })
  const sourceRoot = path.join(resolvedRepositoryRoot, 'vendor/paperclip/upstream')
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  if (
    verification.sourceLockDigest !== sourceLockDigest ||
    verification.pristine.digest !== sourceLock.pristine?.digest ||
    verification.pristine.fileManifestSha256 !== sourceLock.pristine?.fileManifestSha256
  ) {
    fail('RUNTIME_SOURCE_PROFILE_DRIFT', 'Verified pristine source authority drifted')
  }

  const embedded = Object.freeze({
    id: 'embedded-simple-v1',
    patchRecords: frozenPatchRecords(sourceLock.patches),
    sourceRoot
  })
  const professional = Object.freeze({
    id: 'professional-native-web-v1',
    patchRecords: Object.freeze([]),
    pristineDigest: verification.pristine.digest,
    pristineFileManifestSha256: verification.pristine.fileManifestSha256,
    sourceRoot
  })
  return Object.freeze({
    embedded,
    professional,
    schemaVersion: 1,
    sourceLockDigest
  })
}

function absoluteWorkspace(value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) {
    fail('RUNTIME_BUILD_INPUT_INVALID', `${label} workspace must be absolute`)
  }
  return path.resolve(value)
}

export function createProductionBuildPlan({
  embeddedWorkspaceRoot,
  professionalWorkspaceRoot
} = {}) {
  const embedded = absoluteWorkspace(embeddedWorkspaceRoot, 'Embedded')
  const professional = absoluteWorkspace(professionalWorkspaceRoot, 'Professional')
  if (embedded === professional) {
    fail('RUNTIME_BUILD_INPUT_INVALID', 'Embedded and professional workspaces must be distinct')
  }
  return Object.freeze({
    embeddedPreflight: Object.freeze([
      '--dir',
      embedded,
      'run',
      'preflight:workspace-links'
    ]),
    professionalPreflight: Object.freeze([
      '--dir',
      professional,
      'run',
      'preflight:workspace-links'
    ]),
    professionalUi: Object.freeze([
      '--dir',
      professional,
      '--filter',
      '@paperclipai/ui',
      'run',
      'build'
    ]),
    server: Object.freeze([
      '--dir',
      embedded,
      '--filter',
      '@paperclipai/server...',
      'run',
      'build'
    ])
  })
}
