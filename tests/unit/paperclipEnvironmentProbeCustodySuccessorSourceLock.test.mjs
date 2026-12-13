import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochElevenPath = path.join(sourceLockDirectory, 'epoch-11.json')
const epochTwelvePath = path.join(sourceLockDirectory, 'epoch-12.json')
const epochTwelveRelativePath = 'vendor/paperclip/source-locks/epoch-12.json'
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const patchRunnerPath = path.join(repositoryRoot, 'scripts/paperclip/test-patches.mjs')
const acquisitionPath = path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs')
const EPOCH_ELEVEN_RAW_SHA256 =
  '319c2602ffa6a3db6a727a001233a1d6f35bba67fbc3dbac94f942ef66c90a83'
const HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_SHA256 =
  'bf71327f43f6a9062032c96697301b86bf38197ab7dd936f773c1364536d4f12'

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const compareCodePoints = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

test('completes epoch-12 with the exact epoch-11 prefix and probe-custody tail', () => {
  const epochElevenBytes = fs.readFileSync(epochElevenPath)
  assert.equal(sha256(epochElevenBytes), EPOCH_ELEVEN_RAW_SHA256, 'epoch-11 bytes drifted')
  const epochEleven = JSON.parse(epochElevenBytes)
  assert.equal(epochEleven.schemaVersion, 11)
  assert.equal(epochEleven.lockEpoch, 11)
  assert.equal(epochEleven.state, 'complete')

  assert.equal(
    fs.existsSync(epochTwelvePath),
    true,
    'P5-K01 RED: vendor/paperclip/source-locks/epoch-12.json does not exist'
  )
  const stats = fs.lstatSync(epochTwelvePath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochTwelve = JSON.parse(fs.readFileSync(epochTwelvePath, 'utf8'))
  assert.equal(epochTwelve.schemaVersion, 12)
  assert.equal(epochTwelve.lockEpoch, 12)
  assert.equal(epochTwelve.state, 'complete')
  assert.deepEqual(
    Object.keys(epochTwelve).sort(compareCodePoints),
    [
      'schemaVersion',
      'lockEpoch',
      'state',
      'predecessor',
      'source',
      'toolchain',
      'pristine',
      'license',
      'coreExecutablePlugins',
      'anchorManifest',
      'operationCatalog',
      'operationSchemaRegistry',
      'skillImport',
      'patches'
    ].sort(compareCodePoints)
  )
  assert.deepEqual(epochTwelve.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-11.json',
    sha256: EPOCH_ELEVEN_RAW_SHA256
  })
  assert.deepEqual(epochTwelve.source, epochEleven.source)
  assert.deepEqual(epochTwelve.toolchain, epochEleven.toolchain)
  assert.deepEqual(epochTwelve.pristine, epochEleven.pristine)
  assert.deepEqual(epochTwelve.license, epochEleven.license)
  assert.deepEqual(epochTwelve.coreExecutablePlugins, epochEleven.coreExecutablePlugins)
  assert.deepEqual(epochTwelve.anchorManifest, epochEleven.anchorManifest)
  assert.deepEqual(epochTwelve.operationCatalog, epochEleven.operationCatalog)
  assert.deepEqual(epochTwelve.operationSchemaRegistry, epochEleven.operationSchemaRegistry)
  assert.deepEqual(epochTwelve.skillImport, epochEleven.skillImport)
  assert.deepEqual(epochTwelve.patches, [
    ...epochEleven.patches,
    {
      file: 'vendor/paperclip/patches/1011-held-cli-environment-probe-custody.patch',
      sha256: HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_SHA256
    }
  ])
  assert.equal(epochTwelve.patches.length, 19)
  for (const patch of epochTwelve.patches) {
    const bytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(bytes), patch.sha256, `${patch.file} bytes drifted`)
  }
  for (const forbidden of ['runtimeManifest']) {
    assert.equal(Object.hasOwn(epochTwelve, forbidden), false, `${forbidden} is premature`)
  }
})

test('retains the fixed epoch-12 archive and closed probe-custody suite under epoch-30 tooling', async () => {
  const epochEleven = JSON.parse(fs.readFileSync(epochElevenPath, 'utf8'))
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochTwelveRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochTwelveRelativePath, through: null }
  )

  const patchRunner = await import(pathToFileURL(patchRunnerPath).href)
  assert.equal(
    patchRunner.ACTIVE_SOURCE_LOCK_PATH,
    'vendor/paperclip/source-locks/epoch-30.json'
  )
  assert.equal(
    patchRunner.SUPPORTED_PATCH_TESTS.includes('held-cli-environment-probe-custody'),
    true
  )
  assert.deepEqual(
    patchRunner.PATCH_TEST_METADATA['held-cli-environment-probe-custody'],
    Object.freeze({
      tests: Object.freeze([
        Object.freeze({
          path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
          runner: 'vitest'
        }),
        Object.freeze({
          path: 'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
          runner: 'vitest'
        }),
        Object.freeze({
          path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
          runner: 'vitest'
        }),
        Object.freeze({
          path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
          runner: 'vitest'
        })
      ])
    })
  )
  assert.throws(
    () =>
      patchRunner.parseArguments([
        '--test=held-cli-environment-probe-custody',
        '--candidate=vendor/paperclip/patches/1011-held-cli-environment-probe-custody.patch',
        '--through=1011-held-cli-environment-probe-custody.patch',
        `--source-lock=${epochTwelveRelativePath}`
      ]),
    (error) => error?.code === 'INVALID_ARGUMENTS'
  )
  assert.deepEqual(
    patchRunner.validateEpochPatchOrder({
      candidateBasename: '1011-held-cli-environment-probe-custody.patch',
      lockEpoch: 12,
      lockedBasenames: epochEleven.patches.map((entry) => path.basename(entry.file))
    }),
    [
      ...epochEleven.patches.map((entry) => path.basename(entry.file)),
      '1011-held-cli-environment-probe-custody.patch'
    ]
  )

  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${epochTwelveRelativePath}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: epochTwelveRelativePath
    }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-12.json',
    epochTwelvePath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
