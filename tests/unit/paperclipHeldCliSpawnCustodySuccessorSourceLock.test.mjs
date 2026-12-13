import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochTenPath = path.join(sourceLockDirectory, 'epoch-10.json')
const epochElevenPath = path.join(sourceLockDirectory, 'epoch-11.json')
const epochElevenRelativePath = 'vendor/paperclip/source-locks/epoch-11.json'
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const patchRunnerPath = path.join(repositoryRoot, 'scripts/paperclip/test-patches.mjs')
const acquisitionPath = path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs')
const EPOCH_TEN_RAW_SHA256 =
  '0119050224ee6bad741ab50597cd70b9f48ffe3b9a8c33f9422ec23ae6b5a6cf'
const HELD_CLI_SPAWN_CUSTODY_SHA256 =
  'f69b6104324250c369253b0b610adbdbbd798b692d8e451080473f6d5e24e917'

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const compareCodePoints = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

test('completes epoch-11 with the exact epoch-10 prefix and held-custody tail', () => {
  const epochTenBytes = fs.readFileSync(epochTenPath)
  assert.equal(sha256(epochTenBytes), EPOCH_TEN_RAW_SHA256, 'epoch-10 bytes drifted')
  const epochTen = JSON.parse(epochTenBytes)
  assert.equal(epochTen.schemaVersion, 10)
  assert.equal(epochTen.lockEpoch, 10)
  assert.equal(epochTen.state, 'complete')

  assert.equal(
    fs.existsSync(epochElevenPath),
    true,
    'P5-J01 RED: vendor/paperclip/source-locks/epoch-11.json does not exist'
  )
  const stats = fs.lstatSync(epochElevenPath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochEleven = JSON.parse(fs.readFileSync(epochElevenPath, 'utf8'))
  assert.equal(epochEleven.schemaVersion, 11)
  assert.equal(epochEleven.lockEpoch, 11)
  assert.equal(epochEleven.state, 'complete')
  assert.deepEqual(
    Object.keys(epochEleven).sort(compareCodePoints),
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
  assert.deepEqual(epochEleven.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-10.json',
    sha256: EPOCH_TEN_RAW_SHA256
  })
  assert.deepEqual(epochEleven.source, epochTen.source)
  assert.deepEqual(epochEleven.toolchain, epochTen.toolchain)
  assert.deepEqual(epochEleven.pristine, epochTen.pristine)
  assert.deepEqual(epochEleven.license, epochTen.license)
  assert.deepEqual(epochEleven.coreExecutablePlugins, epochTen.coreExecutablePlugins)
  assert.deepEqual(epochEleven.anchorManifest, epochTen.anchorManifest)
  assert.deepEqual(epochEleven.operationCatalog, epochTen.operationCatalog)
  assert.deepEqual(epochEleven.operationSchemaRegistry, epochTen.operationSchemaRegistry)
  assert.deepEqual(epochEleven.skillImport, epochTen.skillImport)
  assert.deepEqual(epochEleven.patches, [
    ...epochTen.patches,
    {
      file: 'vendor/paperclip/patches/1010-held-cli-spawn-custody.patch',
      sha256: HELD_CLI_SPAWN_CUSTODY_SHA256
    }
  ])
  assert.equal(epochEleven.patches.length, 18)
  for (const patch of epochEleven.patches) {
    const bytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(bytes), patch.sha256, `${patch.file} bytes drifted`)
  }
  for (const forbidden of ['runtimeManifest']) {
    assert.equal(Object.hasOwn(epochEleven, forbidden), false, `${forbidden} is premature`)
  }
})

test('retains the fixed epoch-11 archive and closed held-custody suite under epoch-30 tooling', async () => {
  const epochTen = JSON.parse(fs.readFileSync(epochTenPath, 'utf8'))
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochElevenRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochElevenRelativePath, through: null }
  )

  const patchRunner = await import(pathToFileURL(patchRunnerPath).href)
  assert.equal(
    patchRunner.ACTIVE_SOURCE_LOCK_PATH,
    'vendor/paperclip/source-locks/epoch-30.json'
  )
  assert.equal(patchRunner.SUPPORTED_PATCH_TESTS.includes('held-cli-spawn-custody'), true)
  assert.deepEqual(
    patchRunner.PATCH_TEST_METADATA['held-cli-spawn-custody'],
    Object.freeze({
      tests: Object.freeze([
        Object.freeze({
          path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
          runner: 'vitest'
        }),
        Object.freeze({
          path: 'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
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
        '--test=held-cli-spawn-custody',
        '--candidate=vendor/paperclip/patches/1010-held-cli-spawn-custody.patch',
        '--through=1010-held-cli-spawn-custody.patch',
        `--source-lock=${epochElevenRelativePath}`
      ]),
    (error) => error?.code === 'INVALID_ARGUMENTS'
  )
  assert.deepEqual(
    patchRunner.validateEpochPatchOrder({
      candidateBasename: '1010-held-cli-spawn-custody.patch',
      lockEpoch: 11,
      lockedBasenames: epochTen.patches.map((entry) => path.basename(entry.file))
    }),
    [...epochTen.patches.map((entry) => path.basename(entry.file)), '1010-held-cli-spawn-custody.patch']
  )

  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${epochElevenRelativePath}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: epochElevenRelativePath
    }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-11.json',
    epochElevenPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
