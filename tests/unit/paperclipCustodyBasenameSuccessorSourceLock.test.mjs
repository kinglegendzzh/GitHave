import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochTwelvePath = path.join(sourceLockDirectory, 'epoch-12.json')
const epochThirteenPath = path.join(sourceLockDirectory, 'epoch-13.json')
const epochThirteenRelativePath = 'vendor/paperclip/source-locks/epoch-13.json'
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const patchRunnerPath = path.join(repositoryRoot, 'scripts/paperclip/test-patches.mjs')
const acquisitionPath = path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs')
const EPOCH_TWELVE_RAW_SHA256 =
  '2a75d4b03edb29b10d0292cad9fba432892d3b09926ace21e9beb072af250388'
const HELD_CLI_CUSTODY_BASENAME_SHA256 =
  'c1aac5764bae8f576d1860f84c80eed6e5cdb2d462fdf467df030cefe51a3fed'

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const compareCodePoints = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

test('completes epoch-13 with the exact epoch-12 prefix and custody-basename tail', () => {
  const epochTwelveBytes = fs.readFileSync(epochTwelvePath)
  assert.equal(sha256(epochTwelveBytes), EPOCH_TWELVE_RAW_SHA256, 'epoch-12 bytes drifted')
  const epochTwelve = JSON.parse(epochTwelveBytes)
  assert.equal(epochTwelve.schemaVersion, 12)
  assert.equal(epochTwelve.lockEpoch, 12)
  assert.equal(epochTwelve.state, 'complete')

  assert.equal(
    fs.existsSync(epochThirteenPath),
    true,
    'P5-L01 RED: vendor/paperclip/source-locks/epoch-13.json does not exist'
  )
  const stats = fs.lstatSync(epochThirteenPath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochThirteen = JSON.parse(fs.readFileSync(epochThirteenPath, 'utf8'))
  assert.equal(epochThirteen.schemaVersion, 13)
  assert.equal(epochThirteen.lockEpoch, 13)
  assert.equal(epochThirteen.state, 'complete')
  assert.deepEqual(
    Object.keys(epochThirteen).sort(compareCodePoints),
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
  assert.deepEqual(epochThirteen.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-12.json',
    sha256: EPOCH_TWELVE_RAW_SHA256
  })
  assert.deepEqual(epochThirteen.source, epochTwelve.source)
  assert.deepEqual(epochThirteen.toolchain, epochTwelve.toolchain)
  assert.deepEqual(epochThirteen.pristine, epochTwelve.pristine)
  assert.deepEqual(epochThirteen.license, epochTwelve.license)
  assert.deepEqual(epochThirteen.coreExecutablePlugins, epochTwelve.coreExecutablePlugins)
  assert.deepEqual(epochThirteen.anchorManifest, epochTwelve.anchorManifest)
  assert.deepEqual(epochThirteen.operationCatalog, epochTwelve.operationCatalog)
  assert.deepEqual(epochThirteen.operationSchemaRegistry, epochTwelve.operationSchemaRegistry)
  assert.deepEqual(epochThirteen.skillImport, epochTwelve.skillImport)
  assert.deepEqual(epochThirteen.patches, [
    ...epochTwelve.patches,
    {
      file: 'vendor/paperclip/patches/1012-held-cli-custody-basename.patch',
      sha256: HELD_CLI_CUSTODY_BASENAME_SHA256
    }
  ])
  assert.equal(epochThirteen.patches.length, 20)
  for (const patch of epochThirteen.patches) {
    const bytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(bytes), patch.sha256, `${patch.file} bytes drifted`)
  }
  for (const forbidden of ['runtimeManifest']) {
    assert.equal(Object.hasOwn(epochThirteen, forbidden), false, `${forbidden} is premature`)
  }
})

test('retains the epoch-13 archive and closed custody-basename suite under epoch-30 tooling', async () => {
  const epochTwelve = JSON.parse(fs.readFileSync(epochTwelvePath, 'utf8'))
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochThirteenRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochThirteenRelativePath, through: null }
  )

  const patchRunner = await import(pathToFileURL(patchRunnerPath).href)
  assert.equal(patchRunner.ACTIVE_SOURCE_LOCK_PATH, 'vendor/paperclip/source-locks/epoch-30.json')
  assert.equal(patchRunner.SUPPORTED_PATCH_TESTS.includes('held-cli-custody-basename'), true)
  assert.deepEqual(
    patchRunner.PATCH_TEST_METADATA['held-cli-custody-basename'],
    Object.freeze({
      tests: Object.freeze([
        Object.freeze({
          path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
          runner: 'vitest'
        }),
        Object.freeze({
          path: 'tests/paperclip-patches/held-cli-custody-basename.test.ts',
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
  assert.deepEqual(
    patchRunner.parseArguments([
      '--test=held-cli-custody-basename',
      '--candidate=vendor/paperclip/patches/1012-held-cli-custody-basename.patch',
      '--through=1012-held-cli-custody-basename.patch',
      '--source-lock=vendor/paperclip/source-locks/epoch-30.json'
    ]),
    {
      candidate: 'vendor/paperclip/patches/1012-held-cli-custody-basename.patch',
      mode: 'candidate',
      sourceLockPath: 'vendor/paperclip/source-locks/epoch-30.json',
      test: 'held-cli-custody-basename',
      through: '1012-held-cli-custody-basename.patch'
    }
  )
  assert.deepEqual(
    patchRunner.validateEpochPatchOrder({
      candidateBasename: '1012-held-cli-custody-basename.patch',
      lockEpoch: 13,
      lockedBasenames: epochTwelve.patches.map((entry) => path.basename(entry.file))
    }),
    [
      ...epochTwelve.patches.map((entry) => path.basename(entry.file)),
      '1012-held-cli-custody-basename.patch'
    ]
  )

  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${epochThirteenRelativePath}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: epochThirteenRelativePath
    }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-13.json',
    epochThirteenPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
