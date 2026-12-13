#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const INTEGRATION_TEST_PATH = 'tests/paperclip/integration/noAutoMutation.test.mjs'

const MAX_TEST_OUTPUT_BYTES = 64 * 1024 * 1024
const EVIDENCE_PREFIX = 'GITHAVE_PAPERCLIP_EVIDENCE '

class NoAutoMutationVerificationError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'NoAutoMutationVerificationError'
    this.code = code
    this.report = report
  }
}

function fail(code, message, report) {
  throw new NoAutoMutationVerificationError(code, message, report)
}

function readTapCount(output, label) {
  const match = output.match(new RegExp(`^# ${label} (\\d+)\\s*$`, 'm'))
  return match === null ? 0 : Number.parseInt(match[1], 10)
}

function readEvidenceStatus(output) {
  for (const line of output.split(/\r?\n/u)) {
    const normalized = line.replace(/^#\s*/u, '')
    if (!normalized.startsWith(EVIDENCE_PREFIX)) continue
    try {
      const evidence = JSON.parse(normalized.slice(EVIDENCE_PREFIX.length))
      return typeof evidence?.status === 'string' ? evidence.status : 'Unknown'
    } catch {
      return 'Unknown'
    }
  }
  return 'Verified'
}

function createReport(child) {
  const stdout = typeof child.stdout === 'string' ? child.stdout : ''
  return {
    collected: readTapCount(stdout, 'tests'),
    evidenceStatus: readEvidenceStatus(stdout),
    exitCode: Number.isInteger(child.status) ? child.status : 1,
    mode: 'release',
    skipped: readTapCount(stdout, 'skipped'),
    status: child.status === 0 ? 'pass' : 'fail',
    test: INTEGRATION_TEST_PATH
  }
}

export function createChildEnvironment(sourceEnvironment = {}) {
  const environment = { ...sourceEnvironment }
  delete environment.NODE_TEST_CONTEXT
  return environment
}

export function buildNoAutoMutationInvocation(repositoryRoot) {
  if (typeof repositoryRoot !== 'string' || repositoryRoot.length === 0) {
    throw new TypeError('repositoryRoot must be a non-empty string')
  }
  return {
    args: ['--test', '--test-reporter=tap', INTEGRATION_TEST_PATH],
    command: process.execPath,
    options: {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: createChildEnvironment(process.env),
      maxBuffer: MAX_TEST_OUTPUT_BYTES,
      shell: false
    }
  }
}

export function runNoAutoMutationVerification({ repositoryRoot, spawnSyncImpl = spawnSync } = {}) {
  if (typeof spawnSyncImpl !== 'function') {
    throw new TypeError('spawnSyncImpl must be a function')
  }
  const invocation = buildNoAutoMutationInvocation(repositoryRoot)
  const child = spawnSyncImpl(invocation.command, invocation.args, invocation.options)
  const report = createReport(child)

  if (child?.error !== undefined) {
    fail('TEST_RUNNER_CHILD_ERROR', child.error.message, report)
  }
  if (child?.signal !== null && child?.signal !== undefined) {
    fail('TEST_RUN_SIGNALED', `No-auto mutation proof received ${child.signal}`, {
      ...report,
      signal: child.signal
    })
  }
  if (child?.status !== 0) {
    fail('TEST_RUN_FAILED', `No-auto mutation proof exited with code ${report.exitCode}`, report)
  }
  if (report.collected === 0) {
    report.exitCode = 1
    report.status = 'fail'
    fail('NO_TESTS_COLLECTED', 'No-auto mutation proof collected zero tests', report)
  }
  if (report.skipped > 0) {
    report.exitCode = 1
    report.status = 'fail'
    fail('REQUIRED_TEST_SKIPPED', 'No-auto mutation release proof was skipped', report)
  }
  if (report.evidenceStatus !== 'Verified') {
    report.exitCode = 1
    report.status = 'fail'
    fail('UNVERIFIED_EVIDENCE', `No-auto mutation evidence is ${report.evidenceStatus}`, report)
  }

  return report
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  if (process.argv.length !== 2) {
    process.stderr.write(
      `${JSON.stringify({
        code: 'INVALID_ARGUMENTS',
        message: 'verify-no-auto-mutation.mjs accepts no arguments'
      })}\n`
    )
    process.exitCode = 1
  } else {
    try {
      const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
      const report = runNoAutoMutationVerification({ repositoryRoot })
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_VERIFICATION_ERROR'
      process.stderr.write(
        `${JSON.stringify({
          code,
          message: error?.message,
          report: error?.report
        })}\n`
      )
      process.exitCode = Number.isInteger(error?.report?.exitCode) ? error.report.exitCode : 1
    }
  }
}
