import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-lint-delta.mjs')
const gateZeroBaselinePath = path.join(
  repositoryRoot,
  'specs/010-paperclip-agent-workspace/evidence/gate0-baseline.json'
)

function runGit(root, args) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    shell: false
  })
  assert.equal(
    result.status,
    0,
    `git ${args.join(' ')} failed: ${result.stderr || result.stdout}`
  )
  return result.stdout.trim()
}

function writeFixture(root, relativePath, contents) {
  const target = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents, 'utf8')
  return target
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function createChangedFilesFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-lint-delta-'))
  writeFixture(root, '.gitignore', 'ignored.js\n')
  for (const file of [
    'committed.js',
    'deleted.js',
    'renamed-old.js',
    'staged.js',
    'unchanged.js',
    'worktree.js'
  ]) {
    writeFixture(root, file, `export const value = '${file}:base'\n`)
  }
  runGit(root, ['init', '--quiet'])
  runGit(root, ['config', 'user.name', 'Paperclip Fixture'])
  runGit(root, ['config', 'user.email', 'paperclip-fixture@example.invalid'])
  runGit(root, ['add', '--', '.gitignore', '*.js'])
  runGit(root, ['commit', '--quiet', '-m', 'fixture baseline'])
  const baseCommit = runGit(root, ['rev-parse', 'HEAD'])

  writeFixture(root, 'committed.js', "export const value = 'committed:head'\n")
  runGit(root, ['add', '--', 'committed.js'])
  runGit(root, ['commit', '--quiet', '-m', 'fixture head'])

  writeFixture(root, 'staged.js', "export const value = 'staged:index'\n")
  runGit(root, ['add', '--', 'staged.js'])
  runGit(root, ['mv', '--', 'renamed-old.js', 'renamed-new.js'])
  writeFixture(root, 'worktree.js', "export const value = 'worktree:unstaged'\n")
  fs.unlinkSync(path.join(root, 'deleted.js'))
  writeFixture(root, 'untracked.js', "export const value = 'untracked:new'\n")
  writeFixture(root, 'ignored.js', "export const value = 'ignored'\n")

  return { baseCommit, root }
}

function expectCode(code) {
  return (error) => error?.code === code
}

