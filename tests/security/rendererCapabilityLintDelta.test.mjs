import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const validatorSourcePath = path.join(
  repositoryRoot,
  'scripts/verify-renderer-capability-lint-delta.mjs'
)

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    env: { ...process.env, ...options.env }
  })
}

function git(repository, ...args) {
  const result = run('git', args, { cwd: repository })
  assert.equal(
    result.status,
    0,
    `git ${args.join(' ')} failed\nstdout: ${result.stdout}\nstderr: ${result.stderr}`
  )
  return result.stdout.trim()
}

function writeFile(repository, relativePath, contents) {
  const targetPath = path.join(repository, relativePath)
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  fs.writeFileSync(targetPath, contents, 'utf8')
}

function installFakeEslint(repository) {
  writeFile(
    repository,
    'node_modules/eslint/package.json',
    JSON.stringify({ name: 'eslint', version: '9.0.0-test', main: 'index.cjs' })
  )
  writeFile(
    repository,
    'node_modules/eslint/index.cjs',
    `const fs = require('node:fs')
const path = require('node:path')

function appendLog(value) {
  const logPath = process.env.FAKE_ESLINT_LOG
  if (logPath) fs.appendFileSync(logPath, JSON.stringify(value) + '\\n')
}

function errorResult(filePath, errorCount) {
  return {
    filePath,
    errorCount,
    warningCount: 0,
    messages: errorCount > 0
      ? [{
          ruleId: 'fake/no-new-errors',
          severity: 2,
          message: 'fake changed-file error',
          line: 1,
          column: 1,
          endLine: 1,
          endColumn: 2
        }]
      : []
  }
}

class ESLint {
  constructor(options = {}) {
    this.cwd = options.cwd || process.cwd()
    appendLog({ call: 'constructor', cwd: this.cwd })
  }

  async isPathIgnored(filePath) {
    appendLog({ call: 'isPathIgnored', filePath })
    return !/\\.(?:c?js|mjs)$/.test(filePath)
  }

  async calculateConfigForFile(filePath) {
    appendLog({ call: 'calculateConfigForFile', filePath })
    return /no-config/.test(filePath) ? null : { rules: {} }
  }

  async lintFiles(targets) {
    appendLog({ call: 'lintFiles', targets })
    const scenario = process.env.FAKE_ESLINT_SCENARIO || 'pass'
    if (targets.length === 1 && targets[0] === '.') {
      const fullErrorCount = scenario === 'full-over' ? 190 : 189
      return [errorResult(path.join(this.cwd, 'src/legacy.js'), fullErrorCount)]
    }
    return targets.map((target) => {
      const normalized = target.split(path.sep).join('/')
      const changedError =
        scenario === 'changed-error-offset' && normalized.endsWith('/src/untracked.js')
      return errorResult(path.resolve(this.cwd, target), changedError ? 1 : 0)
    })
  }
}

module.exports = { ESLint }
`
  )
}

function parseReport(result) {
  const output = result.stdout.trim()
  assert.notEqual(output, '', `validator emitted no JSON; stderr: ${result.stderr}`)
  assert.doesNotThrow(() => JSON.parse(output), `validator stdout is not one JSON document: ${output}`)
  return JSON.parse(output)
}

function runValidator(repository, base, scenario = 'pass', baseline = '189') {
  const logPath = path.join(repository, `eslint-${scenario}-${Date.now()}.jsonl`)
  const result = run(
    process.execPath,
    [
      'scripts/verify-renderer-capability-lint-delta.mjs',
      `--base=${base}`,
      `--full-error-baseline=${baseline}`
    ],
    {
      cwd: repository,
      env: {
        FAKE_ESLINT_LOG: logPath,
        FAKE_ESLINT_SCENARIO: scenario
      }
    }
  )
  return {
    logPath,
    report: parseReport(result),
    result
  }
}

