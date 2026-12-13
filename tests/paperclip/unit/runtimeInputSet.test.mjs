import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  canonicalRuntimeInputLockDigest,
  validateRuntimeInputLock
} from '../../../src/main/paperclip/runtimeInputLock.js'
import {
  canonicalSourceLockDigest,
  loadSourceLock
} from '../../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const runtimeLockPath = path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json')
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/paperclip.source-lock.json')
const helperSourcePath = path.join(
  repositoryRoot,
  'native/paperclip-job-object-helper/main.cc'
)

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function clone(value) {
  return structuredClone(value)
}

function finalizedArtifactFixture() {
  const sha256 = '8'.repeat(64)
  return {
    url: `https://artifacts.example.test/paperclip-job-helper/${sha256}/paperclip-job-helper-${sha256}.exe`,
    sha256,
    abi: 'x64-pc-windows-msvc',
    peMachine: 'AMD64',
    publisher: 'Fixture Authenticode publisher identity',
    publisherThumbprint: 'A'.repeat(40),
    signatureStatus: 'valid',
    timestamp: '2026-08-12T00:00:00.000Z',
    immutableIdentity: `sha256:${sha256}`,
    license: {
      spdx: 'MIT',
      noticeSha256: '9'.repeat(64)
    },
    candidateVerificationSha256: 'a'.repeat(64)
  }
}

test('real runtime input lock is complete and keeps the Windows helper unfinalized', () => {
  assert.ok(
    fs.existsSync(runtimeLockPath),
    'config/paperclip-runtime-inputs.lock.json must contain the independently verified P1 input set'
  )

  const runtimeLock = JSON.parse(fs.readFileSync(runtimeLockPath, 'utf8'))
  const validated = validateRuntimeInputLock(runtimeLock)
  const sourceLock = loadSourceLock(sourceLockPath)

  assert.equal(validated.sourceLockDigest, canonicalSourceLockDigest(sourceLock))
  assert.equal(validated.platforms.length, 5)
  assert.deepEqual(
    validated.platforms.map(({ platform, arch }) => `${platform}-${arch}`),
    ['darwin-x64', 'darwin-arm64', 'win32-x64', 'linux-x64', 'linux-arm64']
  )
  for (const input of validated.platforms) {
    assert.equal(input.pnpm.version, '9.15.4')
    assert.match(input.node.sha256, /^[a-f0-9]{64}$/)
    assert.match(input.pnpm.sha256, /^[a-f0-9]{64}$/)
    assert.match(input.postgres.sha256, /^[a-f0-9]{64}$/)
  }
  assert.deepEqual(validated.coreExecutablePlugins, sourceLock.coreExecutablePlugins)
  assert.match(canonicalRuntimeInputLockDigest(validated), /^[a-f0-9]{64}$/)

  const windows = validated.platforms.find(
    (input) => input.platform === 'win32' && input.arch === 'x64'
  )
  assert.ok(windows)
  const helper = windows.processTree.helper
  assert.equal(helper.state, 'unfinalized')
  assert.equal(helper.source.path, 'native/paperclip-job-object-helper/main.cc')
  assert.equal(helper.source.sha256, sha256File(helperSourcePath))
  for (const forbidden of [
    'artifact',
    'artifactSha256',
    'abi',
    'peMachine',
    'publisher',
    'publisherThumbprint',
    'signatureStatus',
    'timestamp',
    'immutableIdentity',
    'license',
    'candidateVerificationSha256'
  ]) {
    assert.ok(!(forbidden in helper), `unfinalized helper must not prefill ${forbidden}`)
  }

  const illegalPrefill = clone(validated)
  illegalPrefill.platforms[2].processTree.helper.artifact = finalizedArtifactFixture()
  assert.throws(
    () => validateRuntimeInputLock(illegalPrefill),
    (error) => error?.code === 'INVALID_RUNTIME_INPUT_LOCK'
  )

  const finalized = clone(validated)
  finalized.platforms[2].processTree.helper.state = 'finalized'
  finalized.platforms[2].processTree.helper.artifact = finalizedArtifactFixture()
  assert.equal(
    validateRuntimeInputLock(finalized).platforms[2].processTree.helper.state,
    'finalized'
  )

  for (const requiredField of Object.keys(finalizedArtifactFixture())) {
    const incomplete = clone(finalized)
    delete incomplete.platforms[2].processTree.helper.artifact[requiredField]
    assert.throws(
      () => validateRuntimeInputLock(incomplete),
      (error) => error?.code === 'INVALID_RUNTIME_INPUT_LOCK',
      `finalized helper must require candidate-verified ${requiredField}`
    )
  }

  const digestDrift = clone(finalized)
  digestDrift.platforms[2].processTree.helper.artifact.url =
    'https://artifacts.example.test/paperclip-job-helper/wrong/helper.exe'
  assert.throws(
    () => validateRuntimeInputLock(digestDrift),
    (error) => error?.code === 'INVALID_RUNTIME_INPUT_LOCK'
  )
})