test('enforces the Gate 0 lint delta across committed, staged, worktree, and untracked files', async () => {
  assert.equal(
    fs.existsSync(verifierPath),
    true,
    'missing scripts/paperclip/verify-lint-delta.mjs'
  )
  const verifier = await import(pathToFileURL(verifierPath).href)

  assert.deepEqual(
    verifier.parseArguments([
      '--baseline=specs/010-paperclip-agent-workspace/evidence/gate0-baseline.json'
    ]),
    {
      baseline: 'specs/010-paperclip-agent-workspace/evidence/gate0-baseline.json'
    }
  )
  for (const argv of [
    [],
    ['--baseline='],
    ['--baseline=/tmp/baseline.json'],
    ['--baseline=../baseline.json'],
    ['--baseline=a.json', '--baseline=b.json'],
    ['--base=deadbeef']
  ]) {
    assert.throws(() => verifier.parseArguments(argv), expectCode('INVALID_ARGUMENTS'))
  }

  const gateZeroBaseline = verifier.loadBaseline({
    baselinePath: gateZeroBaselinePath,
    repositoryRoot
  })
  assert.deepEqual(
    {
      baseCommit: gateZeroBaseline.repository.baseCommit,
      eslintConfigSha256: gateZeroBaseline.eslint.configSha256,
      eslintVersion: gateZeroBaseline.eslint.version,
      errors: gateZeroBaseline.commands.lint.errors,
      warnings: gateZeroBaseline.commands.lint.warnings
    },
    {
      baseCommit: '7dca1bcb8301743963c20d63e7d0e55f97bf626f',
      eslintConfigSha256: sha256File(path.join(repositoryRoot, 'eslint.config.mjs')),
      eslintVersion: '9.25.1',
      errors: 189,
      warnings: 7053
    }
  )
  assert.throws(
    () =>
      verifier.loadBaseline({
        baselinePath: path.join(repositoryRoot, 'missing-gate0-baseline.json'),
        repositoryRoot
      }),
    expectCode('UNKNOWN_BASELINE')
  )

  const fixture = createChangedFilesFixture()
  try {
    const candidates = verifier.collectChangedFiles({
      baseCommit: fixture.baseCommit,
      repositoryRoot: fixture.root
    })
    assert.deepEqual(candidates, [
      { file: 'committed.js', sources: ['base...HEAD'] },
      { file: 'renamed-new.js', sources: ['index'] },
      { file: 'staged.js', sources: ['index'] },
      { file: 'untracked.js', sources: ['untracked'] },
      { file: 'worktree.js', sources: ['worktree'] }
    ])
    assert.equal(candidates.some(({ file }) => file === 'deleted.js'), false)
    assert.equal(candidates.some(({ file }) => file === 'ignored.js'), false)
    assert.throws(
      () =>
        verifier.collectChangedFiles({
          baseCommit: '0000000000000000000000000000000000000000',
          repositoryRoot: fixture.root
        }),
      expectCode('UNKNOWN_BASELINE_COMMIT')
    )
  } finally {
    fs.rmSync(fixture.root, { force: true, recursive: true })
  }

  const fakeRepository = fs.mkdtempSync(
    path.join(os.tmpdir(), 'githave-paperclip-no-eslint-')
  )
  try {
    writeFixture(fakeRepository, 'package.json', '{"private":true}\n')
    writeFixture(fakeRepository, 'eslint.config.mjs', 'export default []\n')
    assert.throws(
      () =>
        verifier.resolveRepositoryEslint({
          baseline: gateZeroBaseline,
          repositoryRoot: fakeRepository
        }),
      expectCode('REPOSITORY_ESLINT_UNAVAILABLE')
    )
  } finally {
    fs.rmSync(fakeRepository, { force: true, recursive: true })
  }

  const applicableFixture = fs.mkdtempSync(
    path.join(os.tmpdir(), 'githave-paperclip-eslint-applicability-')
  )
  try {
    for (const file of [
      '.cache/other/generated.mjs',
      '.cache/paperclip/generated.mjs',
      '.paperclip/worktrees/task-1/feature.mjs',
      'bin/FAISSService/.env/site-packages/debugger.js',
      'feature.mjs',
      'generated.js',
      'notes.md',
      'panel.vue',
      'schema.json',
      'specs/012-paperclip-product-parity/evidence/epoch-20-core-authority/paperclip-core.iife.js',
      'vendor/other/tool.mjs',
      'vendor/paperclip/upstream/tool.mjs'
    ]) {
      writeFixture(applicableFixture, file, `${file}\n`)
    }
    const fakeEslint = {
      async calculateConfigForFile(file) {
        return /\.(?:mjs|vue|js)$/.test(file) ? {} : null
      },
      async isPathIgnored(file) {
        return file === 'generated.js'
      }
    }
    const applicability = await verifier.classifyApplicableFiles({
      candidates: [
        { file: '.cache/other/generated.mjs', sources: ['untracked'] },
        { file: '.cache/paperclip/generated.mjs', sources: ['untracked'] },
        { file: '.paperclip/worktrees/task-1/feature.mjs', sources: ['untracked'] },
        {
          file: 'bin/FAISSService/.env/site-packages/debugger.js',
          sources: ['untracked']
        },
        { file: 'feature.mjs', sources: ['base...HEAD'] },
        { file: 'generated.js', sources: ['untracked'] },
        { file: 'notes.md', sources: ['worktree'] },
        { file: 'panel.vue', sources: ['index'] },
        { file: 'schema.json', sources: ['index'] },
        {
          file: 'specs/012-paperclip-product-parity/evidence/epoch-20-core-authority/paperclip-core.iife.js',
          sources: ['untracked']
        },
        { file: 'vendor/other/tool.mjs', sources: ['untracked'] },
        { file: 'vendor/paperclip/upstream/tool.mjs', sources: ['untracked'] }
      ],
      eslint: fakeEslint,
      repositoryRoot: applicableFixture
    })
    assert.deepEqual(applicability, {
      applicable: [
        '.cache/other/generated.mjs',
        'feature.mjs',
        'panel.vue',
        'vendor/other/tool.mjs'
      ],
      skipped: [
        { file: '.cache/paperclip/generated.mjs', reason: 'paperclip-build-cache' },
        {
          file: '.paperclip/worktrees/task-1/feature.mjs',
          reason: 'paperclip-managed-worktree'
        },
        {
          file: 'bin/FAISSService/.env/site-packages/debugger.js',
          reason: 'generated-python-environment'
        },
        { file: 'generated.js', reason: 'eslint-ignored' },
        { file: 'notes.md', reason: 'no-eslint-config' },
        { file: 'schema.json', reason: 'no-eslint-config' },
        {
          file: 'specs/012-paperclip-product-parity/evidence/epoch-20-core-authority/paperclip-core.iife.js',
          reason: 'paperclip-frozen-core-evidence'
        },
        {
          file: 'vendor/paperclip/upstream/tool.mjs',
          reason: 'paperclip-locked-pristine'
        }
      ]
    })
    assert.deepEqual(verifier.buildFullLintPatterns(), ['.'])
    assert.deepEqual(verifier.buildLintIgnorePatterns(), [
      '.cache/paperclip/**',
      '.paperclip/worktrees/**',
      'bin/FAISSService/.env/**',
      'specs/012-paperclip-product-parity/evidence/epoch-**',
      'vendor/paperclip/upstream/**'
    ])
  } finally {
    fs.rmSync(applicableFixture, { force: true, recursive: true })
  }

  const candidates = [
    { file: 'feature.mjs', sources: ['base...HEAD'] },
    { file: 'panel.vue', sources: ['index'] }
  ]
  const passing = verifier.evaluateLintDelta({
    applicable: ['feature.mjs', 'panel.vue'],
    baseline: gateZeroBaseline,
    candidates,
    changedResults: [
      { errorCount: 0, file: 'feature.mjs', warningCount: 3 },
      { errorCount: 0, file: 'panel.vue', warningCount: 0 }
    ],
    fullResults: { errorCount: 189, warningCount: 8000 }
  })
  assert.deepEqual(passing.gates, {
    changedFilesZeroErrors: 'pass',
    fullRepositoryErrorBaseline: 'pass'
  })
  assert.equal(passing.status, 'pass')

  assert.throws(
    () =>
      verifier.evaluateLintDelta({
        applicable: ['feature.mjs', 'panel.vue'],
        baseline: gateZeroBaseline,
        candidates,
        changedResults: [{ errorCount: 0, file: 'feature.mjs', warningCount: 0 }],
        fullResults: { errorCount: 189, warningCount: 7053 }
      }),
    expectCode('INCOMPLETE_CHANGED_LINT')
  )
  assert.throws(
    () =>
      verifier.evaluateLintDelta({
        applicable: ['feature.mjs', 'panel.vue'],
        baseline: gateZeroBaseline,
        candidates,
        changedResults: [
          { errorCount: 1, file: 'feature.mjs', warningCount: 0 },
          { errorCount: 0, file: 'panel.vue', warningCount: 0 }
        ],
        fullResults: { errorCount: 188, warningCount: 7053 }
      }),
    expectCode('CHANGED_FILE_ERRORS')
  )
  assert.throws(
    () =>
      verifier.evaluateLintDelta({
        applicable: ['feature.mjs', 'panel.vue'],
        baseline: gateZeroBaseline,
        candidates,
        changedResults: [
          { errorCount: 1, file: 'feature.mjs', warningCount: 100 },
          { errorCount: 0, file: 'panel.vue', warningCount: 0 }
        ],
        fullResults: { errorCount: 189, warningCount: 6953 }
      }),
    expectCode('CHANGED_FILE_ERRORS')
  )
  assert.throws(
    () =>
      verifier.evaluateLintDelta({
        applicable: ['feature.mjs', 'panel.vue'],
        baseline: gateZeroBaseline,
        candidates,
        changedResults: [
          { errorCount: 0, file: 'feature.mjs', warningCount: 0 },
          { errorCount: 0, file: 'panel.vue', warningCount: 0 }
        ],
        fullResults: { errorCount: 190, warningCount: 0 }
      }),
    expectCode('FULL_REPOSITORY_ERROR_REGRESSION')
  )
})
