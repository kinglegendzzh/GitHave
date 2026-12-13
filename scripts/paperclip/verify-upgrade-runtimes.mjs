#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  validateDevelopmentFixturePair,
  validateUpgradeRuntimeEntry
} from '../../src/main/paperclip/upgradeRuntimeLock.js'

const LOCK_FILE = 'config/paperclip-upgrade-runtimes.lock.json'
const REQUIRED_DRIVER_METHODS = Object.freeze([
  'acquire',
  'offlineAssemble',
  'verifyRuntimeManifest',
  'verifySbom',
  'verifyLicense'
])

export class UpgradeRuntimeVerificationError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'UpgradeRuntimeVerificationError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new UpgradeRuntimeVerificationError(code, message, report)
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
  if (!isPlainObject(value)) fail('INVALID_UPGRADE_RUNTIME_LOCK', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('INVALID_UPGRADE_RUNTIME_LOCK', `${label} has unknown or missing fields`)
  }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function assertRepositoryFile(repositoryRoot, repositoryRelativePath) {
  const root = path.resolve(repositoryRoot)
  const resolved = path.resolve(root, repositoryRelativePath)
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    fail('ARTIFACT_PATH_INVALID', 'Artifact path escapes the explicit repository root')
  }
  let stat
  try {
    stat = fs.lstatSync(resolved)
  } catch {
    fail('ARTIFACT_MISSING', 'Content-addressed artifact is missing')
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail('ARTIFACT_IDENTITY_INVALID', 'Content-addressed artifact must be a regular file')
  }
  return resolved
}

function validateLock(lock) {
  exactKeys(lock, ['entries', 'lockRevision', 'lockSchemaVersion'], 'upgrade runtime lock')
  if (
    lock.lockSchemaVersion !== 1 ||
    typeof lock.lockRevision !== 'string' ||
    lock.lockRevision.length === 0 ||
    !Array.isArray(lock.entries)
  ) {
    fail('INVALID_UPGRADE_RUNTIME_LOCK', 'Upgrade runtime lock header is invalid')
  }
  const entries = lock.entries.map((entry) => validateUpgradeRuntimeEntry(entry))
  const targets = new Set()
  for (const entry of entries) {
    const key = `${entry.target.platform}:${entry.target.arch}`
    if (targets.has(key)) {
      fail('INVALID_UPGRADE_RUNTIME_LOCK', 'Upgrade runtime lock contains a duplicate target')
    }
    targets.add(key)
  }
  return Object.freeze({
    entries: Object.freeze(entries),
    lockRevision: lock.lockRevision,
    lockSchemaVersion: 1
  })
}

export function loadUpgradeRuntimeLock({ lockPath, repositoryRoot } = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    typeof lockPath !== 'string' ||
    lockPath.length === 0
  ) {
    fail('INVALID_ARGUMENTS', 'Explicit repositoryRoot and lockPath are required')
  }
  const expectedPath = path.join(path.resolve(repositoryRoot), LOCK_FILE)
  if (path.resolve(lockPath) !== expectedPath) {
    fail('INVALID_ARGUMENTS', 'Upgrade runtime lock must use the fixed repository path')
  }
  const stat = fs.lstatSync(expectedPath)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail('INVALID_UPGRADE_RUNTIME_LOCK', 'Upgrade runtime lock must be a regular file')
  }
  return validateLock(JSON.parse(fs.readFileSync(expectedPath, 'utf8')))
}

export function verifyDevelopmentFixturePair({ fixture, repositoryRoot } = {}) {
  const validated = validateDevelopmentFixturePair(fixture)
  for (const descriptor of [validated.oldRuntime, validated.newRuntime]) {
    const artifactPath = assertRepositoryFile(
      repositoryRoot,
      descriptor.acquisition.repositoryRelativePath
    )
    const actualDigest = sha256(fs.readFileSync(artifactPath))
    if (
      actualDigest !== descriptor.artifactDigest ||
      actualDigest !== descriptor.acquisition.sha256
    ) {
      fail('DEVELOPMENT_FIXTURE_DIGEST_MISMATCH', 'Development fixture bytes drifted')
    }
  }
  return Object.freeze({
    evidenceClass: 'development_fixture',
    fixtureId: validated.fixtureId,
    newArtifactDigest: validated.newRuntime.artifactDigest,
    oldArtifactDigest: validated.oldRuntime.artifactDigest,
    status: 'development_verified',
    target: Object.freeze(structuredClone(validated.target))
  })
}

function validateRuntimeDriver(runtimeDriver) {
  if (
    !isPlainObject(runtimeDriver) ||
    REQUIRED_DRIVER_METHODS.some((method) => typeof runtimeDriver[method] !== 'function')
  ) {
    fail(
      'RELEASE_RUNTIME_DRIVER_REQUIRED',
      'A fixed offline runtime replay driver is required for release pairs'
    )
  }
  return runtimeDriver
}

