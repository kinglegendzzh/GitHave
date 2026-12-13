import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const lockPath = path.join(repositoryRoot, 'config/electron-builder-toolchain.lock.json')

assert.equal(
  fs.existsSync(lockPath),
  true,
  'P7-06J must provide config/electron-builder-toolchain.lock.json'
)

const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
const packageLock = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package-lock.json')))
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const digestFile = (relativePath) =>
  sha256(fs.readFileSync(path.join(repositoryRoot, relativePath)))
const sorted = (values) => [...values].sort()

function exactKeys(value, expected, label) {
  assert.equal(value !== null && typeof value === 'object' && !Array.isArray(value), true)
  assert.deepEqual(sorted(Object.keys(value)), sorted(expected), `${label} must be closed`)
}

function validateClosedLock(candidate) {
  exactKeys(
    candidate,
    [
      'builderConfig',
      'invocationPolicy',
      'localMacAdhocSign',
      'lockSchemaVersion',
      'nodeVersionPolicy',
      'packageLock',
      'packages',
      'platformHelpers'
    ],
    'toolchain lock'
  )
  assert.equal(candidate.lockSchemaVersion, 1)
  assert.deepEqual(candidate.nodeVersionPolicy, { minimumMajor: 20 })
  exactKeys(candidate.packageLock, ['path', 'sha256'], 'package lock identity')
  exactKeys(candidate.builderConfig, ['path', 'sha256'], 'builder config identity')
  exactKeys(candidate.localMacAdhocSign, ['path', 'sha256'], 'local mac ad-hoc signer')
  assert.equal(candidate.localMacAdhocSign.path, 'scripts/paperclip/adhoc-mac-sign.cjs')
  assert.match(candidate.localMacAdhocSign.sha256, /^[a-f0-9]{64}$/u)
  exactKeys(
    candidate.invocationPolicy,
    [
      'allowGlobal',
      'allowNetwork',
      'allowNpx',
      'allowPathLookup',
      'allowPruneBeforePack',
      'builderModule',
      'nodeExecutable'
    ],
    'builder invocation policy'
  )
  assert.deepEqual(candidate.invocationPolicy, {
    allowGlobal: false,
    allowNetwork: false,
    allowNpx: false,
    allowPathLookup: false,
    allowPruneBeforePack: false,
    builderModule: 'node_modules/electron-builder/cli.js',
    nodeExecutable: 'process.execPath'
  })
  assert.equal(Array.isArray(candidate.packages), true)
  assert.equal(Array.isArray(candidate.platformHelpers), true)
  for (const entry of candidate.packages) {
    exactKeys(
      entry,
      ['entryPath', 'entrySha256', 'integrity', 'name', 'resolved', 'version'],
      `package ${entry.name}`
    )
    assert.match(
      entry.version,
      /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?$/u
    )
    assert.doesNotMatch(entry.version, /latest|[~^*x]/iu)
    assert.match(entry.resolved, /^https:\/\/[^/]+\/[^?]+\.tgz$/u)
    assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/u)
  }
  for (const entry of candidate.platformHelpers) {
    exactKeys(entry, ['path', 'sha256', 'size', 'target'], `helper ${entry.target}`)
    assert.match(entry.sha256, /^[a-f0-9]{64}$/u)
    assert.equal(Number.isSafeInteger(entry.size) && entry.size > 0, true)
  }
}

