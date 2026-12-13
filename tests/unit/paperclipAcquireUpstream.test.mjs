import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const acquisitionPath = path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs')
const sourceVerifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')

const PAPERCLIP_REMOTE = 'https://github.com/paperclipai/paperclip.git'
const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const EPOCH_TWO_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-2.json'
const EPOCH_THREE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-3.json'
const EPOCH_FOUR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-4.json'
const EPOCH_FIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-5.json'
const EPOCH_SIX_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-6.json'
const EPOCH_SEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-7.json'
const EPOCH_EIGHT_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-8.json'
const EPOCH_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-9.json'
const EPOCH_TEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-10.json'
const EPOCH_THIRTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-13.json'
const EPOCH_FOURTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-14.json'
const EPOCH_FIFTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-15.json'
const EPOCH_SIXTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-16.json'
const STORE_RECEIPT = '.githave-pnpm-store-receipt.json'

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    shell: false,
    ...options
  })
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(' ')} failed: ${result.stderr || result.stdout}`
  )
  return result.stdout.trim()
}

function writeFixture(root, relativePath, contents) {
  const target = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents)
  return target
}

function createBareRemoteFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-acquire-'))
  const worktree = path.join(root, 'worktree')
  const bareRemote = path.join(root, 'paperclip-fixture.git')
  fs.mkdirSync(worktree)
  run('git', ['init', '--quiet'], { cwd: worktree })
  run('git', ['config', 'user.name', 'Paperclip Fixture'], { cwd: worktree })
  run('git', ['config', 'user.email', 'paperclip-fixture@example.invalid'], {
    cwd: worktree
  })
  writeFixture(
    worktree,
    'LICENSE',
    'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy.\n'
  )
  writeFixture(
    worktree,
    'package.json',
    '{"name":"paperclip-acquisition-fixture","license":"MIT"}\n'
  )
  writeFixture(worktree, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n')
  writeFixture(worktree, 'src/index.ts', 'export const acquired = true\n')
  run('git', ['add', '--', 'LICENSE', 'package.json', 'pnpm-lock.yaml', 'src/index.ts'], {
    cwd: worktree
  })
  run('git', ['commit', '--quiet', '-m', 'fixture source'], { cwd: worktree })
  const commit = run('git', ['rev-parse', 'HEAD'], { cwd: worktree })
  const tree = run('git', ['show', '-s', '--format=%T', commit], { cwd: worktree })
  run('git', ['clone', '--quiet', '--bare', worktree, bareRemote])
  return { bareRemote, commit, root, tree }
}

function acquisitionLock(source) {
  return {
    schemaVersion: 1,
    state: 'acquiring',
    source,
    toolchain: {
      node: '>=20',
      pnpm: '9.15.4'
    }
  }
}

function expectCode(code) {
  return (error) => error?.code === code
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function digestStoreFixture(storePath) {
  const records = []
  function visit(directory, prefix = '') {
    const entries = fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => compareCodePoints(left.name, right.name))
    for (const entry of entries) {
      if (prefix === '' && entry.name === STORE_RECEIPT) continue
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const absolute = path.join(directory, entry.name)
      assert.equal(entry.isSymbolicLink(), false, 'fixture digest does not follow symlinks')
      if (entry.isDirectory()) {
        visit(absolute, relative)
        continue
      }
      assert.equal(entry.isFile(), true)
      const bytes = fs.readFileSync(absolute)
      records.push({ path: relative, sha256: sha256Bytes(bytes), size: bytes.length })
    }
  }
  visit(storePath)
  return {
    digest: sha256Bytes(canonicalJson(records)),
    files: records.length
  }
}

function seedPredecessorStore({ cacheRoot, sourceLockDigest }) {
  const storePath = path.join(cacheRoot, 'pnpm-store', sourceLockDigest, 'store')
  writeFixture(storePath, 'v3/files/00/first.json', '{"first":true}\n')
  writeFixture(storePath, 'v3/files/ff/second.json', '{"second":true}\n')
  const contents = digestStoreFixture(storePath)
  const receipt = {
    contentDigest: contents.digest,
    files: contents.files,
    schemaVersion: 1,
    sourceLockDigest
  }
  writeFixture(storePath, STORE_RECEIPT, `${JSON.stringify(receipt)}\n`)
  return { contents, receipt, storePath, v3Path: path.join(storePath, 'v3') }
}

test('memoizes one pnpm content digest per stable identity and verification phase', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  assert.equal(typeof acquisition.createStoreContentVerificationCache, 'function')

  const calls = []
  const digestDriver = (request) => {
    calls.push(request)
    return { digest: 'a'.repeat(64), files: 1 }
  }
  const request = {
    excludedBasename: null,
    identityKey: 'device:1:inode:2:/store/v3',
    root: '/store/v3',
    rootPrefix: 'v3'
  }
  const preflight = acquisition.createStoreContentVerificationCache(digestDriver)
  assert.deepEqual(preflight.verify(request), { digest: 'a'.repeat(64), files: 1 })
  assert.deepEqual(preflight.verify(request), { digest: 'a'.repeat(64), files: 1 })
  assert.equal(calls.length, 1)

  const postflight = acquisition.createStoreContentVerificationCache(digestDriver)
  assert.deepEqual(postflight.verify(request), { digest: 'a'.repeat(64), files: 1 })
  assert.equal(calls.length, 2)
})

test('acquires the exact upstream tree into source-lock keyed offline caches', async () => {
  assert.equal(
    fs.existsSync(acquisitionPath),
    true,
    'missing scripts/paperclip/acquire-upstream.mjs'
  )
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(acquisition.buildOfflineReplayCopyOptions(), {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })

  assert.deepEqual(acquisition.parseArguments(['--mode=online', '--import-only']), {
    action: 'import-only',
    mode: 'online'
  })
  assert.deepEqual(acquisition.parseArguments(['--mode=offline', '--verify-only']), {
    action: 'verify-only',
    mode: 'offline'
  })
  assert.deepEqual(acquisition.parseArguments(['--mode=online', '--prepare-pnpm-store']), {
    action: 'prepare-pnpm-store',
    mode: 'online'
  })
  assert.deepEqual(acquisition.parseArguments(['--mode=offline', '--verify-pnpm-store']), {
    action: 'verify-pnpm-store',
    mode: 'offline'
  })
  assert.deepEqual(acquisition.parseArguments(['--mode=offline']), {
    action: 'verify-active',
    mode: 'offline',
    sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH
  })
  assert.deepEqual(
    acquisition.parseArguments(['--promote-predecessor-store-chain=27', '--offline']),
    {
      action: 'promote-predecessor-store-chain',
      mode: 'offline',
      sourceLockPath: 'vendor/paperclip/source-locks/epoch-27.json'
    }
  )
  assert.deepEqual(
    acquisition.parseArguments(['--promote-predecessor-store-chain=28', '--offline']),
    {
      action: 'promote-predecessor-store-chain',
      mode: 'offline',
      sourceLockPath: 'vendor/paperclip/source-locks/epoch-28.json'
    }
  )
  for (const epoch of [28, 29, 30]) {
    const sourceLockPath = `vendor/paperclip/source-locks/epoch-${epoch}.json`
    for (const action of ['promote-predecessor-store', 'verify-pnpm-store']) {
      assert.deepEqual(
        acquisition.parseArguments([`--source-lock=${sourceLockPath}`, `--${action}`, '--offline']),
        { action, mode: 'offline', sourceLockPath }
      )
    }
  }
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_THIRTEEN_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FOURTEEN_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FIFTEEN_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_SIXTEEN_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_SIXTEEN_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FIFTEEN_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FOURTEEN_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_THIRTEEN_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH
    }
  )
  for (const argv of [
    [],
    ['--mode=online'],
    ['--import-only', '--mode=online'],
    ['--mode=offline', '--import-only'],
    ['--mode=online', '--verify-only'],
    ['--mode=latest', '--import-only'],
    ['--mode=offline', '--verify-only', '--prepare-pnpm-store']
  ]) {
    assert.throws(() => acquisition.parseArguments(argv), expectCode('INVALID_ARGUMENTS'))
  }

  const exactPlan = acquisition.buildFetchPlan({
    bareCachePath: '/repo/.cache/paperclip-source/locked/paperclip.git',
    source: {
      commit: PAPERCLIP_COMMIT,
      remote: PAPERCLIP_REMOTE,
      tree: PAPERCLIP_TREE
    }
  })
  assert.deepEqual(
    exactPlan.map(({ args, command, options }) => ({
      args,
      command,
      shell: options.shell
    })),
    [
      {
        args: ['init', '--bare', '/repo/.cache/paperclip-source/locked/paperclip.git'],
        command: 'git',
        shell: false
      },
      {
        args: [
          '--git-dir=/repo/.cache/paperclip-source/locked/paperclip.git',
          'fetch',
          '--no-tags',
          PAPERCLIP_REMOTE,
          PAPERCLIP_COMMIT
        ],
        command: 'git',
        shell: false
      },
      {
        args: [
          '--git-dir=/repo/.cache/paperclip-source/locked/paperclip.git',
          'cat-file',
          '-e',
          `${PAPERCLIP_COMMIT}^{commit}`
        ],
        command: 'git',
        shell: false
      },
      {
        args: [
          '--git-dir=/repo/.cache/paperclip-source/locked/paperclip.git',
          'show',
          '-s',
          '--format=%T',
          PAPERCLIP_COMMIT
        ],
        command: 'git',
        shell: false
      },
      {
        args: [
          '--git-dir=/repo/.cache/paperclip-source/locked/paperclip.git',
          'archive',
          '--format=tar',
          PAPERCLIP_COMMIT
        ],
        command: 'git',
        shell: false
      }
    ]
  )
  assert.equal(JSON.stringify(exactPlan).includes('main'), false)
  assert.equal(JSON.stringify(exactPlan).includes('master'), false)
  assert.equal(JSON.stringify(exactPlan).includes('latest'), false)
  assert.throws(
    () => acquisition.assertSafeProductionPath('/private/tmp/paperclip-clone'),
    expectCode('FORBIDDEN_BUILD_INPUT_PATH')
  )
  assert.throws(
    () => acquisition.assertSafeProductionPath('/tmp/paperclip-clone'),
    expectCode('FORBIDDEN_BUILD_INPUT_PATH')
  )

  const fixture = createBareRemoteFixture()
  const cacheRoot = path.join(fixture.root, 'repository-cache')
  const importRepository = path.join(fixture.root, 'repository')
  fs.mkdirSync(importRepository)
  const fixtureSource = {
    commit: fixture.commit,
    remote: fixture.bareRemote,
    tree: fixture.tree
  }
  try {
    const online = acquisition.acquireSourceSnapshot({
      action: 'import-only',
      cacheRoot,
      identityPolicy: fixtureSource,
      mode: 'online',
      repositoryRoot: importRepository,
      sourceLock: acquisitionLock(fixtureSource)
    })
    assert.equal(online.status, 'pass')
    assert.equal(online.mode, 'online')
    assert.equal(online.source.commit, fixture.commit)
    assert.equal(online.source.tree, fixture.tree)
    assert.equal(online.pristine.files.length, 4)
    assert.equal(
      online.cacheKey,
      sourceVerifier.canonicalSourceLockDigest(online.proposedPatchingLock)
    )
    assert.match(online.cacheKey, /^[a-f0-9]{64}$/)
    assert.equal(
      fs.existsSync(path.join(cacheRoot, 'source', online.cacheKey, 'paperclip.git', 'HEAD')),
      true
    )
    assert.equal(
      fs.readFileSync(
        path.join(importRepository, 'vendor/paperclip/upstream/src/index.ts'),
        'utf8'
      ),
      'export const acquired = true\n'
    )
    assert.deepEqual(
      sourceVerifier.createPristineEvidence(
        path.join(importRepository, 'vendor/paperclip/upstream'),
        { rootPath: 'vendor/paperclip/upstream' }
      ),
      online.pristine
    )
    assert.deepEqual(online.proposedPatchingLock, {
      schemaVersion: 1,
      state: 'patching',
      source: fixtureSource,
      toolchain: { node: '>=20', pnpm: '9.15.4' },
      pristine: online.pristine,
      license: online.license,
      patches: []
    })

    const offline = acquisition.acquireSourceSnapshot({
      action: 'verify-only',
      cacheRoot,
      identityPolicy: fixtureSource,
      mode: 'offline',
      repositoryRoot: importRepository,
      sourceLock: online.proposedPatchingLock
    })
    assert.equal(offline.status, 'pass')
    assert.equal(offline.mode, 'offline')
    assert.equal(offline.cacheKey, online.cacheKey)
    assert.equal(offline.pristine.digest, online.pristine.digest)
    assert.equal(offline.pristine.fileManifestSha256, online.pristine.fileManifestSha256)

    const beforeImportDigest = online.pristine.digest
    fs.appendFileSync(
      path.join(importRepository, 'vendor/paperclip/upstream/src/index.ts'),
      '// drift\n'
    )
    assert.throws(
      () =>
        acquisition.acquireSourceSnapshot({
          action: 'verify-only',
          cacheRoot,
          identityPolicy: fixtureSource,
          mode: 'offline',
          repositoryRoot: importRepository,
          sourceLock: online.proposedPatchingLock
        }),
      expectCode('IMPORTED_PRISTINE_MISMATCH')
    )
    assert.equal(online.pristine.digest, beforeImportDigest)

    assert.throws(
      () =>
        acquisition.acquireSourceSnapshot({
          action: 'verify-only',
          cacheRoot: path.join(fixture.root, 'empty-cache'),
          identityPolicy: fixtureSource,
          mode: 'offline',
          repositoryRoot: importRepository,
          sourceLock: online.proposedPatchingLock
        }),
      expectCode('SOURCE_CACHE_MISS')
    )

    const mismatchRoot = path.join(fixture.root, 'mismatch-repository')
    fs.mkdirSync(mismatchRoot)
    assert.throws(
      () =>
        acquisition.acquireSourceSnapshot({
          action: 'import-only',
          cacheRoot: path.join(fixture.root, 'mismatch-cache'),
          identityPolicy: { ...fixtureSource, tree: '0'.repeat(40) },
          mode: 'online',
          repositoryRoot: mismatchRoot,
          sourceLock: acquisitionLock({ ...fixtureSource, tree: '0'.repeat(40) })
        }),
      expectCode('SOURCE_TREE_MISMATCH')
    )

    fs.writeFileSync(
      path.join(importRepository, 'vendor/paperclip/upstream/src/index.ts'),
      'export const acquired = true\n'
    )
    const bootstrapCalls = []
    const bootstrapDriver = (invocation) => {
      bootstrapCalls.push(invocation)
      const storeIndex = invocation.args.indexOf('--store-dir')
      assert.notEqual(storeIndex, -1)
      const storePath = invocation.args[storeIndex + 1]
      fs.mkdirSync(storePath, { recursive: true })
      writeFixture(storePath, 'fixture-integrity.json', '{"verified":true}\n')
      return { exitCode: 0, stderr: '', stdout: '' }
    }
    const storeOnline = acquisition.verifyPnpmStore({
      bootstrapDriver,
      cacheRoot,
      mode: 'online',
      repositoryRoot: importRepository,
      sourceLock: online.proposedPatchingLock
    })
    assert.equal(storeOnline.status, 'pass')
    assert.equal(storeOnline.sourceLockDigest, online.cacheKey)
    assert.equal(storeOnline.storePath.includes(online.cacheKey), true)

    const storeOffline = acquisition.verifyPnpmStore({
      bootstrapDriver,
      cacheRoot,
      mode: 'offline',
      repositoryRoot: importRepository,
      sourceLock: online.proposedPatchingLock
    })
    assert.equal(storeOffline.status, 'pass')
    assert.equal(bootstrapCalls.length, 2)
    assert.deepEqual(
      bootstrapCalls.map(({ command, options }) => ({ command, options })),
      [
        {
          command: process.execPath,
          options: {
            cwd: importRepository,
            encoding: 'utf8',
            shell: false
          }
        },
        {
          command: process.execPath,
          options: {
            cwd: importRepository,
            encoding: 'utf8',
            shell: false
          }
        }
      ]
    )
    assert.equal(
      bootstrapCalls.every(({ args }) => args[0].endsWith('/scripts/paperclip/bootstrap-pnpm.mjs')),
      true
    )
    assert.equal(
      bootstrapCalls.every(({ args }) => args.includes('--frozen-lockfile')),
      true
    )
    assert.equal(bootstrapCalls[0].args.includes('--mode=online'), true)
    assert.equal(bootstrapCalls[0].args.includes('fetch'), true)
    assert.equal(
      bootstrapCalls[0].args.includes('--force'),
      true,
      'online store preparation must include every locked optional target architecture'
    )
    assert.equal(bootstrapCalls[1].args.includes('--mode=offline'), true)
    assert.equal(bootstrapCalls[1].args.includes('install'), true)
    assert.equal(bootstrapCalls[1].args.includes('--offline'), true)
    assert.equal(
      bootstrapCalls[1].args.filter((argument) => argument === '--side-effects-cache=false').length,
      1,
      'offline verification must disable target-specific side-effects caching'
    )
    assert.equal(bootstrapCalls[1].args.includes('--side-effects-cache-readonly'), false)
    assert.equal(
      bootstrapCalls[0].args.includes('--side-effects-cache=false'),
      false,
      'online fetch must not inherit the install-only side-effects flag'
    )
    assert.equal(
      bootstrapCalls[1].args[bootstrapCalls[1].args.indexOf('--store-dir') + 1],
      storeOnline.storePath,
      'offline replay must read the verified content-addressed store directly'
    )

    const refreshedStore = acquisition.verifyPnpmStore({
      bootstrapDriver(invocation) {
        const storeIndex = invocation.args.indexOf('--store-dir')
        const storePath = invocation.args[storeIndex + 1]
        fs.mkdirSync(storePath, { recursive: true })
        writeFixture(storePath, 'fixture-integrity.json', '{"verified":true}\n')
        writeFixture(storePath, 'target-architectures.json', '{"darwin-x64":true}\n')
        return { exitCode: 0, stderr: '', stdout: '' }
      },
      cacheRoot,
      mode: 'online',
      repositoryRoot: importRepository,
      sourceLock: online.proposedPatchingLock
    })
    assert.equal(refreshedStore.storePath, storeOnline.storePath)
    assert.equal(refreshedStore.receipt.files, storeOnline.receipt.files + 1)
    assert.equal(
      fs.existsSync(path.join(refreshedStore.storePath, 'target-architectures.json')),
      true
    )

    const integrityFixturePath = path.join(storeOnline.storePath, 'fixture-integrity.json')
    const integrityFixtureBytes = fs.readFileSync(integrityFixturePath)
    try {
      assert.throws(
        () =>
          acquisition.verifyPnpmStore({
            bootstrapDriver(invocation) {
              const storeIndex = invocation.args.indexOf('--store-dir')
              fs.appendFileSync(
                path.join(invocation.args[storeIndex + 1], 'fixture-integrity.json'),
                '{"tampered":true}\n'
              )
              return { exitCode: 0, stderr: '', stdout: '' }
            },
            cacheRoot,
            mode: 'offline',
            repositoryRoot: importRepository,
            sourceLock: online.proposedPatchingLock
          }),
        expectCode('PNPM_STORE_DIGEST_MISMATCH')
      )
    } finally {
      fs.writeFileSync(integrityFixturePath, integrityFixtureBytes)
    }

    let offlineMissInvoked = false
    assert.throws(
      () =>
        acquisition.verifyPnpmStore({
          bootstrapDriver() {
            offlineMissInvoked = true
            return { exitCode: 0, stderr: '', stdout: '' }
          },
          cacheRoot: path.join(fixture.root, 'missing-store-cache'),
          mode: 'offline',
          repositoryRoot: importRepository,
          sourceLock: online.proposedPatchingLock
        }),
      expectCode('PNPM_STORE_CACHE_MISS')
    )
    assert.equal(offlineMissInvoked, false)
  } finally {
    fs.rmSync(fixture.root, { force: true, recursive: true })
  }
})

test('promotes only the fixed successor lock to an offline predecessor-backed store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)
  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochTwoLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_TWO_SOURCE_LOCK_PATH), 'utf8')
  )
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochTwoLock)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_TWO_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_TWO_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    }
  )
  for (const argv of [
    [
      '--source-lock=vendor/paperclip/source-locks/epoch-1.json',
      '--promote-predecessor-store',
      '--offline'
    ],
    [`--source-lock=${EPOCH_TWO_SOURCE_LOCK_PATH}`, '--promote-predecessor-store', '--online'],
    ['--promote-predecessor-store', `--source-lock=${EPOCH_TWO_SOURCE_LOCK_PATH}`, '--offline']
  ]) {
    assert.throws(() => acquisition.parseArguments(argv), expectCode('INVALID_ARGUMENTS'))
  }

  assert.equal(
    typeof acquisition.promotePredecessorPnpmStore,
    'function',
    'successor-store promotion API is not implemented'
  )

  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-'))
  const promotionInput = (cacheRoot, override = {}) => ({
    cacheRoot,
    repositoryRoot,
    sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH,
    ...override
  })
  const createPromotedCache = (name) => {
    const cacheRoot = path.join(fixtureRoot, name)
    const predecessor = seedPredecessorStore({
      cacheRoot,
      sourceLockDigest: predecessorSourceLockDigest
    })
    const report = acquisition.promotePredecessorPnpmStore(promotionInput(cacheRoot))
    const storePath = path.join(cacheRoot, 'pnpm-store', sourceLockDigest, 'store')
    return { cacheRoot, predecessor, report, storePath, v3Path: path.join(storePath, 'v3') }
  }

  try {
    const promoted = createPromotedCache('valid')
    const expectedLinkTarget = path.relative(promoted.storePath, promoted.predecessor.v3Path)
    const receipt = JSON.parse(
      fs.readFileSync(path.join(promoted.storePath, STORE_RECEIPT), 'utf8')
    )
    assert.equal(fs.lstatSync(promoted.storePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promoted.storePath).isSymbolicLink(), false)
    assert.deepEqual(fs.readdirSync(promoted.storePath).sort(compareCodePoints), [
      STORE_RECEIPT,
      'v3'
    ])
    assert.equal(fs.lstatSync(promoted.v3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promoted.v3Path)), false)
    assert.equal(fs.readlinkSync(promoted.v3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promoted.v3Path), fs.realpathSync(promoted.predecessor.v3Path))
    assert.deepEqual(receipt, {
      contentDigest: promoted.predecessor.contents.digest,
      files: promoted.predecessor.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(promoted.report.verification, {
      after: promoted.predecessor.contents,
      before: promoted.predecessor.contents
    })
    assert.equal(promoted.report.status, 'pass')
    assert.equal(promoted.report.mode, 'offline')
    assert.equal(promoted.report.sourceLockDigest, sourceLockDigest)
    assert.equal(promoted.report.predecessorSourceLockDigest, predecessorSourceLockDigest)

    const repeated = acquisition.promotePredecessorPnpmStore(promotionInput(promoted.cacheRoot))
    assert.deepEqual(repeated.receipt, receipt, 'an exact existing alias must be idempotent')

    const invalidPathCache = path.join(fixtureRoot, 'invalid-path')
    seedPredecessorStore({
      cacheRoot: invalidPathCache,
      sourceLockDigest: predecessorSourceLockDigest
    })
    assert.throws(
      () =>
        acquisition.promotePredecessorPnpmStore(
          promotionInput(invalidPathCache, {
            sourceLockPath: 'vendor/paperclip/source-locks/epoch-1.json'
          })
        ),
      expectCode('INVALID_ARGUMENTS')
    )

    const wrongLockRepository = path.join(fixtureRoot, 'wrong-lock-repository')
    writeFixture(
      wrongLockRepository,
      'vendor/paperclip/source-locks/epoch-1.json',
      fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'))
    )
    writeFixture(
      wrongLockRepository,
      EPOCH_TWO_SOURCE_LOCK_PATH,
      `${JSON.stringify({
        ...epochTwoLock,
        predecessor: { ...epochTwoLock.predecessor, sha256: '0'.repeat(64) }
      })}\n`
    )
    assert.throws(
      () =>
        acquisition.promotePredecessorPnpmStore({
          cacheRoot: path.join(fixtureRoot, 'wrong-lock-cache'),
          repositoryRoot: wrongLockRepository,
          sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
        }),
      expectCode('INVALID_SOURCE_LOCK')
    )

    const wrongReceiptCache = path.join(fixtureRoot, 'wrong-receipt')
    const wrongReceiptStore = seedPredecessorStore({
      cacheRoot: wrongReceiptCache,
      sourceLockDigest: predecessorSourceLockDigest
    })
    writeFixture(
      wrongReceiptStore.storePath,
      STORE_RECEIPT,
      `${JSON.stringify({
        ...wrongReceiptStore.receipt,
        sourceLockDigest: '0'.repeat(64)
      })}\n`
    )
    assert.throws(
      () => acquisition.promotePredecessorPnpmStore(promotionInput(wrongReceiptCache)),
      expectCode('PNPM_STORE_CACHE_MISS')
    )

    const driftedCache = path.join(fixtureRoot, 'drifted')
    const driftedStore = seedPredecessorStore({
      cacheRoot: driftedCache,
      sourceLockDigest: predecessorSourceLockDigest
    })
    fs.appendFileSync(path.join(driftedStore.v3Path, 'files/00/first.json'), '{"drift":true}\n')
    assert.throws(
      () => acquisition.promotePredecessorPnpmStore(promotionInput(driftedCache)),
      expectCode('PNPM_STORE_DIGEST_MISMATCH')
    )

    const nestedLinkCache = path.join(fixtureRoot, 'nested-link')
    const nestedLinkStore = seedPredecessorStore({
      cacheRoot: nestedLinkCache,
      sourceLockDigest: predecessorSourceLockDigest
    })
    fs.symlinkSync('../first.json', path.join(nestedLinkStore.v3Path, 'files/00/extra-link.json'))
    assert.throws(
      () => acquisition.promotePredecessorPnpmStore(promotionInput(nestedLinkCache)),
      expectCode('PNPM_STORE_INVALID')
    )

    const collisionCache = path.join(fixtureRoot, 'collision')
    seedPredecessorStore({
      cacheRoot: collisionCache,
      sourceLockDigest: predecessorSourceLockDigest
    })
    writeFixture(
      path.join(collisionCache, 'pnpm-store', sourceLockDigest, 'store'),
      'collision.txt',
      'occupied\n'
    )
    assert.throws(
      () => acquisition.promotePredecessorPnpmStore(promotionInput(collisionCache)),
      expectCode('PNPM_STORE_COLLISION')
    )

    for (const [name, replaceTarget] of [
      ['absolute-link', ({ predecessor }) => predecessor.v3Path],
      ['escaping-link', () => '../../../../outside-v3'],
      [
        'swapped-link',
        ({ cacheRoot, predecessor }) => {
          const swapped = path.join(cacheRoot, 'pnpm-store', 'f'.repeat(64), 'store/v3')
          fs.cpSync(predecessor.v3Path, swapped, { recursive: true })
          return path.relative(path.dirname(path.join(cacheRoot, 'placeholder')), swapped)
        }
      ]
    ]) {
      const candidate = createPromotedCache(name)
      fs.unlinkSync(candidate.v3Path)
      let replacement = replaceTarget(candidate)
      if (name === 'swapped-link') {
        const swapped = path.join(candidate.cacheRoot, 'pnpm-store', 'f'.repeat(64), 'store/v3')
        replacement = path.relative(candidate.storePath, swapped)
      }
      if (name === 'escaping-link') {
        const escaped = path.resolve(candidate.storePath, replacement)
        writeFixture(escaped, 'files/copied.json', '{"escaped":true}\n')
      }
      fs.symlinkSync(replacement, candidate.v3Path)
      assert.throws(
        () => acquisition.promotePredecessorPnpmStore(promotionInput(candidate.cacheRoot)),
        expectCode('PNPM_STORE_INVALID'),
        `${name} must fail closed`
      )
    }

    const extraLink = createPromotedCache('extra-link')
    fs.symlinkSync('v3', path.join(extraLink.storePath, 'unexpected-link'))
    assert.throws(
      () => acquisition.promotePredecessorPnpmStore(promotionInput(extraLink.cacheRoot)),
      expectCode('PNPM_STORE_INVALID')
    )
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 3 only from the verified epoch-2 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_THREE_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_THREE_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-3.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochTwoLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_TWO_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochThreeLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_THREE_SOURCE_LOCK_PATH), 'utf8')
  )
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochTwoLock)
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochThreeLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-3-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    const predecessor = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    })
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessor.storePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedStorePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 4 only from the verified epoch-3 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FOUR_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FOUR_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-4.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochThreeLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_THREE_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochFourLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_FOUR_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochThreeLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochFourLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-4-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    })
    const predecessor = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    })
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessor.storePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedStorePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 5 only from the verified epoch-4 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FIVE_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_FIVE_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-5.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochFourLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_FOUR_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochFiveLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_FIVE_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochFourLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochFiveLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-5-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    })
    const predecessor = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
    })
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessor.storePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedStorePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 6 only from the verified epoch-5 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_SIX_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_SIX_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-6.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochFiveLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_FIVE_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochSixLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_SIX_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochFiveLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochSixLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-6-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
    })
    const predecessor = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
    })
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessor.storePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedStorePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 7 only from the verified epoch-6 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_SEVEN_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_SEVEN_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_SEVEN_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_SEVEN_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-7.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochSixLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_SIX_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochSevenLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_SEVEN_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochSixLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochSevenLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-7-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH
    })
    acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH
    })
    const predecessor = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH
    })
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_SEVEN_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessor.storePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedStorePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 8 only from the verified epoch-7 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_EIGHT_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_EIGHT_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_EIGHT_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_EIGHT_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-8.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochSevenLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_SEVEN_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochEightLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_EIGHT_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochSevenLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochEightLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-8-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    for (const sourceLockPath of [
      EPOCH_TWO_SOURCE_LOCK_PATH,
      EPOCH_THREE_SOURCE_LOCK_PATH,
      EPOCH_FOUR_SOURCE_LOCK_PATH,
      EPOCH_FIVE_SOURCE_LOCK_PATH,
      EPOCH_SIX_SOURCE_LOCK_PATH,
      EPOCH_SEVEN_SOURCE_LOCK_PATH
    ]) {
      acquisition.promotePredecessorPnpmStore({
        cacheRoot: fixtureRoot,
        repositoryRoot,
        sourceLockPath
      })
    }
    const predecessorStorePath = path.join(
      fixtureRoot,
      'pnpm-store',
      predecessorSourceLockDigest,
      'store'
    )
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_EIGHT_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessorStorePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedStorePath).isDirectory(), true)
    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 9 only from the verified epoch-8 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_NINE_SOURCE_LOCK_PATH}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: EPOCH_NINE_SOURCE_LOCK_PATH
    }
  )
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${EPOCH_NINE_SOURCE_LOCK_PATH}`,
      '--verify-pnpm-store',
      '--offline'
    ]),
    {
      action: 'verify-pnpm-store',
      mode: 'offline',
      sourceLockPath: EPOCH_NINE_SOURCE_LOCK_PATH
    }
  )
  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-028.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-9.json'
  ]) {
    assert.throws(
      () =>
        acquisition.parseArguments([
          `--source-lock=${sourceLockPath}`,
          '--promote-predecessor-store',
          '--offline'
        ]),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochEightLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_EIGHT_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochNineLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_NINE_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochEightLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochNineLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-9-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    for (const sourceLockPath of [
      EPOCH_TWO_SOURCE_LOCK_PATH,
      EPOCH_THREE_SOURCE_LOCK_PATH,
      EPOCH_FOUR_SOURCE_LOCK_PATH,
      EPOCH_FIVE_SOURCE_LOCK_PATH,
      EPOCH_SIX_SOURCE_LOCK_PATH,
      EPOCH_SEVEN_SOURCE_LOCK_PATH,
      EPOCH_EIGHT_SOURCE_LOCK_PATH
    ]) {
      acquisition.promotePredecessorPnpmStore({
        cacheRoot: fixtureRoot,
        repositoryRoot,
        sourceLockPath
      })
    }
    const predecessorStorePath = path.join(
      fixtureRoot,
      'pnpm-store',
      predecessorSourceLockDigest,
      'store'
    )
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_NINE_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessorStorePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})

