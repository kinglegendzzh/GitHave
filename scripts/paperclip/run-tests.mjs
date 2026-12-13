#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const SUPPORTED_SUITES = Object.freeze(['unit', 'integration', 'e2e'])

const SUPPORTED_MODES = new Set(['development', 'release'])
const MAX_TEST_OUTPUT_BYTES = 64 * 1024 * 1024

class PaperclipTestRunnerError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'PaperclipTestRunnerError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new PaperclipTestRunnerError(code, message, report)
}

function isSupportedSuite(suite) {
  return SUPPORTED_SUITES.includes(suite)
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('INVALID_ARGUMENTS', 'Arguments must be an array of strings')
  }

  if (argv.length < 1 || argv.length > 2 || !isSupportedSuite(argv[0])) {
    fail(
      'INVALID_ARGUMENTS',
      'Usage: run-tests.mjs <unit|integration|e2e> [--release|--mode=development|--mode=release]'
    )
  }

  let mode = 'development'
  if (argv.length === 2) {
    if (argv[1] === '--release' || argv[1] === '--mode=release') {
      mode = 'release'
    } else if (argv[1] !== '--mode=development') {
      fail('INVALID_ARGUMENTS', `Unsupported runner option: ${argv[1]}`)
    }
  }

  return { mode, suite: argv[0] }
}

export function enumerateSuiteFiles(repositoryRoot, suite) {
  if (!isSupportedSuite(suite)) {
    fail('UNKNOWN_SUITE', `Unknown Paperclip test suite: ${suite}`)
  }
  if (typeof repositoryRoot !== 'string' || repositoryRoot.length === 0) {
    fail('INVALID_ARGUMENTS', 'repositoryRoot must be a non-empty string')
  }

  const suiteDirectory = path.join(repositoryRoot, 'tests', 'paperclip', suite)
  let entries
  try {
    entries = fs.readdirSync(suiteDirectory, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
    .map((entry) => path.join(suiteDirectory, entry.name))
    .sort((left, right) => left.localeCompare(right, 'en'))
}

export function buildTestChildInvocation(files, suite) {
  if (!Array.isArray(files) || files.some((file) => typeof file !== 'string')) {
    fail('INVALID_ARGUMENTS', 'Test files must be an array of paths')
  }

  const args = ['--test', '--test-reporter=tap']
  if (suite === 'integration') args.push('--test-concurrency=1')
  args.push(...files)

  return {
    command: process.execPath,
    args,
    options: {
      encoding: 'utf8',
      shell: false
    }
  }
}

function readTapCount(output, label) {
  const match = output.match(new RegExp(`^# ${label} (\\d+)\\s*$`, 'm'))
  return match === null ? 0 : Number.parseInt(match[1], 10)
}

function createReport({ child, mode, suite }) {
  const stdout = child.stdout ?? ''
  const stderr = child.stderr ?? ''
  return {
    collected: readTapCount(stdout, 'tests'),
    exitCode: Number.isInteger(child.status) ? child.status : 1,
    mode,
    skipped: readTapCount(stdout, 'skipped'),
    status: child.status === 0 ? 'pass' : 'fail',
    stderr,
    stdout,
    suite
  }
}

function createChildEnvironment() {
  const environment = { ...process.env }
  delete environment.NODE_TEST_CONTEXT
  return environment
}

export function runSuite({ mode, repositoryRoot, suite } = {}) {
  if (!SUPPORTED_MODES.has(mode) || !isSupportedSuite(suite)) {
    fail('INVALID_ARGUMENTS', 'runSuite requires a supported mode and suite')
  }

  const files = enumerateSuiteFiles(repositoryRoot, suite)
  if (files.length === 0) {
    fail('NO_TEST_FILES', `No Paperclip ${suite} test files were found`, {
      collected: 0,
      exitCode: 1,
      mode,
      skipped: 0,
      status: 'fail',
      suite
    })
  }

  const invocation = buildTestChildInvocation(files, suite)
  const child = spawnSync(invocation.command, invocation.args, {
    ...invocation.options,
    cwd: repositoryRoot,
    env: createChildEnvironment(),
    maxBuffer: MAX_TEST_OUTPUT_BYTES
  })
  const report = createReport({ child, mode, suite })

  if (child.error !== undefined) {
    fail('TEST_RUNNER_CHILD_ERROR', child.error.message, report)
  }
  if (child.status !== 0) {
    fail('TEST_RUN_FAILED', `Paperclip ${suite} tests exited with code ${report.exitCode}`, report)
  }
  if (report.collected === 0) {
    report.exitCode = 1
    report.status = 'fail'
    fail('NO_TESTS_COLLECTED', `Paperclip ${suite} collected zero tests`, report)
  }
  if (mode === 'release' && report.skipped > 0) {
    report.exitCode = 1
    report.status = 'fail'
    fail('REQUIRED_TEST_SKIPPED', `Paperclip ${suite} skipped required release tests`, report)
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
  try {
    const selection = parseArguments(process.argv.slice(2))
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const report = runSuite({ ...selection, repositoryRoot })
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_RUNNER_ERROR'
    const report = error?.report
    process.stderr.write(`${JSON.stringify({ code, message: error?.message, report })}\n`)
    process.exitCode =
      Number.isInteger(report?.exitCode) && report.exitCode !== 0 ? report.exitCode : 1
  }
}
