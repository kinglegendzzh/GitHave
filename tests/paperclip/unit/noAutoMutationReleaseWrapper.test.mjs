import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const verifierPath = path.join(
  repositoryRoot,
  'scripts/paperclip/verify-no-auto-mutation.mjs'
)
const integrationTestPath = 'tests/paperclip/integration/noAutoMutation.test.mjs'

async function loadVerifier() {
  assert.equal(
    fs.existsSync(verifierPath),
    true,
    'P6-17 must provide scripts/paperclip/verify-no-auto-mutation.mjs'
  )
  return import(`${pathToFileURL(verifierPath).href}?contract=${Date.now()}`)
}

function tapResult({
  evidenceStatus = 'Verified',
  skipped = 0,
  status = 0,
  tests = 1
} = {}) {
  return {
    error: undefined,
    signal: null,
    status,
    stderr: '',
    stdout: [
      'TAP version 13',
      `# GITHAVE_PAPERCLIP_EVIDENCE ${JSON.stringify({ status: evidenceStatus })}`,
      `# tests ${tests}`,
      `# pass ${status === 0 ? tests - skipped : 0}`,
      `# fail ${status === 0 ? 0 : 1}`,
      `# skipped ${skipped}`,
      ''
    ].join('\n')
  }
}

test('uses one fixed Node argv to run the P6-16 integration proof in release mode', async () => {
  const verifier = await loadVerifier()
  const calls = []
  const report = verifier.runNoAutoMutationVerification({
    repositoryRoot,
    spawnSyncImpl(command, args, options) {
      calls.push({ args, command, options })
      return tapResult()
    }
  })

  assert.deepEqual(calls, [{
    args: ['--test', '--test-reporter=tap', integrationTestPath],
    command: process.execPath,
    options: {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: verifier.createChildEnvironment(process.env),
      maxBuffer: 64 * 1024 * 1024,
      shell: false
    }
  }])
  assert.deepEqual(report, {
    collected: 1,
    evidenceStatus: 'Verified',
    exitCode: 0,
    mode: 'release',
    skipped: 0,
    status: 'pass',
    test: integrationTestPath
  })
})

test('hard-fails zero collected tests and any skipped release proof', async () => {
  const verifier = await loadVerifier()

  assert.throws(
    () => verifier.runNoAutoMutationVerification({
      repositoryRoot,
      spawnSyncImpl: () => tapResult({ tests: 0 })
    }),
    (error) => error?.code === 'NO_TESTS_COLLECTED' && error?.report?.collected === 0
  )
  assert.throws(
    () => verifier.runNoAutoMutationVerification({
      repositoryRoot,
      spawnSyncImpl: () => tapResult({ skipped: 1 })
    }),
    (error) => error?.code === 'REQUIRED_TEST_SKIPPED' && error?.report?.skipped === 1
  )
})

test('hard-fails Partial and Unknown evidence instead of upgrading it to release proof', async () => {
  const verifier = await loadVerifier()

  for (const evidenceStatus of ['Partial', 'Unknown']) {
    assert.throws(
      () => verifier.runNoAutoMutationVerification({
        repositoryRoot,
        spawnSyncImpl: () => tapResult({ evidenceStatus })
      }),
      (error) =>
        error?.code === 'UNVERIFIED_EVIDENCE' &&
        error?.report?.evidenceStatus === evidenceStatus
    )
  }
})

test('preserves non-zero exit and signal failure evidence', async () => {
  const verifier = await loadVerifier()

  assert.throws(
    () => verifier.runNoAutoMutationVerification({
      repositoryRoot,
      spawnSyncImpl: () => tapResult({ status: 7 })
    }),
    (error) => error?.code === 'TEST_RUN_FAILED' && error?.report?.exitCode === 7
  )
  assert.throws(
    () => verifier.runNoAutoMutationVerification({
      repositoryRoot,
      spawnSyncImpl: () => ({ ...tapResult(), signal: 'SIGTERM', status: null })
    }),
    (error) => error?.code === 'TEST_RUN_SIGNALED' && error?.report?.signal === 'SIGTERM'
  )
})
