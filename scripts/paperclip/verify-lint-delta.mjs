#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const DELEGATED_LINT_PREFIXES = Object.freeze([
  Object.freeze({ prefix: '.cache/paperclip/', reason: 'paperclip-build-cache' }),
  Object.freeze({
    prefix: '.paperclip/worktrees/',
    reason: 'paperclip-managed-worktree'
  }),
  Object.freeze({
    prefix: 'bin/FAISSService/.env/',
    reason: 'generated-python-environment'
  }),
  Object.freeze({
    prefix: 'specs/012-paperclip-product-parity/evidence/epoch-',
    reason: 'paperclip-frozen-core-evidence'
  }),
  Object.freeze({
    prefix: 'vendor/paperclip/upstream/',
    reason: 'paperclip-locked-pristine'
  })
])
const FULL_LINT_PATTERNS = Object.freeze(['.'])
const COMMIT_PATTERN = /^[a-f0-9]{40}$/
const MAX_GIT_OUTPUT_BYTES = 32 * 1024 * 1024
const LINT_BASELINE_SCHEMA_VERSION = 1

class LintDeltaError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'LintDeltaError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new LintDeltaError(code, message, report)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function requireRepositoryRelativePath(value, code = 'INVALID_ARGUMENTS') {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    fail(code, 'Path must be a repository-relative POSIX path')
  }
  const normalized = path.posix.normalize(value)
  if (normalized !== value || normalized === '..' || normalized.startsWith('../')) {
    fail(code, 'Path must not escape the repository')
  }
  return normalized
}

function resolveWithinRepository(repositoryRoot, relativePath, code = 'INVALID_ARGUMENTS') {
  const normalized = requireRepositoryRelativePath(relativePath, code)
  const root = path.resolve(repositoryRoot)
  const resolved = path.resolve(root, ...normalized.split('/'))
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    fail(code, 'Path escaped the repository')
  }
  return resolved
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

export function parseArguments(argv) {
  if (
    !Array.isArray(argv) ||
    argv.length !== 1 ||
    typeof argv[0] !== 'string' ||
    !argv[0].startsWith('--baseline=')
  ) {
    fail('INVALID_ARGUMENTS', 'Usage: verify-lint-delta.mjs --baseline=<repo-relative.json>')
  }
  const baseline = argv[0].slice('--baseline='.length)
  requireRepositoryRelativePath(baseline)
  if (!baseline.endsWith('.json')) {
    fail('INVALID_ARGUMENTS', 'Lint baseline must be a JSON file')
  }
  return { baseline }
}

function validateBaselineShape(baseline) {
  const repository = baseline?.repository
  const eslint = baseline?.eslint
  const lint = baseline?.commands?.lint
  if (
    !isPlainObject(baseline) ||
    baseline.schemaVersion !== LINT_BASELINE_SCHEMA_VERSION ||
    !isPlainObject(repository) ||
    !COMMIT_PATTERN.test(repository.baseCommit) ||
    !isPlainObject(eslint) ||
    eslint.package !== 'eslint' ||
    eslint.resolution !== 'repo-local' ||
    typeof eslint.version !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(eslint.version) ||
    !SHA256_PATTERN.test(eslint.configSha256) ||
    !isPlainObject(lint) ||
    !isNonNegativeInteger(lint.errors) ||
    !isNonNegativeInteger(lint.warnings) ||
    !isNonNegativeInteger(lint.problems) ||
    lint.problems !== lint.errors + lint.warnings
  ) {
    fail('INVALID_BASELINE', 'Gate 0 lint baseline is missing exact immutable evidence')
  }
  requireRepositoryRelativePath(eslint.configPath, 'INVALID_BASELINE')
  return baseline
}