test('validates the complete base diff with independent changed-file and full-repo lint gates', () => {
  assert.equal(
    fs.existsSync(validatorSourcePath),
    true,
    'missing scripts/verify-renderer-capability-lint-delta.mjs'
  )

  const validatorSource = fs.readFileSync(validatorSourcePath, 'utf8')
  assert.doesNotMatch(
    validatorSource,
    /\bnpx\b|npm\s+(?:i|install)\b|pnpm\s+(?:add|install)\b|yarn\s+add\b|curl\b|wget\b|https?:|\bfetch\s*\(/
  )

  const temporaryRepository = fs.mkdtempSync(
    path.join(os.tmpdir(), 'githave-renderer-lint-delta-')
  )
  try {
    fs.mkdirSync(path.join(temporaryRepository, 'scripts'), { recursive: true })
    fs.copyFileSync(
      validatorSourcePath,
      path.join(temporaryRepository, 'scripts/verify-renderer-capability-lint-delta.mjs')
    )
    installFakeEslint(temporaryRepository)
    writeFile(temporaryRepository, '.gitignore', 'node_modules/\neslint-*.jsonl\n')
    writeFile(temporaryRepository, 'package.json', '{"private":true}\n')
    writeFile(temporaryRepository, 'src/main/index.js', 'export const state = "base"\n')
    writeFile(temporaryRepository, 'src/worktree.js', 'export const value = "base"\n')
    writeFile(temporaryRepository, 'src/deleted.js', 'export const removed = true\n')
    writeFile(temporaryRepository, 'src/legacy.js', 'export const legacy = true\n')

    git(temporaryRepository, 'init', '-q')
    git(temporaryRepository, 'config', 'user.email', 'validator@example.invalid')
    git(temporaryRepository, 'config', 'user.name', 'Validator Test')
    git(temporaryRepository, 'add', '--', '.gitignore', 'package.json', 'scripts', 'src')
    git(temporaryRepository, 'commit', '-q', '-m', 'base')
    const base = git(temporaryRepository, 'rev-parse', 'HEAD')

    writeFile(temporaryRepository, 'src/main/index.js', 'export const state = "committed"\n')
    writeFile(temporaryRepository, 'src/committed.js', 'export const committed = true\n')
    git(temporaryRepository, 'add', '--', 'src/main/index.js', 'src/committed.js')
    git(temporaryRepository, 'commit', '-q', '-m', 'committed changes')
    const head = git(temporaryRepository, 'rev-parse', 'HEAD')

    writeFile(temporaryRepository, 'src/staged.js', 'export const staged = true\n')
    git(temporaryRepository, 'add', '--', 'src/staged.js')
    writeFile(temporaryRepository, 'src/worktree.js', 'export const value = "worktree"\n')
    fs.rmSync(path.join(temporaryRepository, 'src/deleted.js'))
    writeFile(temporaryRepository, 'src/untracked.js', 'export const untracked = true\n')
    writeFile(temporaryRepository, 'src/with space.js', 'export const spaced = true\n')
    writeFile(temporaryRepository, 'notes.md', '# ignored by ESLint\n')

    const passing = runValidator(temporaryRepository, base)
    assert.equal(passing.result.status, 0, passing.result.stderr)
    assert.equal(passing.report.schemaVersion, 1)
    assert.equal(passing.report.status, 'pass')
    assert.equal(passing.report.base, base)
    assert.equal(passing.report.head, head)
    assert.deepEqual(
      passing.report.changed.candidates.map(({ file }) => file),
      [
        'notes.md',
        'src/committed.js',
        'src/deleted.js',
        'src/main/index.js',
        'src/staged.js',
        'src/untracked.js',
        'src/with space.js',
        'src/worktree.js'
      ]
    )
    assert.deepEqual(passing.report.changed.applicable, [
      'src/committed.js',
      'src/main/index.js',
      'src/staged.js',
      'src/untracked.js',
      'src/with space.js',
      'src/worktree.js'
    ])
    assert.deepEqual(passing.report.changed.skipped, [
      { file: 'notes.md', reason: 'eslint-ignored' },
      { file: 'src/deleted.js', reason: 'missing' }
    ])
    assert.equal(passing.report.changed.errorCount, 0)
    assert.equal(passing.report.full.errorBaseline, 189)
    assert.equal(passing.report.full.errorCount, 189)
    assert.deepEqual(passing.report.failures, [])

    const eslintCalls = fs
      .readFileSync(passing.logPath, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    assert.equal(
      eslintCalls.some(({ call, cwd }) => call === 'constructor' && cwd === temporaryRepository),
      true
    )
    assert.equal(
      eslintCalls.some(
        ({ call, targets }) =>
          call === 'lintFiles' && Array.isArray(targets) && targets.includes('src/main/index.js')
      ),
      true
    )
    assert.equal(
      eslintCalls.some(
        ({ call, targets }) => call === 'lintFiles' && JSON.stringify(targets) === '["."]'
      ),
      true
    )

    const offsetAttempt = runValidator(temporaryRepository, base, 'changed-error-offset')
    assert.equal(offsetAttempt.result.status, 1)
    assert.equal(offsetAttempt.report.full.errorCount, 189)
    assert.equal(offsetAttempt.report.changed.errorCount, 1)
    assert.deepEqual(
      offsetAttempt.report.failures.map(({ code }) => code),
      ['CHANGED_FILE_ERRORS']
    )
    assert.equal(
      offsetAttempt.report.changed.results.find(({ file }) => file === 'src/untracked.js').errorCount,
      1
    )

    const fullOver = runValidator(temporaryRepository, base, 'full-over')
    assert.equal(fullOver.result.status, 1)
    assert.equal(fullOver.report.changed.errorCount, 0)
    assert.equal(fullOver.report.full.errorCount, 190)
    assert.deepEqual(
      fullOver.report.failures.map(({ code }) => code),
      ['FULL_ERROR_BASELINE_EXCEEDED']
    )

    const currentBase = runValidator(temporaryRepository, head)
    assert.notEqual(currentBase.result.status, 0)
    assert.deepEqual(
      currentBase.report.failures.map(({ code }) => code),
      ['BASE_EQUALS_HEAD']
    )

    const tree = git(temporaryRepository, 'write-tree')
    const unrelatedCommit = git(temporaryRepository, 'commit-tree', tree, '-m', 'unrelated')
    const nonAncestor = runValidator(temporaryRepository, unrelatedCommit)
    assert.notEqual(nonAncestor.result.status, 0)
    assert.deepEqual(
      nonAncestor.report.failures.map(({ code }) => code),
      ['BASE_NOT_ANCESTOR']
    )

    const emptyBase = runValidator(temporaryRepository, '')
    assert.notEqual(emptyBase.result.status, 0)
    assert.deepEqual(
      emptyBase.report.failures.map(({ code }) => code),
      ['INVALID_BASE_ARGUMENT']
    )

    const invalidBaseline = runValidator(temporaryRepository, base, 'pass', '-1')
    assert.notEqual(invalidBaseline.result.status, 0)
    assert.deepEqual(
      invalidBaseline.report.failures.map(({ code }) => code),
      ['INVALID_FULL_ERROR_BASELINE']
    )
  } finally {
    fs.rmSync(temporaryRepository, { recursive: true, force: true })
  }
})
