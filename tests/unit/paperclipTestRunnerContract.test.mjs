import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const runnerPath = path.join(repositoryRoot, 'scripts/paperclip/run-tests.mjs')

function writeFixture(root, relativePath, contents) {
  const target = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents, 'utf8')
  return target
}

test('runs only the closed Paperclip suites and rejects empty or skipped release runs', async () => {
  assert.equal(fs.existsSync(runnerPath), true, 'missing scripts/paperclip/run-tests.mjs')
  const runner = await import(pathToFileURL(runnerPath).href)

  assert.deepEqual(runner.SUPPORTED_SUITES, ['unit', 'integration', 'e2e'])
  assert.deepEqual(runner.parseArguments(['unit']), {
    mode: 'development',
    suite: 'unit'
  })
  assert.deepEqual(runner.parseArguments(['integration', '--release']), {
    mode: 'release',
    suite: 'integration'
  })
  assert.deepEqual(runner.parseArguments(['e2e', '--mode=release']), {
    mode: 'release',
    suite: 'e2e'
  })
  for (const argv of [
    [],
    ['unknown'],
    ['unit', '--mode=unknown'],
    ['unit', '--release', '--mode=release'],
    ['unit', '--extra']
  ]) {
    assert.throws(
      () => runner.parseArguments(argv),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }

  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-runner-'))
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-empty-'))
  try {
    const unitFile = writeFixture(
      fixtureRoot,
      'tests/paperclip/unit/alpha.test.mjs',
      "import test from 'node:test'; test('unit fixture', () => {})\n"
    )
    const integrationFile = writeFixture(
      fixtureRoot,
      'tests/paperclip/integration/beta.test.mjs',
      "import test from 'node:test'; test('integration fixture', () => {})\n"
    )
    const e2eFile = writeFixture(
      fixtureRoot,
      'tests/paperclip/e2e/gamma.test.mjs',
      "import test from 'node:test'; test('e2e fixture', () => {})\n"
    )
    writeFixture(
      fixtureRoot,
      'tests/paperclip/unit/ignored.js',
      "throw new Error('wrong extension was executed')\n"
    )
    writeFixture(
      fixtureRoot,
      'tests/paperclip/unit/nested/ignored.test.mjs',
      "throw new Error('nested discovery was executed')\n"
    )

    assert.deepEqual(runner.enumerateSuiteFiles(fixtureRoot, 'unit'), [unitFile])
    assert.deepEqual(runner.enumerateSuiteFiles(fixtureRoot, 'integration'), [integrationFile])
    assert.deepEqual(runner.enumerateSuiteFiles(fixtureRoot, 'e2e'), [e2eFile])
    assert.throws(
      () => runner.enumerateSuiteFiles(fixtureRoot, 'unknown'),
      (error) => error?.code === 'UNKNOWN_SUITE'
    )

    assert.deepEqual(runner.buildTestChildInvocation([unitFile, integrationFile]), {
      command: process.execPath,
      args: ['--test', '--test-reporter=tap', unitFile, integrationFile],
      options: {
        encoding: 'utf8',
        shell: false
      }
    })
    assert.deepEqual(runner.buildTestChildInvocation([integrationFile], 'integration'), {
      command: process.execPath,
      args: ['--test', '--test-reporter=tap', '--test-concurrency=1', integrationFile],
      options: {
        encoding: 'utf8',
        shell: false
      }
    })

    const passing = runner.runSuite({
      mode: 'development',
      repositoryRoot: fixtureRoot,
      suite: 'integration'
    })
    assert.deepEqual(
      {
        collected: passing.collected,
        exitCode: passing.exitCode,
        mode: passing.mode,
        skipped: passing.skipped,
        status: passing.status,
        suite: passing.suite
      },
      {
        collected: 1,
        exitCode: 0,
        mode: 'development',
        skipped: 0,
        status: 'pass',
        suite: 'integration'
      }
    )

    assert.throws(
      () => runner.runSuite({ mode: 'development', repositoryRoot: emptyRoot, suite: 'unit' }),
      (error) => error?.code === 'NO_TEST_FILES'
    )

    writeFixture(
      fixtureRoot,
      'tests/paperclip/e2e/skipped.test.mjs',
      "import test from 'node:test'; test.skip('required release fixture', () => {})\n"
    )
    const developmentWithSkip = runner.runSuite({
      mode: 'development',
      repositoryRoot: fixtureRoot,
      suite: 'e2e'
    })
    assert.equal(developmentWithSkip.exitCode, 0)
    assert.equal(developmentWithSkip.skipped, 1)
    assert.throws(
      () => runner.runSuite({ mode: 'release', repositoryRoot: fixtureRoot, suite: 'e2e' }),
      (error) =>
        error?.code === 'REQUIRED_TEST_SKIPPED' &&
        error?.report?.collected === 2 &&
        error?.report?.skipped === 1
    )

    const unknownCli = spawnSync(process.execPath, [runnerPath, 'unknown'], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      shell: false
    })
    assert.equal(unknownCli.status, 1)
    assert.match(unknownCli.stderr, /INVALID_ARGUMENTS/)
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true })
    fs.rmSync(emptyRoot, { recursive: true, force: true })
  }
})
