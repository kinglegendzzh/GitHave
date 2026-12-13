import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')

const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const PAPERCLIP_REMOTE = 'https://github.com/paperclipai/paperclip.git'
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const REQUIRED_PATCHES = [
  '0001-embedded-policy.patch',
  '0002-embedded-guard.patch',
  '0003-ui-embed-entry.patch',
  '0004-ui-host-adapters.patch',
  '0005-board-chat-policy.patch',
  '0006-executable-plugin-policy.patch',
  '0007-no-auto-workspace-triggers.patch'
]

test('preserves locked Paperclip source and patch bytes through Git filters', () => {
  const files = [
    'vendor/paperclip/upstream/adapter-plugin.md',
    'vendor/paperclip/patches/0001-embedded-policy.patch'
  ]
  const result = spawnSync(
    'git',
    ['check-attr', '-z', 'text', 'whitespace', '--', ...files],
    { cwd: repositoryRoot, encoding: 'utf8', shell: false }
  )
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const fields = result.stdout.split('\0')
  if (fields.at(-1) === '') fields.pop()
  assert.deepEqual(
    fields,
    files.flatMap((file) => [file, 'text', 'unset', file, 'whitespace', 'unset'])
  )
})

function writeFixture(root, relativePath, contents) {
  const target = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents)
  return target
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
}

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

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function expectCode(code) {
  return (error) => error?.code === code
}

function createFixture(createPristineEvidence) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-source-lock-'))
  const pristineRoot = path.join(root, 'vendor/paperclip/upstream')
  writeFixture(
    root,
    'vendor/paperclip/upstream/LICENSE',
    'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy.\n'
  )
  writeFixture(
    root,
    'vendor/paperclip/upstream/package.json',
    '{"name":"paperclip-fixture","license":"MIT"}\n'
  )
  writeFixture(root, 'vendor/paperclip/upstream/src/index.ts', 'export const core = true\n')

  const patchFiles = new Map()
  for (const [index, basename] of REQUIRED_PATCHES.entries()) {
    const file = writeFixture(
      root,
      `vendor/paperclip/patches/${basename}`,
      `fixture patch ${index + 1}: ${basename}\n`
    )
    patchFiles.set(basename, file)
  }

  const anchorManifest = {
    schemaVersion: 1,
    sourceTree: PAPERCLIP_TREE,
    anchors: [],
    suites: []
  }
  const operationCatalog = {
    catalogVersion: 1,
    protocolVersion: 1,
    sourceTree: PAPERCLIP_TREE,
    operations: [],
    disabled: []
  }
  const noPatchEvidence = {
    schemaVersion: 1,
    patch: '0008-skill-import-copy.patch',
    status: 'not-required'
  }
  const anchorPath = writeFixture(
    root,
    'vendor/paperclip/paperclip.anchor-manifest.json',
    `${JSON.stringify(anchorManifest)}\n`
  )
  writeFixture(
    root,
    'config/paperclip-transport-operations.json',
    `${JSON.stringify(operationCatalog)}\n`
  )
  const noPatchPath = writeFixture(
    root,
    'specs/010-paperclip-agent-workspace/evidence/p0-skill-import-no-patch.json',
    `${JSON.stringify(noPatchEvidence)}\n`
  )

  const pristine = createPristineEvidence(pristineRoot, {
    rootPath: 'vendor/paperclip/upstream'
  })
  const common = {
    schemaVersion: 1,
    state: 'acquiring',
    source: {
      remote: PAPERCLIP_REMOTE,
      commit: PAPERCLIP_COMMIT,
      tree: PAPERCLIP_TREE
    },
    toolchain: {
      node: '>=20',
      pnpm: '9.15.4'
    },
    pristine,
    license: {
      path: 'vendor/paperclip/upstream/LICENSE',
      sha256: sha256File(path.join(pristineRoot, 'LICENSE')),
      spdx: 'MIT'
    }
  }
  const patchRecords = REQUIRED_PATCHES.map((basename) => ({
    file: `vendor/paperclip/patches/${basename}`,
    sha256: sha256File(patchFiles.get(basename))
  }))
  const patching = {
    ...clone(common),
    state: 'patching',
    patches: patchRecords.slice(0, 2)
  }
  const complete = {
    ...clone(common),
    state: 'complete',
    patches: patchRecords,
    anchorManifest: {
      path: 'vendor/paperclip/paperclip.anchor-manifest.json',
      sha256: sha256File(anchorPath)
    },
    operationCatalog: {
      canonicalSha256: sha256Bytes(`${canonicalJson(operationCatalog)}\n`),
      catalogVersion: 1,
      coverageEvidenceDigest: sha256Bytes('fixture-operation-coverage-v1'),
      path: 'config/paperclip-transport-operations.json'
    },
    coreExecutablePlugins: [],
    skillImport: {
      evidencePath: 'specs/010-paperclip-agent-workspace/evidence/p0-skill-import-no-patch.json',
      evidenceSha256: sha256File(noPatchPath),
      mode: 'no-patch',
      patch: '0008-skill-import-copy.patch'
    }
  }

  return { common, complete, patching, patchFiles, pristineRoot, root }
}