async function replayRuntimeDescriptor({ descriptor, repositoryRoot, role, runtimeDriver }) {
  const driver = validateRuntimeDriver(runtimeDriver)
  const baseInput = Object.freeze({
    descriptor,
    offline: true,
    repositoryRoot,
    role
  })
  const acquisition = await driver.acquire(baseInput)
  if (
    !isPlainObject(acquisition) ||
    acquisition.artifactDigest !== descriptor.artifactDigest ||
    !(acquisition.bytes instanceof Uint8Array) ||
    sha256(acquisition.bytes) !== descriptor.artifactDigest
  ) {
    fail('RELEASE_ARTIFACT_DIGEST_MISMATCH', `${role} acquired artifact digest drifted`)
  }
  const assembly = await driver.offlineAssemble(Object.freeze({ ...baseInput, acquisition }))
  if (
    !isPlainObject(assembly) ||
    assembly.runtimeManifestDigest !== descriptor.runtimeManifestDigest
  ) {
    fail('RUNTIME_MANIFEST_DIGEST_MISMATCH', `${role} runtime manifest digest drifted`)
  }
  const verificationInput = Object.freeze({
    ...baseInput,
    acquisition,
    assembly
  })
  if ((await driver.verifyRuntimeManifest(verificationInput)) !== true) {
    fail('RUNTIME_MANIFEST_VERIFY_FAILED', `${role} runtime manifest verification failed`)
  }
  if ((await driver.verifySbom(verificationInput)) !== true) {
    fail('RUNTIME_SBOM_VERIFY_FAILED', `${role} SBOM verification failed`)
  }
  if ((await driver.verifyLicense(verificationInput)) !== true) {
    fail('RUNTIME_LICENSE_VERIFY_FAILED', `${role} license verification failed`)
  }
  return Object.freeze({
    artifactDigest: descriptor.artifactDigest,
    runtimeManifestDigest: descriptor.runtimeManifestDigest,
    status: 'VERIFIED'
  })
}

function createReport(mode, lock) {
  return {
    developmentFixtures: [],
    entries: [],
    lockRevision: lock.lockRevision,
    mode,
    schemaVersion: 1
  }
}

export async function verifyUpgradeRuntimes({
  developmentFixtures = [],
  lock,
  mode,
  repositoryRoot,
  runtimeDriver
} = {}) {
  if (
    !['report', 'release'].includes(mode) ||
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    !Array.isArray(developmentFixtures)
  ) {
    fail('INVALID_ARGUMENTS', 'Upgrade runtime verification arguments are invalid')
  }
  const validatedLock = validateLock(lock)
  const report = createReport(mode, validatedLock)

  for (const entry of validatedLock.entries) {
    if (entry.status === 'unsupported') {
      report.entries.push({
        reason: `unsupported:${entry.reason}`,
        status: 'OPEN',
        target: structuredClone(entry.target)
      })
      continue
    }
    const oldRuntime = await replayRuntimeDescriptor({
      descriptor: entry.oldRuntime,
      repositoryRoot,
      role: 'oldRuntime',
      runtimeDriver
    })
    const newRuntime = await replayRuntimeDescriptor({
      descriptor: entry.newRuntime,
      repositoryRoot,
      role: 'newRuntime',
      runtimeDriver
    })
    report.entries.push({
      evidenceClass: 'release_pair',
      newRuntime,
      oldRuntime,
      status: 'VERIFIED',
      target: structuredClone(entry.target)
    })
  }

  for (const fixture of developmentFixtures) {
    report.developmentFixtures.push(verifyDevelopmentFixturePair({ fixture, repositoryRoot }))
  }
  if (mode === 'release' && report.developmentFixtures.length > 0) {
    fail(
      'DEVELOPMENT_FIXTURE_RELEASE_FORBIDDEN',
      'Development fixtures cannot authorize a release upgrade',
      report
    )
  }
  if (mode === 'release' && report.entries.some((entry) => entry.status === 'OPEN')) {
    fail('UPGRADE_RUNTIME_UNSUPPORTED', 'Release upgrade runtime pair is unsupported', report)
  }
  return Object.freeze({
    ...report,
    developmentFixtures: Object.freeze(report.developmentFixtures),
    entries: Object.freeze(report.entries)
  })
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  try {
    const argv = process.argv.slice(2)
    if (
      argv.length > 1 ||
      (argv.length === 1 && !['--mode=report', '--report', '--release'].includes(argv[0]))
    ) {
      fail(
        'INVALID_ARGUMENTS',
        'Usage: verify-upgrade-runtimes.mjs [--mode=report|--report|--release]'
      )
    }
    const mode = argv[0] === '--release' ? 'release' : 'report'
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const lockPath = path.join(repositoryRoot, LOCK_FILE)
    const lock = loadUpgradeRuntimeLock({ lockPath, repositoryRoot })
    const report = await verifyUpgradeRuntimes({
      developmentFixtures: [],
      lock,
      mode,
      repositoryRoot
    })
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } catch (error) {
    const code =
      typeof error?.code === 'string' ? error.code : 'UNEXPECTED_UPGRADE_RUNTIME_VERIFICATION_ERROR'
    process.stderr.write(
      `${JSON.stringify({
        code,
        message: error?.message,
        report: error?.report
      })}\n`
    )
    process.exitCode = 1
  }
}