export function loadBaseline({ baselinePath, repositoryRoot } = {}) {
  if (
    typeof baselinePath !== 'string' ||
    baselinePath.length === 0 ||
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0
  ) {
    fail('INVALID_ARGUMENTS', 'baselinePath and repositoryRoot are required')
  }
  const absoluteBaselinePath = path.resolve(baselinePath)
  const absoluteRepositoryRoot = path.resolve(repositoryRoot)
  if (
    absoluteBaselinePath !== absoluteRepositoryRoot &&
    !absoluteBaselinePath.startsWith(`${absoluteRepositoryRoot}${path.sep}`)
  ) {
    fail('INVALID_BASELINE', 'Gate 0 baseline must be inside the repository')
  }
  let bytes
  try {
    bytes = fs.readFileSync(absoluteBaselinePath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      fail('UNKNOWN_BASELINE', 'Gate 0 lint baseline does not exist')
    }
    fail('INVALID_BASELINE', 'Gate 0 lint baseline could not be read')
  }
  try {
    return validateBaselineShape(JSON.parse(bytes))
  } catch (error) {
    if (error instanceof LintDeltaError) throw error
    fail('INVALID_BASELINE', 'Gate 0 lint baseline is not valid JSON')
  }
}

function runGit(repositoryRoot, args, acceptedStatuses = [0]) {
  const result = spawnSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
    shell: false
  })
  if (result.error !== undefined || !acceptedStatuses.includes(result.status)) {
    fail('GIT_ENUMERATION_FAILED', `git ${args[0]} could not enumerate the lint delta`)
  }
  return result
}

function validateGitRepository(repositoryRoot) {
  let topLevel
  try {
    topLevel = fs.realpathSync(
      runGit(repositoryRoot, ['rev-parse', '--show-toplevel']).stdout.trim()
    )
  } catch (error) {
    if (error instanceof LintDeltaError) throw error
    fail('GIT_ENUMERATION_FAILED', 'Repository root is not a Git worktree')
  }
  let expected
  try {
    expected = fs.realpathSync(repositoryRoot)
  } catch {
    fail('GIT_ENUMERATION_FAILED', 'Repository root does not exist')
  }
  if (topLevel !== expected) {
    fail('GIT_ENUMERATION_FAILED', 'Lint delta must run at the exact repository root')
  }
}

function parseNameStatus(output, source) {
  if (output.length === 0) return []
  const fields = output.split('\0')
  if (fields.at(-1) === '') fields.pop()
  const records = []
  for (let index = 0; index < fields.length; ) {
    const status = fields[index]
    index += 1
    if (!/^[ACMR](?:\d{1,3})?$/.test(status)) {
      fail('GIT_ENUMERATION_FAILED', `Unexpected Git status in ${source}`)
    }
    let file
    if (status.startsWith('R') || status.startsWith('C')) {
      if (index + 1 >= fields.length) {
        fail('GIT_ENUMERATION_FAILED', `Incomplete Git rename record in ${source}`)
      }
      index += 1
      file = fields[index]
      index += 1
    } else {
      if (index >= fields.length) {
        fail('GIT_ENUMERATION_FAILED', `Incomplete Git path record in ${source}`)
      }
      file = fields[index]
      index += 1
    }
    records.push(requireRepositoryRelativePath(file, 'GIT_ENUMERATION_FAILED'))
  }
  return records
}

function parseUntracked(output) {
  if (output.length === 0) return []
  const fields = output.split('\0')
  if (fields.at(-1) === '') fields.pop()
  return fields.map((file) => requireRepositoryRelativePath(file, 'GIT_ENUMERATION_FAILED'))
}