test('pins exact package metadata, entry bytes, and repository configuration', () => {
  validateClosedLock(lock)
  assert.deepEqual(lock.packageLock, {
    path: 'package-lock.json',
    sha256: digestFile('package-lock.json')
  })
  assert.deepEqual(lock.builderConfig, {
    path: 'electron-builder.yml',
    sha256: digestFile('electron-builder.yml')
  })
  assert.deepEqual(lock.localMacAdhocSign, {
    path: 'scripts/paperclip/adhoc-mac-sign.cjs',
    sha256: digestFile('scripts/paperclip/adhoc-mac-sign.cjs')
  })
  const localMacAdhocSign = fs.readFileSync(
    path.join(repositoryRoot, lock.localMacAdhocSign.path),
    'utf8'
  )
  assert.match(localMacAdhocSign, /\['--force', '--deep', '--sign', '-', '--timestamp=none'/u)
  assert.match(localMacAdhocSign, /\['--verify', '--deep', '--strict'/u)
  assert.doesNotMatch(localMacAdhocSign, /notary|hardened|Developer ID/iu)
  const builderConfig = fs.readFileSync(path.join(repositoryRoot, lock.builderConfig.path), 'utf8')
  assert.doesNotMatch(builderConfig, /^electronDownload:|^\s+mirror:\s*https?:/mu)

  const expectedPackages = {
    'app-builder-bin': null,
    electron: 'node_modules/electron/cli.js',
    'electron-builder': 'node_modules/electron-builder/cli.js'
  }
  assert.deepEqual(
    sorted(lock.packages.map((entry) => entry.name)),
    sorted(Object.keys(expectedPackages))
  )
  for (const entry of lock.packages) {
    exactKeys(
      entry,
      ['entryPath', 'entrySha256', 'integrity', 'name', 'resolved', 'version'],
      `package ${entry.name}`
    )
    const installed = packageLock.packages[`node_modules/${entry.name}`]
    assert.equal(entry.version, installed.version)
    assert.equal(entry.resolved, installed.resolved)
    assert.equal(entry.integrity, installed.integrity)
    assert.match(
      entry.version,
      /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?$/u
    )
    assert.doesNotMatch(entry.version, /latest|[~^*x]/iu)
    if (expectedPackages[entry.name] === null) {
      assert.equal(entry.entryPath, null)
      assert.equal(entry.entrySha256, null)
    } else {
      assert.equal(entry.entryPath, expectedPackages[entry.name])
      assert.equal(entry.entrySha256, digestFile(entry.entryPath))
    }
  }
})

test('pins the actual helper binary for every release target', () => {
  const expected = {
    'darwin-arm64': 'node_modules/app-builder-bin/mac/app-builder_arm64',
    'darwin-x64': 'node_modules/app-builder-bin/mac/app-builder_amd64',
    'linux-arm64': 'node_modules/app-builder-bin/linux/arm64/app-builder',
    'linux-x64': 'node_modules/app-builder-bin/linux/x64/app-builder',
    'win32-x64': 'node_modules/app-builder-bin/win/x64/app-builder.exe'
  }
  assert.deepEqual(
    sorted(lock.platformHelpers.map((entry) => entry.target)),
    sorted(Object.keys(expected))
  )
  for (const entry of lock.platformHelpers) {
    exactKeys(entry, ['path', 'sha256', 'size', 'target'], `helper ${entry.target}`)
    assert.equal(entry.path, expected[entry.target])
    const absolutePath = path.join(repositoryRoot, entry.path)
    const stat = fs.statSync(absolutePath)
    assert.equal(stat.isFile(), true)
    assert.equal(entry.size, stat.size)
    assert.equal(entry.sha256, digestFile(entry.path))
  }
})

test('rejects mutable or fallback toolchain declarations', () => {
  for (const mutate of [
    (candidate) => {
      candidate.packages[1].version = '^25.1.8'
    },
    (candidate) => {
      candidate.packages[1].version = 'latest'
    },
    (candidate) => {
      candidate.invocationPolicy.allowNpx = true
    },
    (candidate) => {
      candidate.invocationPolicy.allowNetwork = true
    },
    (candidate) => {
      candidate.invocationPolicy.allowGlobal = true
    },
    (candidate) => {
      candidate.invocationPolicy.allowPathLookup = true
    },
    (candidate) => {
      candidate.invocationPolicy.allowPruneBeforePack = true
    },
    (candidate) => {
      candidate.extra = true
    }
  ]) {
    const candidate = structuredClone(lock)
    mutate(candidate)
    assert.throws(() => validateClosedLock(candidate))
  }
})
