#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  canonicalSourceLockDigest,
  loadSourceLock,
  validateSourceLock
} from './verify-source-lock.mjs'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const CLOSED_ID_PATTERN = /^[a-z][a-z0-9-]*$/
const FORBIDDEN_ARGV_PATTERN = /[\0*?[\]{}|;&`$<>\\]/
const STORE_RECEIPT = '.githave-pnpm-store-receipt.json'
const PRISTINE_ROOT = 'vendor/paperclip/upstream'
const ANCHOR_MANIFEST = 'vendor/paperclip/paperclip.anchor-manifest.json'
const MAX_CHILD_OUTPUT_BYTES = 64 * 1024 * 1024
const ACPX_KNOWN_FAILURE = 'unresolved:historical_acpx_epipe_exit'
const PASS_EXECUTION = Object.freeze({ exitCode: 0, status: 'pass', unhandled: 0 })

const SUITE_BASELINES = Object.freeze({
  build: Object.freeze({
    acceptedExecutions: Object.freeze([PASS_EXECUTION]),
    assertions: 0,
    collected: 0,
    knownFailure: null,
    policyStatus: 'pass'
  }),
  'embedded-postgres': Object.freeze({
    acceptedExecutions: Object.freeze([PASS_EXECUTION]),
    assertions: 21,
    collected: 21,
    knownFailure: null,
    policyStatus: 'pass'
  }),
  'realtime-skill': Object.freeze({
    acceptedExecutions: Object.freeze([PASS_EXECUTION]),
    assertions: 4,
    collected: 4,
    knownFailure: null,
    policyStatus: 'pass'
  }),
  'claude-codex': Object.freeze({
    acceptedExecutions: Object.freeze([PASS_EXECUTION]),
    assertions: 46,
    collected: 46,
    knownFailure: null,
    policyStatus: 'pass'
  }),
  acpx: Object.freeze({
    acceptedExecutions: Object.freeze([
      PASS_EXECUTION,
      Object.freeze({ exitCode: 1, status: 'partial', unhandled: 13 })
    ]),
    assertions: 109,
    collected: 109,
    knownFailure: ACPX_KNOWN_FAILURE,
    policyStatus: 'partial'
  })
})

const SUITE_IDS = Object.freeze(Object.keys(SUITE_BASELINES))

class UpstreamVerificationError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'UpstreamVerificationError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new UpstreamVerificationError(code, message, report)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactObject(value, keys) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const expected = [...keys].sort(compareCodePoints)
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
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

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
}

function requireRelativePath(value, label, { allowDot = false } = {}) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    fail('INVALID_ANCHOR_MANIFEST', `${label} must be a relative POSIX path`)
  }
  const normalized = path.posix.normalize(value)
  if (
    normalized !== value ||
    (!allowDot && normalized === '.') ||
    normalized === '..' ||
    normalized.startsWith('../')
  ) {
    fail('INVALID_ANCHOR_MANIFEST', `${label} escaped its locked root`)
  }
  return normalized
}

function resolveWithin(root, relativePath, label, options) {
  const normalized = requireRelativePath(relativePath, label, options)
  const absoluteRoot = path.resolve(root)
  const resolved =
    normalized === '.' ? absoluteRoot : path.resolve(absoluteRoot, ...normalized.split('/'))
  if (resolved !== absoluteRoot && !resolved.startsWith(`${absoluteRoot}${path.sep}`)) {
    fail('INVALID_ANCHOR_MANIFEST', `${label} escaped its locked root`)
  }
  return resolved
}

function requireRegularFile(root, relativePath, label) {
  const absolute = resolveWithin(root, relativePath, label)
  let stats
  try {
    stats = fs.lstatSync(absolute)
  } catch {
    fail('INVALID_ANCHOR_MANIFEST', `${label} is unavailable`)
  }
  if (!stats.isFile()) fail('INVALID_ANCHOR_MANIFEST', `${label} is not a regular file`)
  return absolute
}

function validateExpected(actual, suiteId) {
  const expected = SUITE_BASELINES[suiteId]
  if (
    !exactObject(actual, [
      'acceptedExecutions',
      'assertions',
      'collected',
      'knownFailure',
      'policyStatus'
    ]) ||
    canonicalJson(actual) !== canonicalJson(expected)
  ) {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} evidence baseline is not exact`)
  }
}