export function collectChangedFiles({ baseCommit, repositoryRoot } = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    typeof baseCommit !== 'string' ||
    !COMMIT_PATTERN.test(baseCommit)
  ) {
    fail('INVALID_ARGUMENTS', 'collectChangedFiles requires a full baseline commit')
  }
  const root = path.resolve(repositoryRoot)
  validateGitRepository(root)

  let resolvedBase
  try {
    resolvedBase = runGit(root, ['rev-parse', '--verify', `${baseCommit}^{commit}`]).stdout.trim()
  } catch {
    fail('UNKNOWN_BASELINE_COMMIT', 'Gate 0 baseline commit is unavailable')
  }
  if (resolvedBase !== baseCommit) {
    fail('UNKNOWN_BASELINE_COMMIT', 'Gate 0 baseline commit did not resolve exactly')
  }
  const ancestry = runGit(root, ['merge-base', '--is-ancestor', baseCommit, 'HEAD'], [0, 1])
  if (ancestry.status !== 0) {
    fail('UNKNOWN_BASELINE_COMMIT', 'Gate 0 baseline is not an ancestor of HEAD')
  }

  const commands = [
    {
      args: [
        'diff',
        '--name-status',
        '-z',
        '--diff-filter=ACMR',
        '--find-renames',
        `${baseCommit}...HEAD`,
        '--'
      ],
      source: 'base...HEAD'
    },
    {
      args: [
        'diff',
        '--cached',
        '--name-status',
        '-z',
        '--diff-filter=ACMR',
        '--find-renames',
        '--'
      ],
      source: 'index'
    },
    {
      args: ['diff', '--name-status', '-z', '--diff-filter=ACMR', '--find-renames', '--'],
      source: 'worktree'
    }
  ]
  const candidates = new Map()
  for (const { args, source } of commands) {
    for (const file of parseNameStatus(runGit(root, args).stdout, source)) {
      if (!candidates.has(file)) candidates.set(file, new Set())
      candidates.get(file).add(source)
    }
  }
  for (const file of parseUntracked(
    runGit(root, ['ls-files', '--others', '--exclude-standard', '-z', '--']).stdout
  )) {
    if (!candidates.has(file)) candidates.set(file, new Set())
    candidates.get(file).add('untracked')
  }

  return [...candidates.entries()]
    .sort(([left], [right]) => compareCodePoints(left, right))
    .map(([file, sources]) => ({ file, sources: [...sources] }))
}

export function resolveRepositoryEslint({ baseline, repositoryRoot } = {}) {
  validateBaselineShape(baseline)
  if (typeof repositoryRoot !== 'string' || repositoryRoot.length === 0) {
    fail('INVALID_ARGUMENTS', 'repositoryRoot is required')
  }
  const root = path.resolve(repositoryRoot)
  try {
    const repositoryRequire = createRequire(path.join(root, 'package.json'))
    const eslintEntry = fs.realpathSync(repositoryRequire.resolve('eslint'))
    const nodeModulesRoot = `${fs.realpathSync(path.join(root, 'node_modules'))}${path.sep}`
    if (!eslintEntry.startsWith(nodeModulesRoot)) {
      fail('REPOSITORY_ESLINT_UNAVAILABLE', 'ESLint resolved outside repository node_modules')
    }
    const eslintModule = repositoryRequire('eslint')
    if (
      typeof eslintModule?.ESLint !== 'function' ||
      eslintModule.ESLint.version !== baseline.eslint.version
    ) {
      fail('REPOSITORY_ESLINT_UNAVAILABLE', 'Repository ESLint version does not match Gate 0')
    }
    const configPath = resolveWithinRepository(root, baseline.eslint.configPath, 'INVALID_BASELINE')
    if (
      !fs.lstatSync(configPath).isFile() ||
      sha256File(configPath) !== baseline.eslint.configSha256
    ) {
      fail('REPOSITORY_ESLINT_UNAVAILABLE', 'ESLint config does not match Gate 0')
    }
    return {
      ESLint: eslintModule.ESLint,
      configPath: baseline.eslint.configPath,
      entryPath: eslintEntry,
      version: eslintModule.ESLint.version
    }
  } catch (error) {
    if (error instanceof LintDeltaError) throw error
    fail('REPOSITORY_ESLINT_UNAVAILABLE', 'Repository-local ESLint could not be resolved')
  }
}

function validateCandidate(candidate) {
  if (!isPlainObject(candidate) || !Array.isArray(candidate.sources)) {
    fail('INVALID_LINT_INPUT', 'Changed-file candidate is malformed')
  }
  const file = requireRepositoryRelativePath(candidate.file, 'INVALID_LINT_INPUT')
  if (
    candidate.sources.length === 0 ||
    candidate.sources.some(
      (source) => !['base...HEAD', 'index', 'worktree', 'untracked'].includes(source)
    )
  ) {
    fail('INVALID_LINT_INPUT', 'Changed-file candidate has an unknown source')
  }
  return file
}

