import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const physicalWorkingDirectory = path.resolve(process.cwd())
const repositoryRoot =
  process.platform === 'darwin' && physicalWorkingDirectory.startsWith('/private/var/')
    ? physicalWorkingDirectory.slice('/private'.length)
    : physicalWorkingDirectory
const SHA_PATTERN = /^[a-f0-9]{7,40}$/i

function compareText(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function failure(code) {
  return { code }
}

function emit(report, exitCode) {
  process.stdout.write(`${JSON.stringify(report)}\n`)
  process.exitCode = exitCode
}

function invalidReport(code) {
  return {
    schemaVersion: 1,
    status: 'fail',
    base: null,
    head: null,
    changed: null,
    full: null,
    failures: [failure(code)]
  }
}

function parseArguments(argumentsList) {
  const values = new Map()
  for (const argument of argumentsList) {
    const separatorIndex = argument.indexOf('=')
    if (separatorIndex < 0) return { error: 'INVALID_ARGUMENTS' }
    const name = argument.slice(0, separatorIndex)
    const value = argument.slice(separatorIndex + 1)
    if (
      (name !== '--base' && name !== '--full-error-baseline') ||
      values.has(name)
    ) {
      return { error: 'INVALID_ARGUMENTS' }
    }
    values.set(name, value)
  }

  const base = values.get('--base')
  const baselineText = values.get('--full-error-baseline')
  if (typeof base !== 'string' || !SHA_PATTERN.test(base)) {
    return { error: 'INVALID_BASE_ARGUMENT' }
  }
  if (typeof baselineText !== 'string' || !/^(?:0|[1-9][0-9]*)$/.test(baselineText)) {
    return { error: 'INVALID_FULL_ERROR_BASELINE' }
  }
  const fullErrorBaseline = Number(baselineText)
  if (!Number.isSafeInteger(fullErrorBaseline)) {
    return { error: 'INVALID_FULL_ERROR_BASELINE' }
  }
  if (values.size !== 2) return { error: 'INVALID_ARGUMENTS' }
  return { base, fullErrorBaseline }
}

function runGit(argumentsList, acceptedStatuses = [0]) {
  const result = spawnSync('git', argumentsList, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  })
  if (result.error || !acceptedStatuses.includes(result.status)) {
    const error = new Error('Git command failed')
    error.status = result.status
    throw error
  }
  return result
}

function parseNullSeparated(output) {
  if (output.length === 0) return []
  const entries = output.split('\0')
  if (entries.at(-1) === '') entries.pop()
  return entries
}

function assertRepositoryRelative(file) {
  if (
    typeof file !== 'string' ||
    file.length === 0 ||
    file.includes('\0') ||
    path.posix.isAbsolute(file) ||
    file.split('/').includes('..')
  ) {
    throw new Error('Git returned an invalid path')
  }
  return file
}

function collectCandidates(base, head) {
  const commands = [
    {
      source: 'base...HEAD',
      argumentsList: ['diff', '--name-only', '-z', `${base}...${head}`]
    },
    {
      source: 'index',
      argumentsList: ['diff', '--cached', '--name-only', '-z']
    },
    {
      source: 'worktree',
      argumentsList: ['diff', '--name-only', '-z']
    },
    {
      source: 'untracked',
      argumentsList: ['ls-files', '--others', '--exclude-standard', '-z']
    }
  ]
  const candidates = new Map()
  for (const command of commands) {
    const result = runGit(command.argumentsList)
    for (const rawFile of parseNullSeparated(result.stdout)) {
      const file = assertRepositoryRelative(rawFile)
      if (!candidates.has(file)) candidates.set(file, new Set())
      candidates.get(file).add(command.source)
    }
  }
  return [...candidates]
    .sort(([left], [right]) => compareText(left, right))
    .map(([file, sources]) => ({ file, sources: [...sources] }))
}

function loadRepositoryEslint() {
  const repositoryRequire = createRequire(path.join(repositoryRoot, 'package.json'))
  const eslintEntry = repositoryRequire.resolve('eslint')
  const localModulesRoot = `${fs.realpathSync(path.join(repositoryRoot, 'node_modules'))}${path.sep}`
  const realEslintEntry = fs.realpathSync(eslintEntry)
  if (!realEslintEntry.startsWith(localModulesRoot)) {
    throw new Error('ESLint is outside repository node_modules')
  }
  const eslintModule = repositoryRequire('eslint')
  if (typeof eslintModule?.ESLint !== 'function') {
    throw new Error('Repository ESLint API is unavailable')
  }
  return eslintModule.ESLint
}

function toRepositoryPath(filePath) {
  const relative = path.relative(repositoryRoot, filePath)
  return relative.split(path.sep).join('/')
}