function validateSuite(suite, suiteId, upstreamRoot) {
  if (
    !exactObject(suite, ['cwd', 'expected', 'id', 'pnpmArgv', 'resultFormat', 'testFiles']) ||
    suite.id !== suiteId ||
    !Array.isArray(suite.pnpmArgv) ||
    !Array.isArray(suite.testFiles)
  ) {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} suite record is not closed`)
  }
  const cwd = requireRelativePath(suite.cwd, `${suiteId} cwd`, { allowDot: true })
  const cwdPath = resolveWithin(upstreamRoot, cwd, `${suiteId} cwd`, { allowDot: true })
  let cwdStats
  try {
    cwdStats = fs.lstatSync(cwdPath)
  } catch {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} cwd is unavailable`)
  }
  if (!cwdStats.isDirectory()) {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} cwd is not a directory`)
  }
  validateExpected(suite.expected, suiteId)

  if (
    suite.pnpmArgv.length === 0 ||
    suite.pnpmArgv.some(
      (argument) =>
        typeof argument !== 'string' ||
        argument.length === 0 ||
        FORBIDDEN_ARGV_PATTERN.test(argument)
    )
  ) {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} argv contains dynamic authority`)
  }

  if (suiteId === 'build') {
    if (
      suite.resultFormat !== 'build-exit-v1' ||
      suite.testFiles.length !== 0 ||
      JSON.stringify(suite.pnpmArgv) !== JSON.stringify(['run', 'build'])
    ) {
      fail('INVALID_ANCHOR_MANIFEST', 'build suite is not exact')
    }
    return suite
  }

  if (suite.resultFormat !== 'vitest-json-v1' || suite.testFiles.length === 0) {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} test selection is incomplete`)
  }
  const seenFiles = new Set()
  for (const testFile of suite.testFiles) {
    const normalized = requireRelativePath(testFile, `${suiteId} test file`)
    if (seenFiles.has(normalized)) {
      fail('INVALID_ANCHOR_MANIFEST', `${suiteId} test file is duplicated`)
    }
    seenFiles.add(normalized)
    requireRegularFile(upstreamRoot, normalized, `${suiteId} test file`)
  }
  const expectedArgv = ['exec', 'vitest', 'run', ...suite.testFiles, '--reporter=json']
  if (JSON.stringify(suite.pnpmArgv) !== JSON.stringify(expectedArgv)) {
    fail('INVALID_ANCHOR_MANIFEST', `${suiteId} argv is not exact`)
  }
  return suite
}

export function parseArguments(argv) {
  if (
    !Array.isArray(argv) ||
    argv.length !== 2 ||
    typeof argv[0] !== 'string' ||
    !argv[0].startsWith('--suite=') ||
    argv[1] !== '--offline'
  ) {
    fail('INVALID_ARGUMENTS', 'Use --suite=<closed-suite> --offline')
  }
  const suite = argv[0].slice('--suite='.length)
  if (!SUITE_IDS.includes(suite)) {
    fail('INVALID_ARGUMENTS', 'Upstream suite is not in the closed suite set')
  }
  return { offline: true, suite }
}

export function validateAnchorManifest({ manifest, repositoryRoot, sourceLock } = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    !exactObject(manifest, ['anchors', 'schemaVersion', 'source', 'suites']) ||
    manifest.schemaVersion !== 1 ||
    !exactObject(manifest.source, ['commit', 'pristineDigest', 'tree']) ||
    !Array.isArray(manifest.anchors) ||
    manifest.anchors.length === 0 ||
    !Array.isArray(manifest.suites)
  ) {
    fail('INVALID_ANCHOR_MANIFEST', 'Anchor manifest root is not closed')
  }

  const repository = path.resolve(repositoryRoot)
  validateSourceLock({
    lock: sourceLock,
    mode: 'acquisition',
    repositoryRoot: repository,
    through: null
  })
  if (
    manifest.source.commit !== sourceLock.source.commit ||
    manifest.source.tree !== sourceLock.source.tree ||
    manifest.source.pristineDigest !== sourceLock.pristine.digest
  ) {
    fail('MANIFEST_SOURCE_MISMATCH', 'Anchor manifest is not bound to the locked pristine source')
  }

  const upstreamRoot = path.join(repository, ...PRISTINE_ROOT.split('/'))
  const anchorIds = new Set()
  const anchorPaths = new Set()
  for (const anchor of manifest.anchors) {
    if (
      !exactObject(anchor, ['consumers', 'id', 'marker', 'path', 'sha256']) ||
      !CLOSED_ID_PATTERN.test(anchor.id) ||
      !SHA256_PATTERN.test(anchor.sha256) ||
      !exactObject(anchor.marker, ['kind', 'value']) ||
      anchor.marker.kind !== 'literal' ||
      typeof anchor.marker.value !== 'string' ||
      anchor.marker.value.length === 0 ||
      !Array.isArray(anchor.consumers) ||
      anchor.consumers.length === 0 ||
      anchor.consumers.some((consumer) => !CLOSED_ID_PATTERN.test(consumer)) ||
      new Set(anchor.consumers).size !== anchor.consumers.length ||
      anchorIds.has(anchor.id) ||
      anchorPaths.has(anchor.path)
    ) {
      fail('INVALID_ANCHOR_MANIFEST', 'Anchor record is not closed and unique')
    }
    anchorIds.add(anchor.id)
    anchorPaths.add(anchor.path)
    const anchorFile = requireRegularFile(upstreamRoot, anchor.path, 'anchor path')
    if (sha256File(anchorFile) !== anchor.sha256) {
      fail('ANCHOR_DIGEST_MISMATCH', `Anchor bytes drifted: ${anchor.id}`)
    }
    if (!fs.readFileSync(anchorFile, 'utf8').includes(anchor.marker.value)) {
      fail('ANCHOR_MARKER_MISMATCH', `Anchor marker drifted: ${anchor.id}`)
    }
  }

  if (
    manifest.suites.length !== SUITE_IDS.length ||
    manifest.suites.some((suite, index) => suite?.id !== SUITE_IDS[index])
  ) {
    fail('INVALID_ANCHOR_MANIFEST', 'Exactly five ordered upstream suites are required')
  }
  manifest.suites.forEach((suite, index) => validateSuite(suite, SUITE_IDS[index], upstreamRoot))
  return manifest
}

function defaultBootstrapDriver(request) {
  const result = spawnSync(request.command, request.args, {
    ...request.options,
    maxBuffer: MAX_CHILD_OUTPUT_BYTES
  })
  return {
    error: result.error,
    exitCode: result.status,
    stderr: result.stderr ?? '',
    stdout: result.stdout ?? ''
  }
}

function parseVitestResult(stdout, exitCode) {
  let report
  try {
    report = JSON.parse(stdout.trim())
  } catch {
    fail('UPSTREAM_SUITE_POLICY_MISMATCH', 'Vitest did not emit one JSON result')
  }
  const assertions = report?.numPassedTests
  const collected = report?.numTotalTests
  const unhandled = Array.isArray(report?.unhandledErrors) ? report.unhandledErrors.length : 0
  if (
    !Number.isSafeInteger(assertions) ||
    assertions < 0 ||
    !Number.isSafeInteger(collected) ||
    collected < 0
  ) {
    fail('UPSTREAM_SUITE_POLICY_MISMATCH', 'Vitest JSON result has invalid counters')
  }
  return {
    assertions,
    collected,
    exitCode,
    status: unhandled > 0 ? 'partial' : exitCode === 0 ? 'pass' : 'fail',
    unhandled
  }
}

function assertExpectedResult(actual, expected, suite) {
  const executionAccepted = expected.acceptedExecutions.some(
    (execution) =>
      execution.exitCode === actual.exitCode &&
      execution.status === actual.status &&
      execution.unhandled === actual.unhandled
  )
  if (
    actual.assertions !== expected.assertions ||
    actual.collected !== expected.collected ||
    !executionAccepted
  ) {
    fail('UPSTREAM_SUITE_POLICY_MISMATCH', `${suite} did not match its locked baseline`, {
      schemaVersion: 1,
      status: 'fail',
      code: 'UPSTREAM_SUITE_POLICY_MISMATCH',
      suite,
      actual,
      expected
    })
  }
  return {
    knownFailure: expected.knownFailure,
    policyStatus: expected.policyStatus
  }
}

export function runLockedSuite({
  bootstrapDriver = defaultBootstrapDriver,
  manifest,
  repositoryRoot,
  sourceLock,
  suite,
  verifiedStorePath
} = {}) {
  if (
    typeof bootstrapDriver !== 'function' ||
    typeof repositoryRoot !== 'string' ||
    !SUITE_IDS.includes(suite) ||
    typeof verifiedStorePath !== 'string'
  ) {
    fail('INVALID_ARGUMENTS', 'Locked suite execution input is incomplete')
  }
  const repository = path.resolve(repositoryRoot)
  const validated = validateAnchorManifest({ manifest, repositoryRoot: repository, sourceLock })
  const suiteRecord = validated.suites[SUITE_IDS.indexOf(suite)]
  let storeStats
  try {
    storeStats = fs.lstatSync(verifiedStorePath)
  } catch {
    fail('PNPM_STORE_CACHE_MISS', 'Verified pnpm store is unavailable')
  }
  if (!storeStats.isDirectory()) fail('PNPM_STORE_CACHE_MISS', 'Verified pnpm store is invalid')

  const workRoot = path.join(repository, '.cache/paperclip/upstream-runs')
  fs.mkdirSync(workRoot, { recursive: true })
  const temporaryRoot = fs.mkdtempSync(path.join(workRoot, '.suite-'))
  try {
    const temporarySource = path.join(temporaryRoot, 'source')
    const temporaryStore = path.join(temporaryRoot, 'store')
    fs.cpSync(path.join(repository, ...PRISTINE_ROOT.split('/')), temporarySource, {
      recursive: true,
      verbatimSymlinks: true
    })
    fs.cpSync(path.resolve(verifiedStorePath), temporaryStore, {
      recursive: true,
      verbatimSymlinks: true
    })
    const bootstrap = path.join(repository, 'scripts/paperclip/bootstrap-pnpm.mjs')
    const options = { cwd: repository, encoding: 'utf8', shell: false }
    const installResult = bootstrapDriver({
      args: [
        bootstrap,
        '--mode=offline',
        '--',
        '--dir',
        temporarySource,
        'install',
        '--offline',
        '--frozen-lockfile',
        '--store-dir',
        temporaryStore
      ],
      command: process.execPath,
      options
    })
    if (installResult?.error !== undefined || installResult?.exitCode !== 0) {
      fail('UPSTREAM_OFFLINE_INSTALL_FAILED', 'Locked offline install failed')
    }

    const suiteCwd =
      suiteRecord.cwd === '.'
        ? temporarySource
        : path.join(temporarySource, ...suiteRecord.cwd.split('/'))
    const suiteResult = bootstrapDriver({
      args: [bootstrap, '--mode=offline', '--', '--dir', suiteCwd, ...suiteRecord.pnpmArgv],
      command: process.execPath,
      options
    })
    if (suiteResult?.error !== undefined || !Number.isInteger(suiteResult?.exitCode)) {
      fail('UPSTREAM_SUITE_EXECUTION_FAILED', `${suite} execution failed`)
    }
    const actual =
      suiteRecord.resultFormat === 'build-exit-v1'
        ? {
            assertions: 0,
            collected: 0,
            exitCode: suiteResult.exitCode,
            status: suiteResult.exitCode === 0 ? 'pass' : 'fail',
            unhandled: 0
          }
        : parseVitestResult(suiteResult.stdout, suiteResult.exitCode)
    const policy = assertExpectedResult(actual, suiteRecord.expected, suite)
    return {
      argv: [...suiteRecord.pnpmArgv],
      assertions: actual.assertions,
      collected: actual.collected,
      executionStatus: actual.status,
      exitCode: actual.exitCode,
      knownFailure: policy.knownFailure,
      status: policy.policyStatus,
      suite,
      unhandled: actual.unhandled
    }
  } finally {
    fs.rmSync(temporaryRoot, { force: true, recursive: true })
  }
}

function digestDirectory(root, excludedBasename = null) {
  const records = []

  function visit(directory, prefix = '') {
    let entries
    try {
      entries = fs
        .readdirSync(directory, { withFileTypes: true })
        .sort((left, right) => compareCodePoints(left.name, right.name))
    } catch {
      fail('PNPM_STORE_CACHE_MISS', 'Offline pnpm store is unavailable')
    }
    for (const entry of entries) {
      if (prefix === '' && entry.name === excludedBasename) continue
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(absolute, relative)
        continue
      }
      if (!entry.isFile()) fail('PNPM_STORE_DIGEST_MISMATCH', 'pnpm store is not closed')
      const bytes = fs.readFileSync(absolute)
      records.push({ path: relative, sha256: sha256Bytes(bytes), size: bytes.length })
    }
  }

  visit(root)
  return { digest: sha256Bytes(canonicalJson(records)), files: records.length }
}

function resolveVerifiedStore(repositoryRoot, sourceLock) {
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  const storePath = path.join(
    repositoryRoot,
    '.cache/paperclip/pnpm-store',
    sourceLockDigest,
    'store'
  )
  let receipt
  try {
    receipt = JSON.parse(fs.readFileSync(path.join(storePath, STORE_RECEIPT), 'utf8'))
  } catch {
    fail('PNPM_STORE_CACHE_MISS', 'Offline pnpm store receipt is missing')
  }
  if (
    !exactObject(receipt, ['contentDigest', 'files', 'schemaVersion', 'sourceLockDigest']) ||
    receipt.schemaVersion !== 1 ||
    receipt.sourceLockDigest !== sourceLockDigest ||
    !SHA256_PATTERN.test(receipt.contentDigest) ||
    !Number.isSafeInteger(receipt.files) ||
    receipt.files <= 0
  ) {
    fail('PNPM_STORE_CACHE_MISS', 'Offline pnpm store receipt is invalid')
  }
  const actual = digestDirectory(storePath, STORE_RECEIPT)
  if (actual.digest !== receipt.contentDigest || actual.files !== receipt.files) {
    fail('PNPM_STORE_DIGEST_MISMATCH', 'Offline pnpm store bytes drifted')
  }
  return { receipt, sourceLockDigest, storePath }
}

function loadAnchorManifest(manifestPath) {
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    fail('INVALID_ANCHOR_MANIFEST', 'Paperclip anchor manifest is unavailable or invalid JSON')
  }
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  try {
    const selection = parseArguments(process.argv.slice(2))
    const sourceLock = loadSourceLock(
      path.join(repositoryRoot, 'vendor/paperclip/paperclip.source-lock.json')
    )
    const manifest = loadAnchorManifest(path.join(repositoryRoot, ANCHOR_MANIFEST))
    validateAnchorManifest({ manifest, repositoryRoot, sourceLock })
    const verifiedStore = resolveVerifiedStore(repositoryRoot, sourceLock)
    const result = runLockedSuite({
      manifest,
      repositoryRoot,
      sourceLock,
      suite: selection.suite,
      verifiedStorePath: verifiedStore.storePath
    })
    process.stdout.write(
      `${JSON.stringify({
        schemaVersion: 1,
        status: result.status,
        offline: true,
        sourceLockDigest: verifiedStore.sourceLockDigest,
        ...result
      })}\n`
    )
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_UPSTREAM_ERROR'
    const report = error?.report ?? {
      schemaVersion: 1,
      status: 'fail',
      code,
      message: error?.message ?? 'Unexpected upstream verification failure'
    }
    process.stderr.write(`${JSON.stringify(report)}\n`)
    process.exitCode = code === 'INVALID_ARGUMENTS' ? 2 : 1
  }
}