test('validates immutable Paperclip source bytes and the acquiring to complete lock states', async () => {
  assert.equal(
    fs.existsSync(verifierPath),
    true,
    'missing scripts/paperclip/verify-source-lock.mjs'
  )
  const verifier = await import(pathToFileURL(verifierPath).href)

  assert.deepEqual(verifier.parseArguments([]), { mode: 'default', through: null })
  assert.deepEqual(verifier.parseArguments(['--mode=acquisition']), {
    mode: 'acquisition',
    through: null
  })
  assert.deepEqual(
    verifier.parseArguments(['--mode=patch-prefix', '--through=0002-embedded-guard.patch']),
    { mode: 'patch-prefix', through: '0002-embedded-guard.patch' }
  )
  assert.deepEqual(verifier.parseArguments(['--mode=release']), {
    mode: 'release',
    through: null
  })
  for (const argv of [
    ['--mode=patch-prefix'],
    ['--through=0001-embedded-policy.patch'],
    ['--mode=release', '--through=0007-no-auto-workspace-triggers.patch'],
    ['--mode=acquisition', '--mode=release'],
    ['--mode=latest'],
    ['--unknown']
  ]) {
    assert.throws(() => verifier.parseArguments(argv), expectCode('INVALID_ARGUMENTS'))
  }

  const fixture = createFixture(verifier.createPristineEvidence)
  try {
    assert.match(fixture.common.pristine.digest, SHA256_PATTERN)
    assert.match(fixture.common.pristine.fileManifestSha256, SHA256_PATTERN)
    assert.deepEqual(
      fixture.common.pristine.files.map(({ path: file }) => file),
      ['LICENSE', 'package.json', 'src/index.ts']
    )

    for (const lock of [fixture.common, fixture.patching, fixture.complete]) {
      const report = verifier.validateSourceLock({
        lock,
        mode: 'acquisition',
        repositoryRoot: fixture.root,
        through: null
      })
      assert.equal(report.status, 'pass')
      assert.equal(report.mode, 'acquisition')
      assert.equal(report.pristine.digest, fixture.common.pristine.digest)
    }

    const prefixReport = verifier.validateSourceLock({
      lock: fixture.patching,
      mode: 'patch-prefix',
      repositoryRoot: fixture.root,
      through: '0002-embedded-guard.patch'
    })
    assert.deepEqual(
      prefixReport.patches.map(({ file }) => path.posix.basename(file)),
      REQUIRED_PATCHES.slice(0, 2)
    )
    assert.equal(prefixReport.status, 'pass')

    const executablePluginPrefix = clone(fixture.complete)
    executablePluginPrefix.state = 'patching'
    executablePluginPrefix.patches = executablePluginPrefix.patches.slice(0, 6)
    delete executablePluginPrefix.anchorManifest
    delete executablePluginPrefix.operationCatalog
    delete executablePluginPrefix.skillImport
    const executablePluginPrefixReport = verifier.validateSourceLock({
      lock: executablePluginPrefix,
      mode: 'patch-prefix',
      repositoryRoot: fixture.root,
      through: '0006-executable-plugin-policy.patch'
    })
    assert.deepEqual(executablePluginPrefixReport.coreExecutablePlugins, [])

    const catalogBoundPrefix = clone(executablePluginPrefix)
    catalogBoundPrefix.operationCatalog = clone(fixture.complete.operationCatalog)
    const catalogBoundPrefixReport = verifier.validateSourceLock({
      lock: catalogBoundPrefix,
      mode: 'patch-prefix',
      repositoryRoot: fixture.root,
      through: '0006-executable-plugin-policy.patch'
    })
    assert.deepEqual(catalogBoundPrefixReport.operationCatalog, fixture.complete.operationCatalog)

    for (const invalidBinding of [
      { ...fixture.complete.operationCatalog, coverageEvidenceDigest: 'not-a-digest' },
      { ...fixture.complete.operationCatalog, coverageEvidencePath: 'legacy-evidence.json' },
      { ...fixture.complete.operationCatalog, extra: true }
    ]) {
      const invalidPrefix = clone(executablePluginPrefix)
      invalidPrefix.operationCatalog = invalidBinding
      assert.throws(
        () =>
          verifier.validateSourceLock({
            lock: invalidPrefix,
            mode: 'patch-prefix',
            repositoryRoot: fixture.root,
            through: '0006-executable-plugin-policy.patch'
          }),
        expectCode('INVALID_SOURCE_LOCK')
      )
    }

    const catalogPath = path.join(fixture.root, fixture.complete.operationCatalog.path)
    const catalogBytes = fs.readFileSync(catalogPath)
    fs.writeFileSync(catalogPath, '{"catalogVersion":2}\n')
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: catalogBoundPrefix,
          mode: 'patch-prefix',
          repositoryRoot: fixture.root,
          through: '0006-executable-plugin-policy.patch'
        }),
      expectCode('SOURCE_LOCK_CATALOG_MISMATCH')
    )
    fs.writeFileSync(catalogPath, catalogBytes)

    const earlyExecutablePluginAllowlist = clone(fixture.patching)
    earlyExecutablePluginAllowlist.coreExecutablePlugins = []
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: earlyExecutablePluginAllowlist,
          mode: 'patch-prefix',
          repositoryRoot: fixture.root,
          through: '0002-embedded-guard.patch'
        }),
      expectCode('INVALID_SOURCE_LOCK')
    )

    const missingExecutablePluginAllowlist = clone(executablePluginPrefix)
    delete missingExecutablePluginAllowlist.coreExecutablePlugins
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: missingExecutablePluginAllowlist,
          mode: 'patch-prefix',
          repositoryRoot: fixture.root,
          through: '0006-executable-plugin-policy.patch'
        }),
      expectCode('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST')
    )

    const unsafeExecutablePluginAllowlist = clone(executablePluginPrefix)
    unsafeExecutablePluginAllowlist.coreExecutablePlugins = [
      {
        executionSurface: 'ui',
        id: 'runtime-anything',
        version: '1.0.0'
      }
    ]
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: unsafeExecutablePluginAllowlist,
          mode: 'patch-prefix',
          repositoryRoot: fixture.root,
          through: '0006-executable-plugin-policy.patch'
        }),
      expectCode('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST')
    )

    for (const mode of ['default', 'release']) {
      const report = verifier.validateSourceLock({
        lock: fixture.complete,
        mode,
        repositoryRoot: fixture.root,
        through: null
      })
      assert.equal(report.status, 'pass')
      assert.equal(report.state, 'complete')
      assert.equal(report.patches.length, 7)
      assert.deepEqual(report.coreExecutablePlugins, [])
    }

    for (const lock of [fixture.common, fixture.patching]) {
      for (const mode of ['default', 'release']) {
        assert.throws(
          () =>
            verifier.validateSourceLock({
              lock,
              mode,
              repositoryRoot: fixture.root,
              through: null
            }),
          expectCode('SOURCE_LOCK_INCOMPLETE')
        )
      }
    }
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: fixture.common,
          mode: 'patch-prefix',
          repositoryRoot: fixture.root,
          through: '0001-embedded-policy.patch'
        }),
      expectCode('SOURCE_LOCK_INCOMPLETE')
    )
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: fixture.patching,
          mode: 'patch-prefix',
          repositoryRoot: fixture.root,
          through: '0001-embedded-policy.patch'
        }),
      expectCode('PATCH_PREFIX_MISMATCH')
    )

    const corruptPatch = fixture.patchFiles.get('0001-embedded-policy.patch')
    fs.appendFileSync(corruptPatch, 'drift\n')
    assert.equal(
      verifier.validateSourceLock({
        lock: fixture.complete,
        mode: 'acquisition',
        repositoryRoot: fixture.root,
        through: null
      }).status,
      'pass'
    )
    for (const [mode, through] of [
      ['patch-prefix', '0007-no-auto-workspace-triggers.patch'],
      ['release', null]
    ]) {
      assert.throws(
        () =>
          verifier.validateSourceLock({
            lock: fixture.complete,
            mode,
            repositoryRoot: fixture.root,
            through
          }),
        expectCode('PATCH_DIGEST_MISMATCH')
      )
    }
    fs.writeFileSync(corruptPatch, 'fixture patch 1: 0001-embedded-policy.patch\n')

    const mutableSources = [
      { key: 'remote', value: `${PAPERCLIP_REMOTE}#main` },
      { key: 'commit', value: 'main' },
      { key: 'commit', value: 'latest' },
      { key: 'commit', value: 'v1.2.3' },
      { key: 'tree', value: PAPERCLIP_TREE.slice(0, -1) }
    ]
    for (const mutation of mutableSources) {
      const lock = clone(fixture.common)
      lock.source[mutation.key] = mutation.value
      assert.throws(
        () =>
          verifier.validateSourceLock({
            lock,
            mode: 'acquisition',
            repositoryRoot: fixture.root,
            through: null
          }),
        expectCode('INVALID_SOURCE_IDENTITY')
      )
    }

    for (const mutate of [
      (lock) => {
        lock.state = 'unknown'
      },
      (lock) => {
        lock.state = 'complete'
      },
      (lock) => {
        delete lock.license
      },
      (lock) => {
        lock.toolchain.pnpm = 'latest'
      },
      (lock) => {
        lock.toolchain.node = '>=18'
      },
      (lock) => {
        lock.extraAuthority = true
      }
    ]) {
      const lock = clone(fixture.common)
      mutate(lock)
      assert.throws(
        () =>
          verifier.validateSourceLock({
            lock,
            mode: 'acquisition',
            repositoryRoot: fixture.root,
            through: null
          }),
        expectCode('INVALID_SOURCE_LOCK')
      )
    }

    for (const mutate of [
      (lock) => lock.patches.push(clone(lock.patches[0])),
      (lock) => {
        lock.patches[1].file = 'vendor/paperclip/patches/0003-ui-embed-entry.patch'
      },
      (lock) => lock.patches.reverse(),
      (lock) => {
        lock.patches[0].sha256 = '0'.repeat(64)
      },
      (lock) => {
        lock.patches[0].file = 'vendor/paperclip/patches/0009-hand-lease-fencing.patch'
      }
    ]) {
      const lock = clone(fixture.patching)
      mutate(lock)
      assert.throws(
        () =>
          verifier.validateSourceLock({
            lock,
            mode: 'patch-prefix',
            repositoryRoot: fixture.root,
            through: path.posix.basename(lock.patches.at(-1).file)
          }),
        (error) => error?.code === 'INVALID_PATCH_PREFIX' || error?.code === 'PATCH_DIGEST_MISMATCH'
      )
    }

    const pluginLock = clone(fixture.complete)
    pluginLock.coreExecutablePlugins = [
      {
        executionSurface: 'ui',
        id: 'runtime-anything',
        version: '1.0.0'
      }
    ]
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: pluginLock,
          mode: 'release',
          repositoryRoot: fixture.root,
          through: null
        }),
      expectCode('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST')
    )

    fs.appendFileSync(path.join(fixture.pristineRoot, 'src/index.ts'), '// drift\n')
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: fixture.complete,
          mode: 'acquisition',
          repositoryRoot: fixture.root,
          through: null
        }),
      expectCode('PRISTINE_DIGEST_MISMATCH')
    )
  } finally {
    fs.rmSync(fixture.root, { force: true, recursive: true })
  }
})
