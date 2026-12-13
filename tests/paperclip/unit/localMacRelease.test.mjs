import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/release-local-mac.mjs')
const implementationSource = fs.readFileSync(implementationPath, 'utf8')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'T014 RED: release-local-mac.mjs must implement the adjacent GREEN'
)

const { parseArguments, runLocalMacRelease } = await import(
  pathToFileURL(implementationPath).href
)

test('runs the closed local release without upgrade or install-token stages', async () => {
  const events = []
  const descriptor = Object.freeze({
    arch: 'arm64',
    artifactDigest: '1'.repeat(64),
    artifactPath: '/Volumes/External/GitHave-Paperclip-2.0.0-darwin-arm64.dmg',
    descriptorDigest: '2'.repeat(64),
    descriptorPath: '/repo/build/paperclip/local-mac-artifact.json',
    platform: 'darwin',
    runtimeManifestDigest: '3'.repeat(64),
    support: Object.freeze({
      reason: 'adhoc_local_distribution',
      state: 'LocalOnly'
    })
  })
  const result = await runLocalMacRelease(
    {
      descriptorOut: 'build/paperclip/local-mac-artifact.json',
      offline: true
    },
    {
      async verifyLocks(input) {
        events.push(['verify-locks', input])
        return { status: 'Verified' }
      },
      async assembleRuntime(input) {
        events.push(['assemble-runtime', input])
        return { runtimeManifestDigest: descriptor.runtimeManifestDigest, status: 'Verified' }
      },
      async packageArtifact(input) {
        events.push(['package-artifact', input])
        return descriptor
      },
      async verifyPackagedHostResources(input) {
        events.push(['verify-packaged-host', input])
        return {
          collected: 5,
          descriptorDigest: descriptor.descriptorDigest,
          evidenceClass: 'local_packaged_actual',
          releaseEligible: false,
          skipped: 0,
          status: 'Verified'
        }
      }
    }
  )

  assert.deepEqual(
    events.map(([event]) => event),
    ['verify-locks', 'assemble-runtime', 'package-artifact', 'verify-packaged-host']
  )
  assert.deepEqual(Object.keys(result).sort(), [
    'artifactDigest',
    'artifactPath',
    'descriptorDigest',
    'descriptorPath',
    'distribution',
    'packagedHost',
    'releaseEligible',
    'schemaVersion',
    'status',
    'target',
    'upgrade'
  ])
  assert.equal(result.status, 'Verified')
  assert.equal(result.distribution, 'LocalOnly')
  assert.equal(result.releaseEligible, false)
  assert.deepEqual(result.upgrade, {
    reason: 'unsupported:first_paperclip_release_no_prior_artifact',
    status: 'Unsupported'
  })
})

test('accepts only the explicit offline descriptor output argument', () => {
  assert.deepEqual(
    parseArguments(['--descriptor-out=build/paperclip/local-mac-artifact.json', '--offline']),
    { descriptorOut: 'build/paperclip/local-mac-artifact.json', offline: true }
  )
  for (const argv of [
    [],
    ['--offline'],
    ['--descriptor-out=/tmp/out.json', '--offline'],
    ['--descriptor-out=../out.json', '--offline'],
    ['--descriptor-out=build/out.json', '--offline', '--platform=linux']
  ]) {
    assert.throws(
      () => parseArguments(argv),
      (error) => error?.code === 'LOCAL_MAC_RELEASE_INPUT_INVALID'
    )
  }
})

test('reuses the already assembled runtime after exact manifest verification', () => {
  assert.match(implementationSource, /src\/main\/paperclip\/runtimeManifest\.js/u)
  assert.doesNotMatch(implementationSource, /scripts\/paperclip\/assemble-runtime\.mjs/u)
})