test('promotes epoch 10 only from the verified epoch-9 predecessor store', async () => {
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)
  const epochOneLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-1.json'), 'utf8')
  )
  const epochNineLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_NINE_SOURCE_LOCK_PATH), 'utf8')
  )
  const epochTenLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, EPOCH_TEN_SOURCE_LOCK_PATH), 'utf8')
  )
  const rootSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochOneLock)
  const predecessorSourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochNineLock)
  const sourceLockDigest = sourceVerifier.canonicalSourceLockDigest(epochTenLock)
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-store-epoch-10-'))

  try {
    const rootStore = seedPredecessorStore({
      cacheRoot: fixtureRoot,
      sourceLockDigest: rootSourceLockDigest
    })
    for (const sourceLockPath of [
      EPOCH_TWO_SOURCE_LOCK_PATH,
      EPOCH_THREE_SOURCE_LOCK_PATH,
      EPOCH_FOUR_SOURCE_LOCK_PATH,
      EPOCH_FIVE_SOURCE_LOCK_PATH,
      EPOCH_SIX_SOURCE_LOCK_PATH,
      EPOCH_SEVEN_SOURCE_LOCK_PATH,
      EPOCH_EIGHT_SOURCE_LOCK_PATH,
      EPOCH_NINE_SOURCE_LOCK_PATH
    ]) {
      acquisition.promotePredecessorPnpmStore({
        cacheRoot: fixtureRoot,
        repositoryRoot,
        sourceLockPath
      })
    }
    const predecessorStorePath = path.join(
      fixtureRoot,
      'pnpm-store',
      predecessorSourceLockDigest,
      'store'
    )
    const report = acquisition.promotePredecessorPnpmStore({
      cacheRoot: fixtureRoot,
      repositoryRoot,
      sourceLockPath: EPOCH_TEN_SOURCE_LOCK_PATH
    })
    const promotedStorePath = path.join(fixtureRoot, 'pnpm-store', sourceLockDigest, 'store')
    const promotedV3Path = path.join(promotedStorePath, 'v3')
    const predecessorV3Path = path.join(predecessorStorePath, 'v3')
    const expectedLinkTarget = path.relative(promotedStorePath, predecessorV3Path)
    const receipt = JSON.parse(fs.readFileSync(path.join(promotedStorePath, STORE_RECEIPT), 'utf8'))

    assert.equal(fs.lstatSync(promotedV3Path).isSymbolicLink(), true)
    assert.equal(path.isAbsolute(fs.readlinkSync(promotedV3Path)), false)
    assert.equal(fs.readlinkSync(promotedV3Path), expectedLinkTarget)
    assert.equal(fs.realpathSync(promotedV3Path), fs.realpathSync(predecessorV3Path))
    assert.deepEqual(receipt, {
      contentDigest: rootStore.contents.digest,
      files: rootStore.contents.files,
      predecessorSourceLockDigest,
      schemaVersion: 2,
      sharedContentTarget: expectedLinkTarget,
      sourceLockDigest
    })
    assert.deepEqual(report.verification, {
      after: rootStore.contents,
      before: rootStore.contents
    })
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})
