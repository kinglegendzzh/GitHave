import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-upstream.mjs')
const sourceVerifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')

const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const ACPX_KNOWN_FAILURE = 'unresolved:historical_acpx_epipe_exit'
const PASS_EXECUTION = { exitCode: 0, status: 'pass', unhandled: 0 }
const SUITE_BASELINES = {
  build: {
    acceptedExecutions: [PASS_EXECUTION],
    assertions: 0,
    collected: 0,
    knownFailure: null,
    policyStatus: 'pass'
  },
  'embedded-postgres': {
    acceptedExecutions: [PASS_EXECUTION],
    assertions: 21,
    collected: 21,
    knownFailure: null,
    policyStatus: 'pass'
  },
  'realtime-skill': {
    acceptedExecutions: [PASS_EXECUTION],
    assertions: 4,
    collected: 4,
    knownFailure: null,
    policyStatus: 'pass'
  },
  'claude-codex': {
    acceptedExecutions: [PASS_EXECUTION],
    assertions: 46,
    collected: 46,
    knownFailure: null,
    policyStatus: 'pass'
  },
  acpx: {
    acceptedExecutions: [PASS_EXECUTION, { exitCode: 1, status: 'partial', unhandled: 13 }],
    assertions: 109,
    collected: 109,
    knownFailure: ACPX_KNOWN_FAILURE,
    policyStatus: 'partial'
  }
}
const SUITE_FILES = {
  'embedded-postgres': ['packages/db/src/embedded-postgres.fixture.test.ts'],
  'realtime-skill': ['server/src/realtime-skill.fixture.test.ts'],
  'claude-codex': ['server/src/claude.fixture.test.ts', 'server/src/codex.fixture.test.ts'],
  acpx: ['packages/adapter-utils/src/acpx.fixture.test.ts']
}

function writeFixture(root, relativePath, contents) {
  const target = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents)
  return target
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function expectCode(code) {
  return (error) => error?.code === code
}

function createFixture(sourceVerifier) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-anchors-'))
  const upstreamRoot = path.join(root, 'vendor/paperclip/upstream')
  writeFixture(
    root,
    'vendor/paperclip/upstream/LICENSE',
    'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy.\n'
  )
  writeFixture(root, 'vendor/paperclip/upstream/package.json', '{"private":true}\n')
  writeFixture(root, 'vendor/paperclip/upstream/pnpm-lock.yaml', 'lockfileVersion: 9.0\n')
  const anchorFile = writeFixture(
    root,
    'vendor/paperclip/upstream/server/src/index.ts',
    'export function createPaperclipServer() { return true }\n'
  )
  for (const files of Object.values(SUITE_FILES)) {
    for (const file of files) {
      writeFixture(root, `vendor/paperclip/upstream/${file}`, `// ${file}\n`)
    }
  }
  const pristine = sourceVerifier.createPristineEvidence(upstreamRoot, {
    rootPath: 'vendor/paperclip/upstream'
  })
  const license = pristine.files.find(({ path: file }) => file === 'LICENSE')
  const sourceLock = {
    schemaVersion: 1,
    state: 'patching',
    source: {
      commit: PAPERCLIP_COMMIT,
      remote: 'https://github.com/paperclipai/paperclip.git',
      tree: PAPERCLIP_TREE
    },
    toolchain: { node: '>=20', pnpm: '9.15.4' },
    pristine,
    license: {
      path: 'vendor/paperclip/upstream/LICENSE',
      sha256: license.sha256,
      spdx: 'MIT'
    },
    patches: []
  }
  const suites = Object.entries(SUITE_BASELINES).map(([id, expected]) => {
    const testFiles = SUITE_FILES[id] ?? []
    return {
      cwd: '.',
      expected,
      id,
      pnpmArgv:
        id === 'build'
          ? ['run', 'build']
          : ['exec', 'vitest', 'run', ...testFiles, '--reporter=json'],
      resultFormat: id === 'build' ? 'build-exit-v1' : 'vitest-json-v1',
      testFiles
    }
  })
  const manifest = {
    schemaVersion: 1,
    source: {
      commit: PAPERCLIP_COMMIT,
      pristineDigest: pristine.digest,
      tree: PAPERCLIP_TREE
    },
    anchors: [
      {
        consumers: ['p1-sidecar'],
        id: 'server-entry',
        marker: { kind: 'literal', value: 'createPaperclipServer' },
        path: 'server/src/index.ts',
        sha256: sha256File(anchorFile)
      }
    ],
    suites
  }
  const storePath = path.join(root, '.cache/paperclip/verified-store')
  writeFixture(storePath, 'fixture-integrity.json', '{"verified":true}\n')
  return { anchorFile, manifest, root, sourceLock, storePath, upstreamRoot }
}