function delegatedLintReason(file) {
  return DELEGATED_LINT_PREFIXES.find(({ prefix }) => file.startsWith(prefix))?.reason ?? null
}

export function buildFullLintPatterns() {
  return [...FULL_LINT_PATTERNS]
}

export function buildLintIgnorePatterns() {
  return DELEGATED_LINT_PREFIXES.map(({ prefix }) => `${prefix}**`)
}

export async function classifyApplicableFiles({ candidates, eslint, repositoryRoot } = {}) {
  if (
    !Array.isArray(candidates) ||
    typeof eslint?.isPathIgnored !== 'function' ||
    typeof eslint?.calculateConfigForFile !== 'function' ||
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0
  ) {
    fail('INVALID_LINT_INPUT', 'ESLint applicability input is incomplete')
  }
  const applicable = []
  const skipped = []
  for (const candidate of candidates) {
    const file = validateCandidate(candidate)
    const absolutePath = resolveWithinRepository(
      rootPath(repositoryRoot),
      file,
      'INVALID_LINT_INPUT'
    )
    let stats
    try {
      stats = fs.lstatSync(absolutePath)
    } catch (error) {
      if (error?.code === 'ENOENT') {
        skipped.push({ file, reason: 'missing' })
        continue
      }
      throw error
    }
    if (!stats.isFile()) {
      skipped.push({ file, reason: 'non-file' })
      continue
    }
    const delegatedReason = delegatedLintReason(file)
    if (delegatedReason !== null) {
      skipped.push({ file, reason: delegatedReason })
      continue
    }
    if (await eslint.isPathIgnored(file)) {
      skipped.push({ file, reason: 'eslint-ignored' })
      continue
    }
    const config = await eslint.calculateConfigForFile(file)
    if (config === undefined || config === null) {
      skipped.push({ file, reason: 'no-eslint-config' })
      continue
    }
    applicable.push(file)
  }
  return { applicable, skipped }
}

function rootPath(repositoryRoot) {
  return path.resolve(repositoryRoot)
}

function validateLintResult(result) {
  if (
    !isPlainObject(result) ||
    typeof result.file !== 'string' ||
    !isNonNegativeInteger(result.errorCount) ||
    !isNonNegativeInteger(result.warningCount)
  ) {
    fail('INVALID_LINT_INPUT', 'ESLint result is malformed')
  }
  return requireRepositoryRelativePath(result.file, 'INVALID_LINT_INPUT')
}

