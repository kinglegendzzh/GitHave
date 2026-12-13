import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementation = await import(
  pathToFileURL(path.join(repositoryRoot, 'scripts/paperclip/package-artifact.mjs')).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function fixture(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-local-mac-package-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const cacheDirectory = path.join(root, 'cache')
  const outputDirectory = path.join(root, 'output')
  const ccSwitchCoreRoot = path.join(root, 'cc-switch-core')
  const runtimeManifestPath = path.join(root, 'runtime-manifest.json')
  const cacheRelativePath = 'electron/v35.1.4/electron.zip'
  const cachePath = path.join(cacheDirectory, cacheRelativePath)
  fs.mkdirSync(path.dirname(cachePath), { recursive: true })
  fs.mkdirSync(outputDirectory)
  fs.mkdirSync(ccSwitchCoreRoot)
  const cacheBytes = Buffer.from('locked local mac electron fixture')
  fs.writeFileSync(cachePath, cacheBytes)
  const unsignedCache = {
    files: [{ path: cacheRelativePath, sha256: sha256(cacheBytes), size: cacheBytes.length }],
    schemaVersion: 1,
    target: 'darwin-arm64'
  }
  fs.writeFileSync(
    path.join(cacheDirectory, '.githave-paperclip-cache-manifest.json'),
    JSON.stringify({ ...unsignedCache, manifestDigest: sha256(canonicalJson(unsignedCache)) })
  )
  fs.writeFileSync(runtimeManifestPath, '{"manifestSchemaVersion":1,"target":"fixture"}\n')
  return {
    arch: 'arm64',
    cacheDirectory,
    ccSwitchCoreRoot,
    mode: 'local',
    outputDirectory,
    platform: 'darwin',
    repositoryRoot,
    runtimeManifestPath,
    version: '2.0.0',
    ...overrides
  }
}

function asDarwin(callback) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
  try {
    return callback()
  } finally {
    Object.defineProperty(process, 'platform', original)
  }
}

test('creates one offline ad-hoc LocalOnly darwin-arm64 package plan', (t) => {
  const inputs = fixture(t)
  const plan = implementation.createPackageArtifactPlan(inputs)
  assert.equal(plan.mode, 'local')
  assert.deepEqual(plan.support, {
    reason: 'adhoc_local_distribution',
    state: 'LocalOnly'
  })
  assert.equal(plan.command.argv.includes('--config.mac.identity=-'), true)
  assert.equal(plan.command.argv.includes('--config.mac.identity=null'), false)
  assert.equal(
    plan.command.argv.includes(
      `--config.mac.sign=${path.join(repositoryRoot, 'scripts/paperclip/adhoc-mac-sign.cjs')}`
    ),
    true
  )
  assert.equal(plan.command.argv.includes('--config.mac.notarize=false'), true)
  assert.equal(plan.command.argv.includes('--config.mac.hardenedRuntime=false'), true)
  assert.equal(plan.command.env.CSC_IDENTITY_AUTO_DISCOVERY, 'false')
  assert.equal(plan.command.argv.includes('--publish'), true)
  assert.equal(plan.command.argv.includes('never'), true)
})

test('writes a LocalOnly descriptor that can never be mistaken for release eligible', (t) => {
  const inputs = fixture(t)
  const descriptor = asDarwin(() =>
    implementation.packageArtifact(inputs, {
      commandRunner(plan) {
        fs.writeFileSync(plan.artifactPath, 'unsigned local-only dmg fixture\n')
        return { signal: null, status: 0 }
      }
    })
  )
  assert.equal(descriptor.platform, 'darwin')
  assert.equal(descriptor.arch, 'arm64')
  assert.deepEqual(descriptor.support, {
    reason: 'adhoc_local_distribution',
    state: 'LocalOnly'
  })
  assert.equal(descriptor.evidenceClass, 'actual_packaging')
  assert.equal(Object.hasOwn(descriptor, 'releaseEligible'), false)
})

test('rejects local mode for every target except this darwin-arm64 host', (t) => {
  for (const mutation of [
    { arch: 'x64' },
    { platform: 'linux', arch: 'arm64' },
    { platform: 'win32', arch: 'x64' }
  ]) {
    const inputs = fixture(t, mutation)
    assert.throws(
      () => implementation.createPackageArtifactPlan(inputs),
      (error) => error?.code === 'PACKAGE_ARTIFACT_INPUT_INVALID'
    )
  }
})