function normalizeMessage(message) {
  return {
    ruleId: typeof message.ruleId === 'string' ? message.ruleId : null,
    severity: Number.isInteger(message.severity) ? message.severity : 0,
    message: typeof message.message === 'string' ? message.message : '',
    line: Number.isInteger(message.line) ? message.line : null,
    column: Number.isInteger(message.column) ? message.column : null,
    endLine: Number.isInteger(message.endLine) ? message.endLine : null,
    endColumn: Number.isInteger(message.endColumn) ? message.endColumn : null
  }
}

function normalizeLintResults(results, errorsOnly = false) {
  return results
    .map((result) => ({
      file: toRepositoryPath(result.filePath),
      errorCount: Number.isInteger(result.errorCount) ? result.errorCount : 0,
      warningCount: Number.isInteger(result.warningCount) ? result.warningCount : 0,
      messages: Array.isArray(result.messages)
        ? result.messages
            .filter((message) => !errorsOnly || message.severity === 2)
            .map(normalizeMessage)
        : []
    }))
    .filter((result) => !errorsOnly || result.errorCount > 0)
    .sort((left, right) => compareText(left.file, right.file))
}

function sumField(results, field) {
  return results.reduce((total, result) => total + result[field], 0)
}

async function findApplicableFiles(eslint, candidates) {
  const applicable = []
  const skipped = []
  for (const { file } of candidates) {
    const absolutePath = path.join(repositoryRoot, file)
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

async function lintChangedFiles(eslint, applicable) {
  const results = []
  const mainCompositionRoot = 'src/main/index.js'
  if (applicable.includes(mainCompositionRoot)) {
    results.push(...await eslint.lintFiles([mainCompositionRoot]))
  }
  const remainingTargets = applicable
    .filter((file) => file !== mainCompositionRoot)
    .map((file) => path.join(repositoryRoot, file))
  if (remainingTargets.length > 0) {
    results.push(...await eslint.lintFiles(remainingTargets))
  }
  return results
}

async function main() {
  const parsedArguments = parseArguments(process.argv.slice(2))
  if (parsedArguments.error) {
    emit(invalidReport(parsedArguments.error), 2)
    return
  }

  const { base: baseArgument, fullErrorBaseline } = parsedArguments
  let base
  let head
  try {
    base = runGit(['rev-parse', '--verify', `${baseArgument}^{commit}`]).stdout.trim()
  } catch {
    emit(invalidReport('INVALID_BASE_ARGUMENT'), 2)
    return
  }
  try {
    head = runGit(['rev-parse', '--verify', 'HEAD^{commit}']).stdout.trim()
  } catch {
    emit(invalidReport('INVALID_HEAD'), 2)
    return
  }
  if (base === head) {
    const report = invalidReport('BASE_EQUALS_HEAD')
    report.base = base
    report.head = head
    emit(report, 2)
    return
  }

  let ancestorResult
  try {
    ancestorResult = runGit(['merge-base', '--is-ancestor', base, head], [0, 1])
  } catch {
    emit(invalidReport('GIT_VALIDATION_FAILED'), 2)
    return
  }
  if (ancestorResult.status === 1) {
    const report = invalidReport('BASE_NOT_ANCESTOR')
    report.base = base
    report.head = head
    emit(report, 2)
    return
  }

  try {
    const candidates = collectCandidates(base, head)
    const ESLint = loadRepositoryEslint()
    const eslint = new ESLint({ cache: false, cwd: repositoryRoot })
    const { applicable, skipped } = await findApplicableFiles(eslint, candidates)
    const changedRawResults = await lintChangedFiles(eslint, applicable)
    const fullRawResults = await eslint.lintFiles(['.'])
    const changedResults = normalizeLintResults(changedRawResults)
    const fullResults = normalizeLintResults(fullRawResults, true)
    const changedErrorCount = sumField(changedResults, 'errorCount')
    const changedWarningCount = sumField(changedResults, 'warningCount')
    const fullErrorCount = sumField(fullRawResults, 'errorCount')
    const fullWarningCount = sumField(fullRawResults, 'warningCount')
    const failures = []
    if (changedErrorCount > 0) failures.push(failure('CHANGED_FILE_ERRORS'))
    if (fullErrorCount > fullErrorBaseline) {
      failures.push(failure('FULL_ERROR_BASELINE_EXCEEDED'))
    }
    const report = {
      schemaVersion: 1,
      status: failures.length === 0 ? 'pass' : 'fail',
      base,
      head,
      changed: {
        candidates,
        applicable,
        skipped,
        errorCount: changedErrorCount,
        warningCount: changedWarningCount,
        results: changedResults
      },
      full: {
        errorBaseline: fullErrorBaseline,
        errorCount: fullErrorCount,
        warningCount: fullWarningCount,
        results: fullResults
      },
      failures
    }
    emit(report, failures.length === 0 ? 0 : 1)
  } catch {
    const report = invalidReport('VALIDATOR_EXECUTION_FAILED')
    report.base = base
    report.head = head
    emit(report, 2)
  }
}

await main()