function vitestJson(assertions, unhandled = 0) {
  return `${JSON.stringify({
    numFailedTests: 0,
    numPassedTests: assertions,
    numPendingTests: 0,
    numTotalTests: assertions,
    success: unhandled === 0,
    unhandledErrors: Array.from({ length: unhandled }, (_, index) => ({
      message: `write EPIPE ${index + 1}`
    }))
  })}\n`
}

test('verifies locked source anchors and executes only five exact offline suites', async () => {
  assert.equal(fs.existsSync(verifierPath), true, 'missing scripts/paperclip/verify-upstream.mjs')
  const verifier = await import(pathToFileURL(verifierPath).href)
  const sourceVerifier = await import(pathToFileURL(sourceVerifierPath).href)

  assert.deepEqual(verifier.parseArguments(['--suite=build', '--offline']), {
    offline: true,
    suite: 'build'
  })
  for (const suite of Object.keys(SUITE_BASELINES)) {
    assert.deepEqual(verifier.parseArguments([`--suite=${suite}`, '--offline']), {
      offline: true,
      suite
    })
  }
  for (const argv of [
    [],
    ['--suite=build'],
    ['--offline', '--suite=build'],
    ['--suite=unknown', '--offline'],
    ['--suite=build', '--online'],
    ['--suite=build', '--offline', '--release']
  ]) {
    assert.throws(() => verifier.parseArguments(argv), expectCode('INVALID_ARGUMENTS'))
  }

  const fixture = createFixture(sourceVerifier)
  try {
    const validated = verifier.validateAnchorManifest({
      manifest: fixture.manifest,
      repositoryRoot: fixture.root,
      sourceLock: fixture.sourceLock
    })
    assert.deepEqual(
      validated.suites.map(({ id }) => id),
      ['build', 'embedded-postgres', 'realtime-skill', 'claude-codex', 'acpx']
    )
    assert.deepEqual(
      validated.anchors.map(({ id }) => id),
      ['server-entry']
    )

    for (const mutate of [
      (manifest) => {
        manifest.source.commit = '0'.repeat(40)
      },
      (manifest) => {
        manifest.source.tree = '0'.repeat(40)
      },
      (manifest) => {
        manifest.source.pristineDigest = '0'.repeat(64)
      }
    ]) {
      const manifest = clone(fixture.manifest)
      mutate(manifest)
      assert.throws(
        () =>
          verifier.validateAnchorManifest({
            manifest,
            repositoryRoot: fixture.root,
            sourceLock: fixture.sourceLock
          }),
        expectCode('MANIFEST_SOURCE_MISMATCH')
      )
    }

    const anchorDigestDrift = clone(fixture.manifest)
    anchorDigestDrift.anchors[0].sha256 = '0'.repeat(64)
    assert.throws(
      () =>
        verifier.validateAnchorManifest({
          manifest: anchorDigestDrift,
          repositoryRoot: fixture.root,
          sourceLock: fixture.sourceLock
        }),
      expectCode('ANCHOR_DIGEST_MISMATCH')
    )
    const anchorMarkerDrift = clone(fixture.manifest)
    anchorMarkerDrift.anchors[0].marker.value = 'missingServerSymbol'
    assert.throws(
      () =>
        verifier.validateAnchorManifest({
          manifest: anchorMarkerDrift,
          repositoryRoot: fixture.root,
          sourceLock: fixture.sourceLock
        }),
      expectCode('ANCHOR_MARKER_MISMATCH')
    )

    for (const mutate of [
      (manifest) => manifest.suites.pop(),
      (manifest) => manifest.suites.push(clone(manifest.suites[0])),
      (manifest) => {
        manifest.suites[1].pnpmArgv[3] = 'packages/db/src/*.test.ts'
      },
      (manifest) => {
        manifest.suites[2].testFiles = []
      },
      (manifest) => {
        manifest.suites[4].expected.policyStatus = 'pass'
      },
      (manifest) => {
        manifest.suites[4].expected.acceptedExecutions[1].unhandled = 0
      },
      (manifest) => {
        manifest.suites[4].expected.knownFailure = null
      },
      (manifest) => {
        manifest.extraSuiteAuthority = true
      }
    ]) {
      const manifest = clone(fixture.manifest)
      mutate(manifest)
      assert.throws(
        () =>
          verifier.validateAnchorManifest({
            manifest,
            repositoryRoot: fixture.root,
            sourceLock: fixture.sourceLock
          }),
        expectCode('INVALID_ANCHOR_MANIFEST')
      )
    }

    const before = sourceVerifier.createPristineEvidence(fixture.upstreamRoot, {
      rootPath: 'vendor/paperclip/upstream'
    })
    const calls = []
    const bootstrapDriver = (invocation) => {
      calls.push(invocation)
      if (calls.length === 1) return { exitCode: 0, stderr: '', stdout: '' }
      return { exitCode: 0, stderr: '', stdout: vitestJson(4) }
    }
    const realtime = verifier.runLockedSuite({
      bootstrapDriver,
      manifest: fixture.manifest,
      repositoryRoot: fixture.root,
      sourceLock: fixture.sourceLock,
      suite: 'realtime-skill',
      verifiedStorePath: fixture.storePath
    })
    assert.deepEqual(realtime, {
      argv: fixture.manifest.suites[2].pnpmArgv,
      assertions: 4,
      collected: 4,
      executionStatus: 'pass',
      exitCode: 0,
      knownFailure: null,
      status: 'pass',
      suite: 'realtime-skill',
      unhandled: 0
    })
    assert.equal(calls.length, 2)
    for (const call of calls) {
      assert.equal(call.command, process.execPath)
      assert.deepEqual(call.options, {
        cwd: fixture.root,
        encoding: 'utf8',
        shell: false
      })
      assert.equal(call.args[0], path.join(fixture.root, 'scripts/paperclip/bootstrap-pnpm.mjs'))
      assert.equal(call.args[1], '--mode=offline')
      assert.equal(call.args[2], '--')
    }
    assert.equal(calls[0].args.includes('install'), true)
    assert.equal(calls[0].args.includes('--offline'), true)
    assert.equal(calls[0].args.includes('--frozen-lockfile'), true)
    assert.deepEqual(
      calls[1].args.slice(-fixture.manifest.suites[2].pnpmArgv.length),
      fixture.manifest.suites[2].pnpmArgv
    )
    const temporarySource = calls[0].args[calls[0].args.indexOf('--dir') + 1]
    assert.equal(fs.existsSync(path.dirname(temporarySource)), false)
    assert.deepEqual(
      sourceVerifier.createPristineEvidence(fixture.upstreamRoot, {
        rootPath: 'vendor/paperclip/upstream'
      }),
      before
    )

    let acpxCalls = 0
    const acpx = verifier.runLockedSuite({
      bootstrapDriver() {
        acpxCalls += 1
        if (acpxCalls === 1) return { exitCode: 0, stderr: '', stdout: '' }
        return { exitCode: 1, stderr: '13 unhandled EPIPE\n', stdout: vitestJson(109, 13) }
      },
      manifest: fixture.manifest,
      repositoryRoot: fixture.root,
      sourceLock: fixture.sourceLock,
      suite: 'acpx',
      verifiedStorePath: fixture.storePath
    })
    assert.deepEqual(acpx, {
      argv: fixture.manifest.suites[4].pnpmArgv,
      assertions: 109,
      collected: 109,
      executionStatus: 'partial',
      exitCode: 1,
      knownFailure: ACPX_KNOWN_FAILURE,
      status: 'partial',
      suite: 'acpx',
      unhandled: 13
    })

    let currentAcpxCalls = 0
    const currentAcpx = verifier.runLockedSuite({
      bootstrapDriver() {
        currentAcpxCalls += 1
        if (currentAcpxCalls === 1) return { exitCode: 0, stderr: '', stdout: '' }
        return { exitCode: 0, stderr: '', stdout: vitestJson(109) }
      },
      manifest: fixture.manifest,
      repositoryRoot: fixture.root,
      sourceLock: fixture.sourceLock,
      suite: 'acpx',
      verifiedStorePath: fixture.storePath
    })
    assert.deepEqual(currentAcpx, {
      argv: fixture.manifest.suites[4].pnpmArgv,
      assertions: 109,
      collected: 109,
      executionStatus: 'pass',
      exitCode: 0,
      knownFailure: ACPX_KNOWN_FAILURE,
      status: 'partial',
      suite: 'acpx',
      unhandled: 0
    })

    let mismatchCalls = 0
    assert.throws(
      () =>
        verifier.runLockedSuite({
          bootstrapDriver() {
            mismatchCalls += 1
            if (mismatchCalls === 1) return { exitCode: 0, stderr: '', stdout: '' }
            return { exitCode: 0, stderr: '', stdout: vitestJson(3) }
          },
          manifest: fixture.manifest,
          repositoryRoot: fixture.root,
          sourceLock: fixture.sourceLock,
          suite: 'realtime-skill',
          verifiedStorePath: fixture.storePath
        }),
      expectCode('UPSTREAM_SUITE_POLICY_MISMATCH')
    )
  } finally {
    fs.rmSync(fixture.root, { force: true, recursive: true })
  }
})