export function evaluateLintDelta({
  applicable,
  baseline,
  candidates,
  changedResults,
  fullResults
} = {}) {
  validateBaselineShape(baseline)
  if (
    !Array.isArray(applicable) ||
    !Array.isArray(candidates) ||
    !Array.isArray(changedResults) ||
    !isPlainObject(fullResults) ||
    !isNonNegativeInteger(fullResults.errorCount) ||
    !isNonNegativeInteger(fullResults.warningCount)
  ) {
    fail('INVALID_LINT_INPUT', 'Lint delta evaluation input is incomplete')
  }
  const candidateFiles = new Set(candidates.map(validateCandidate))
  const applicableFiles = applicable.map((file) =>
    requireRepositoryRelativePath(file, 'INVALID_LINT_INPUT')
  )
  if (
    new Set(applicableFiles).size !== applicableFiles.length ||
    applicableFiles.some((file) => !candidateFiles.has(file))
  ) {
    fail('INVALID_LINT_INPUT', 'Applicable files do not exactly belong to the candidate set')
  }
  const resultFiles = changedResults.map(validateLintResult)
  if (
    new Set(resultFiles).size !== resultFiles.length ||
    resultFiles.length !== applicableFiles.length ||
    resultFiles.some((file) => !applicableFiles.includes(file))
  ) {
    fail('INCOMPLETE_CHANGED_LINT', 'Every applicable changed file needs exactly one result')
  }

  const changedErrorCount = changedResults.reduce((total, result) => total + result.errorCount, 0)
  const changedWarningCount = changedResults.reduce(
    (total, result) => total + result.warningCount,
    0
  )
  const gates = {
    changedFilesZeroErrors: changedErrorCount === 0 ? 'pass' : 'fail',
    fullRepositoryErrorBaseline:
      fullResults.errorCount <= baseline.commands.lint.errors ? 'pass' : 'fail'
  }
  const report = {
    schemaVersion: 1,
    status:
      gates.changedFilesZeroErrors === 'pass' && gates.fullRepositoryErrorBaseline === 'pass'
        ? 'pass'
        : 'fail',
    baseline: {
      commit: baseline.repository.baseCommit,
      fullErrorCount: baseline.commands.lint.errors,
      fullWarningCount: baseline.commands.lint.warnings
    },
    gates,
    changed: {
      applicable: [...applicableFiles],
      candidates,
      errorCount: changedErrorCount,
      results: changedResults,
      warningCount: changedWarningCount
    },
    full: {
      errorCount: fullResults.errorCount,
      warningCount: fullResults.warningCount
    }
  }
  if (changedErrorCount > 0) {
    fail('CHANGED_FILE_ERRORS', 'A changed ESLint-applicable file introduced an error', report)
  }
  if (fullResults.errorCount > baseline.commands.lint.errors) {
    fail(
      'FULL_REPOSITORY_ERROR_REGRESSION',
      'Full repository errors exceeded the Gate 0 baseline',
      report
    )
  }
  return report
}

function normalizeLintResults(results, repositoryRoot) {
  return results
    .map((result) => {
      const relative = path.relative(repositoryRoot, result.filePath).split(path.sep).join('/')
      return {
        errorCount: result.errorCount,
        file: requireRepositoryRelativePath(relative, 'INVALID_LINT_RESULT'),
        warningCount: result.warningCount
      }
    })
    .sort((left, right) => compareCodePoints(left.file, right.file))
}

function sumLintResults(results) {
  return {
    errorCount: results.reduce((total, result) => total + result.errorCount, 0),
    warningCount: results.reduce((total, result) => total + result.warningCount, 0)
  }
}

export async function verifyLintDelta({ baselinePath, repositoryRoot } = {}) {
  const root = rootPath(repositoryRoot)
  const baseline = loadBaseline({ baselinePath, repositoryRoot: root })
  const candidates = collectChangedFiles({
    baseCommit: baseline.repository.baseCommit,
    repositoryRoot: root
  })
  const { ESLint } = resolveRepositoryEslint({ baseline, repositoryRoot: root })
  const eslint = new ESLint({
    cache: false,
    cwd: root,
    ignorePatterns: buildLintIgnorePatterns()
  })
  const { applicable, skipped } = await classifyApplicableFiles({
    candidates,
    eslint,
    repositoryRoot: root
  })
  const changedRawResults = applicable.length === 0 ? [] : await eslint.lintFiles(applicable)
  const changedResults = normalizeLintResults(changedRawResults, root)
  const fullRawResults = await eslint.lintFiles(buildFullLintPatterns())
  const report = evaluateLintDelta({
    applicable,
    baseline,
    candidates,
    changedResults,
    fullResults: sumLintResults(fullRawResults)
  })
  report.changed.skipped = skipped
  report.eslint = {
    configPath: baseline.eslint.configPath,
    resolution: 'repo-local',
    version: baseline.eslint.version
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
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  try {
    const { baseline } = parseArguments(process.argv.slice(2))
    const report = await verifyLintDelta({
      baselinePath: resolveWithinRepository(repositoryRoot, baseline),
      repositoryRoot
    })
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_LINT_DELTA_ERROR'
    const report = error?.report ?? {
      schemaVersion: 1,
      status: 'fail',
      code,
      message: error?.message ?? 'Unexpected lint delta failure'
    }
    process.stderr.write(`${JSON.stringify(report)}\n`)
    process.exitCode = code === 'INVALID_ARGUMENTS' ? 2 : 1
  }
}
