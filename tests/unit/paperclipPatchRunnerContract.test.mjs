import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const acquisitionPath = path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs')
const buildNetworkGuardPath = path.join(repositoryRoot, 'scripts/paperclip/deny-build-network.mjs')
const runnerPath = path.join(repositoryRoot, 'scripts/paperclip/test-patches.mjs')

function writeFixture(root, relativePath, contents) {
  const target = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents, 'utf8')
  return target
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function digestFixtureTree(root) {
  const records = []

  function visit(directory, prefix = '') {
    const entries = fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => compareCodePoints(left.name, right.name))
    for (const entry of entries) {
      const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(absolutePath, relativePath)
        continue
      }
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(absolutePath)
        const resolvedTarget = path.resolve(path.dirname(absolutePath), target)
        assert.equal(
          resolvedTarget === root || resolvedTarget.startsWith(`${root}${path.sep}`),
          true,
          `escaping pristine fixture symlink: ${relativePath}`
        )
        records.push({ path: relativePath, target, type: 'symlink' })
        continue
      }
      assert.equal(entry.isFile(), true, `unsupported pristine fixture entry: ${relativePath}`)
      const bytes = fs.readFileSync(absolutePath)
      const stats = fs.lstatSync(absolutePath)
      records.push({
        bytes,
        executable: (stats.mode & 0o111) !== 0,
        path: relativePath,
        type: 'file'
      })
    }
  }

  visit(root)
  const digest = crypto.createHash('sha256')
  for (const record of records.sort((left, right) => compareCodePoints(left.path, right.path))) {
    digest.update(record.path, 'utf8')
    digest.update('\0')
    digest.update(record.type, 'utf8')
    digest.update('\0')
    if (record.type === 'symlink') {
      digest.update(record.target, 'utf8')
    } else {
      digest.update(record.executable ? 'executable' : 'non-executable', 'utf8')
      digest.update('\0')
      digest.update(String(record.bytes.length), 'utf8')
      digest.update('\0')
      digest.update(record.bytes)
    }
    digest.update('\0')
  }
  return digest.digest('hex')
}

function createContractFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-patches-'))
  const pristineRoot = path.join(root, 'vendor/paperclip/upstream')
  writeFixture(
    root,
    'scripts/paperclip/deny-build-network.mjs',
    fs.readFileSync(buildNetworkGuardPath, 'utf8')
  )
  writeFixture(root, 'vendor/paperclip/upstream/policy.txt', 'pristine\n')
  writeFixture(root, 'vendor/paperclip/upstream/package.json', '{"name":"paperclip-fixture"}\n')
  writeFixture(root, 'vendor/paperclip/upstream/skills/paperclip/SKILL.md', 'fixture skill\n')
  fs.mkdirSync(path.join(pristineRoot, '.claude/skills'), { recursive: true })
  fs.symlinkSync('../../skills/paperclip', path.join(pristineRoot, '.claude/skills/paperclip'))

  const lockedPatch = writeFixture(
    root,
    'vendor/paperclip/patches/0001-locked.patch',
    [
      'diff --git a/policy.txt b/policy.txt',
      '--- a/policy.txt',
      '+++ b/policy.txt',
      '@@ -1 +1 @@',
      '-pristine',
      '+locked',
      ''
    ].join('\n')
  )
  const candidatePatch = writeFixture(
    root,
    'vendor/paperclip/patches/0002-candidate.patch',
    [
      'diff --git a/policy.txt b/policy.txt',
      '--- a/policy.txt',
      '+++ b/policy.txt',
      '@@ -1 +1 @@',
      '-locked',
      '+candidate',
      ''
    ].join('\n')
  )
  const externalTest = writeFixture(
    root,
    'tests/paperclip-patches/fixture-policy.test.ts',
    "import { describe, it } from 'vitest'\ndescribe('fixture', () => it('runs', () => {}))\n"
  )
  const externalSupportFile = writeFixture(
    root,
    'config/fixture-authority.json',
    '{"authority":"fixture"}\n'
  )

  return {
    candidatePatch,
    expectedPristineDigest: digestFixtureTree(pristineRoot),
    externalSupportFile,
    externalTest,
    lockedPatch,
    pristineRoot,
    root
  }
}

function createPlan(fixture, overrides = {}) {
  return {
    buildArgv: ['run', 'build'],
    candidatePatch: null,
    denyNetworkDuringBuild: true,
    expectedPristineDigest: fixture.expectedPristineDigest,
    externalTests: [
      {
        destination: 'tests/paperclip-patches/fixture-policy.test.ts',
        source: 'tests/paperclip-patches/fixture-policy.test.ts'
      }
    ],
    externalSupportFiles: [
      {
        destination: 'config/fixture-authority.json',
        source: 'config/fixture-authority.json'
      }
    ],
    installArgv: ['install', '--offline', '--frozen-lockfile', '--side-effects-cache=false'],
    lockedPatches: [
      {
        file: 'vendor/paperclip/patches/0001-locked.patch',
        sha256: sha256File(fixture.lockedPatch)
      }
    ],
    mode: 'locked',
    offline: true,
    pristineRoot: 'vendor/paperclip/upstream',
    repositoryRoot: fixture.root,
    sourceState: 'patching',
    testArgvList: [
      [
        'exec',
        'vitest',
        'run',
        '--config',
        '.githave-paperclip-patch-vitest.config.mjs',
        'tests/paperclip-patches/fixture-policy.test.ts'
      ]
    ],
    through: null,
    ...overrides
  }
}

function successfulBootstrapResult(stdout = '') {
  return {
    exitCode: 0,
    stderr: '',
    stdout
  }
}

function createSuccessfulBootstrapDriver(inspectTree) {
  const calls = []
  return {
    calls,
    driver(invocation) {
      calls.push(invocation)
      inspectTree?.(invocation, calls.length)
      return successfulBootstrapResult(calls.length === 1 ? '9.15.4\n' : '')
    }
  }
}

function assertFixedBootstrapCalls(calls, fixtureRoot, temporaryTree) {
  const bootstrapPath = path.join(fixtureRoot, 'scripts/paperclip/bootstrap-pnpm.mjs')
  const forwarded = [
    ['--mode=offline', '--version'],
    [
      '--mode=offline',
      '--',
      'install',
      '--offline',
      '--frozen-lockfile',
      '--side-effects-cache=false'
    ],
    [
      '--mode=offline',
      '--',
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      'tests/paperclip-patches/fixture-policy.test.ts'
    ],
    ['--mode=offline', '--', 'run', 'build']
  ]
  assert.equal(calls.length, forwarded.length)
  for (const [index, invocation] of calls.entries()) {
    assert.deepEqual(invocation.args, [bootstrapPath, ...forwarded[index]])
    assert.equal(invocation.command, process.execPath)
    assert.deepEqual(
      {
        cwd: invocation.options.cwd,
        encoding: invocation.options.encoding,
        shell: invocation.options.shell
      },
      {
        cwd: temporaryTree,
        encoding: 'utf8',
        shell: false
      }
    )
    if (index === forwarded.length - 1) {
      assert.equal(
        invocation.options.env.NODE_OPTIONS,
        `--import=${
          pathToFileURL(path.join(fixtureRoot, 'scripts/paperclip/deny-build-network.mjs')).href
        }`
      )
    } else {
      assert.equal(Object.hasOwn(invocation.options, 'env'), false)
    }
  }
}

function assertReplayTreeAuthority(fixtureRoot, temporaryTree) {
  const authority = path.join(fixtureRoot, '.cache/paperclip/patch-work')
  assert.equal(
    temporaryTree.startsWith(`${authority}${path.sep}`),
    true,
    'patch replay tree must be created below the repository cache authority'
  )
  return authority
}

test('replays locked and candidate patches without mutating pristine source or escaping the pinned toolchain', async () => {
  assert.equal(fs.existsSync(runnerPath), true, 'missing scripts/paperclip/test-patches.mjs')
  assert.equal(
    fs.existsSync(buildNetworkGuardPath),
    true,
    'missing repo-local offline build network guard'
  )
  const guardedChild = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      [
        "import http from 'node:http'",
        "import https from 'node:https'",
        "import net from 'node:net'",
        "import tls from 'node:tls'",
        "import dns from 'node:dns'",
        "import dgram from 'node:dgram'",
        'const probes = [',
        "  () => fetch('https://network.invalid/'),",
        "  () => http.get('http://network.invalid/'),",
        "  () => https.get('https://network.invalid/'),",
        "  () => net.connect(443, 'network.invalid'),",
        "  () => tls.connect(443, 'network.invalid'),",
        "  () => dns.lookup('network.invalid', () => {}),",
        "  () => dns.promises.lookup('network.invalid'),",
        "  () => dgram.createSocket('udp4')",
        ']',
        'const codes = []',
        'for (const probe of probes) {',
        '  try { await probe() } catch (error) { codes.push(error?.code) }',
        '}',
        'process.stdout.write(JSON.stringify(codes))'
      ].join('\n')
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_OPTIONS: `--import=${pathToFileURL(buildNetworkGuardPath).href}`
      },
      shell: false
    }
  )
  assert.equal(guardedChild.status, 0, guardedChild.stderr)
  assert.deepEqual(
    JSON.parse(guardedChild.stdout),
    Array.from({ length: 8 }, () => 'PAPERCLIP_BUILD_NETWORK_DENIED')
  )
  const runner = await import(pathToFileURL(runnerPath).href)

  assert.equal(runner.PINNED_PNPM_VERSION, '9.15.4')
  assert.equal(runner.ACTIVE_SOURCE_LOCK_PATH, 'vendor/paperclip/source-locks/epoch-30.json')
  assert.deepEqual(runner.SUPPORTED_PATCH_TESTS, [
    'board-chat-policy',
    'embedded-guard',
    'embedded-managed-cli-engine-policy',
    'embedded-policy',
    'embedded-workspace-ui',
    'executable-plugin-policy',
    'held-cli-custody-basename',
    'held-cli-environment-probe-custody',
    'held-cli-spawn-custody',
    'literal-operation-callsites',
    'locked-operation-transport',
    'managed-workspace-session-continuity',
    'no-auto-workspace-triggers',
    'operation-catalog-coverage',
    'skill-import-copy',
    'trusted-bootstrap-context',
    'ui-embed-entry',
    'ui-host-adapters',
    'upstream-app-restore',
    'verified-cli-executable-authority',
    'workspace-route-isolation',
    'world-lifecycle-adapter',
    'world-router-isolation'
  ])
  assert.deepEqual(runner.parseArguments([]), { mode: 'default' })
  assert.deepEqual(runner.parseArguments(['--test=embedded-policy']), {
    mode: 'locked',
    test: 'embedded-policy'
  })
  assert.deepEqual(
    runner.parseArguments([
      '--test=trusted-bootstrap-context',
      '--source-lock=vendor/paperclip/source-locks/epoch-30.json'
    ]),
    {
      mode: 'locked',
      sourceLockPath: 'vendor/paperclip/source-locks/epoch-30.json',
      test: 'trusted-bootstrap-context'
    }
  )
  assert.deepEqual(runner.parseArguments(['--release']), { mode: 'release' })
  assert.deepEqual(runner.parseArguments(['--self-check', '--offline']), {
    mode: 'self-check',
    offline: true
  })
  for (const argv of [
    ['--candidate=vendor/paperclip/patches/0001.patch'],
    ['--test=x', '--candidate=vendor/paperclip/patches/0001.patch'],
    ['--test=x', '--through=0001.patch'],
    ['--release', '--candidate=vendor/paperclip/patches/0001.patch', '--through=0001.patch'],
    ['--self-check'],
    ['--unknown']
  ]) {
    assert.throws(
      () => runner.parseArguments(argv),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }

  const epochOneBasenames = [
    '0001-embedded-policy.patch',
    '0002-embedded-guard.patch',
    '0003-ui-embed-entry.patch',
    '0004-ui-host-adapters.patch',
    '0005-board-chat-policy.patch',
    '0006-executable-plugin-policy.patch',
    '0007-no-auto-workspace-triggers.patch',
    '0008-skill-import-copy.patch'
  ]
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1001-locked-operation-transport.patch',
      lockEpoch: 2,
      lockedBasenames: epochOneBasenames
    }),
    [...epochOneBasenames, '1001-locked-operation-transport.patch']
  )
  const epochTwoBasenames = [...epochOneBasenames, '1001-locked-operation-transport.patch']
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1002-world-lifecycle-adapter.patch',
      lockEpoch: 3,
      lockedBasenames: epochTwoBasenames
    }),
    [...epochTwoBasenames, '1002-world-lifecycle-adapter.patch']
  )
  const epochThreeBasenames = [...epochTwoBasenames, '1002-world-lifecycle-adapter.patch']
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1003-world-router-isolation.patch',
      lockEpoch: 4,
      lockedBasenames: epochThreeBasenames
    }),
    [...epochThreeBasenames, '1003-world-router-isolation.patch']
  )
  const epochFourBasenames = [...epochThreeBasenames, '1003-world-router-isolation.patch']
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1004-embedded-workspace-ui.patch',
      lockEpoch: 5,
      lockedBasenames: epochFourBasenames
    }),
    [...epochFourBasenames, '1004-embedded-workspace-ui.patch']
  )
  const epochFiveBasenames = [...epochFourBasenames, '1004-embedded-workspace-ui.patch']
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1005-workspace-route-isolation.patch',
      lockEpoch: 6,
      lockedBasenames: epochFiveBasenames
    }),
    [...epochFiveBasenames, '1005-workspace-route-isolation.patch']
  )
  const epochSixBasenames = [...epochFiveBasenames, '1005-workspace-route-isolation.patch']
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1006-literal-operation-callsites.patch',
      lockEpoch: 7,
      lockedBasenames: epochSixBasenames
    }),
    [...epochSixBasenames, '1006-literal-operation-callsites.patch']
  )
  const epochSevenBasenames = [...epochSixBasenames, '1006-literal-operation-callsites.patch']
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1007-embedded-managed-cli-engine-policy.patch',
      lockEpoch: 8,
      lockedBasenames: epochSevenBasenames
    }),
    [...epochSevenBasenames, '1007-embedded-managed-cli-engine-policy.patch']
  )
  const epochEightBasenames = [
    ...epochSevenBasenames,
    '1007-embedded-managed-cli-engine-policy.patch'
  ]
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: '1008-verified-cli-executable-authority.patch',
      lockEpoch: 9,
      lockedBasenames: epochEightBasenames
    }),
    [...epochEightBasenames, '1008-verified-cli-executable-authority.patch']
  )
  const epochFourteenSourceLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'), 'utf8')
  )
  const epochFourteenBasenames = epochFourteenSourceLock.patches.map(({ file }) =>
    path.basename(file)
  )
  assert.deepEqual(
    runner.validateEpochPatchOrder({
      candidateBasename: epochFourteenBasenames.at(-1),
      lockEpoch: 14,
      lockedBasenames: epochFourteenBasenames.slice(0, -1)
    }),
    epochFourteenBasenames
  )
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1008-embedded-managed-cli-engine-policy.patch',
    '1009-verified-cli-executable-authority.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 9,
          lockedBasenames: epochEightBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1007-literal-operation-callsites.patch',
    '1008-embedded-managed-cli-engine-policy.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 8,
          lockedBasenames: epochSevenBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1006-workspace-route-isolation.patch',
    '1007-literal-operation-callsites.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 7,
          lockedBasenames: epochSixBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1005-embedded-workspace-ui.patch',
    '1006-workspace-route-isolation.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 6,
          lockedBasenames: epochFiveBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1004-world-router-isolation.patch',
    '1005-embedded-workspace-ui.patch',
    '1005-workspace-route-isolation.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 5,
          lockedBasenames: epochFourBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1003-world-lifecycle-adapter.patch',
    '1004-world-router-isolation.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 4,
          lockedBasenames: epochThreeBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '1002-locked-operation-transport.patch',
    '1003-world-lifecycle-adapter.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 3,
          lockedBasenames: epochTwoBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }
  for (const candidateBasename of [
    '0009-hand-lease-fencing.patch',
    '0010-locked-operation-transport.patch',
    '1002-locked-operation-transport.patch'
  ]) {
    assert.throws(
      () =>
        runner.validateEpochPatchOrder({
          candidateBasename,
          lockEpoch: 2,
          lockedBasenames: epochOneBasenames
        }),
      (error) => error?.code === 'INVALID_CANDIDATE_TAIL'
    )
  }

  const fixtures = []
  try {
    const lockedFixture = createContractFixture()
    fixtures.push(lockedFixture)
    assert.equal(
      runner.digestPristineTree(lockedFixture.pristineRoot),
      lockedFixture.expectedPristineDigest
    )
    let lockedTemporaryTree
    const lockedBootstrap = createSuccessfulBootstrapDriver((invocation, callNumber) => {
      if (callNumber === 1) {
        lockedTemporaryTree = invocation.options.cwd
        assertReplayTreeAuthority(lockedFixture.root, lockedTemporaryTree)
        assert.equal(fs.existsSync(path.join(lockedTemporaryTree, '.git')), true)
        assert.equal(
          fs.readFileSync(path.join(lockedTemporaryTree, 'policy.txt'), 'utf8'),
          'locked\n'
        )
        assert.equal(
          fs.readFileSync(
            path.join(lockedTemporaryTree, 'tests/paperclip-patches/fixture-policy.test.ts'),
            'utf8'
          ),
          fs.readFileSync(lockedFixture.externalTest, 'utf8')
        )
        assert.equal(
          fs.readFileSync(path.join(lockedTemporaryTree, 'config/fixture-authority.json'), 'utf8'),
          fs.readFileSync(lockedFixture.externalSupportFile, 'utf8')
        )
        assert.equal(
          fs.readlinkSync(path.join(lockedTemporaryTree, '.claude/skills/paperclip')),
          '../../skills/paperclip'
        )
      }
      if (callNumber === 3) {
        assert.equal(
          fs.readFileSync(
            path.join(lockedTemporaryTree, '.githave-paperclip-patch-vitest.config.mjs'),
            'utf8'
          ),
          [
            'export default {',
            '  esbuild: {',
            '    tsconfigRaw: {',
            '      compilerOptions: {',
            '        jsx: "react-jsx",',
            '        module: "ESNext",',
            '        moduleResolution: "Bundler",',
            '        target: "ES2022"',
            '      }',
            '    }',
            '  },',
            '  test: {',
            '    include: ["tests/paperclip-patches/fixture-policy.test.ts"],',
            '    passWithNoTests: false',
            '  }',
            '}',
            ''
          ].join('\n')
        )
        assert.equal(
          fs.readFileSync(
            path.join(lockedTemporaryTree, 'tests/paperclip-patches/tsconfig.json'),
            'utf8'
          ),
          `${JSON.stringify(
            {
              compilerOptions: {
                jsx: 'react-jsx',
                module: 'ESNext',
                moduleResolution: 'Bundler',
                target: 'ES2022'
              },
              include: ['*.test.ts', '*.test.tsx']
            },
            null,
            2
          )}\n`
        )
      }
    })
    const lockedReport = runner.runPatchContract(createPlan(lockedFixture), {
      bootstrapDriver: lockedBootstrap.driver
    })
    assert.deepEqual(
      {
        mode: lockedReport.mode,
        patchSources: lockedReport.patches.map((patch) => patch.source),
        pnpmVersion: lockedReport.bootstrap.version,
        pristine: lockedReport.pristine,
        sourceState: lockedReport.sourceState
      },
      {
        mode: 'locked',
        patchSources: ['locked'],
        pnpmVersion: '9.15.4',
        pristine: {
          after: lockedFixture.expectedPristineDigest,
          before: lockedFixture.expectedPristineDigest,
          expected: lockedFixture.expectedPristineDigest,
          unchanged: true
        },
        sourceState: 'patching'
      }
    )
    assert.deepEqual(
      lockedReport.patches.map(({ applyExit, checkExit, file }) => ({
        applyExit,
        checkExit,
        file
      })),
      [
        {
          applyExit: 0,
          checkExit: 0,
          file: 'vendor/paperclip/patches/0001-locked.patch'
        }
      ]
    )
    assert.deepEqual(lockedReport.externalSupportFiles, [
      {
        destination: 'config/fixture-authority.json',
        sha256: sha256File(lockedFixture.externalSupportFile),
        source: 'config/fixture-authority.json'
      }
    ])
    assert.equal(fs.existsSync(lockedTemporaryTree), false)
    assert.deepEqual(
      fs.readdirSync(path.join(lockedFixture.root, '.cache/paperclip/patch-work')),
      []
    )
    assertFixedBootstrapCalls(lockedBootstrap.calls, lockedFixture.root, lockedTemporaryTree)
    assert.equal(
      fs.readFileSync(path.join(lockedFixture.pristineRoot, 'policy.txt'), 'utf8'),
      'pristine\n'
    )
    assert.equal(
      digestFixtureTree(lockedFixture.pristineRoot),
      lockedFixture.expectedPristineDigest
    )

    const candidateFixture = createContractFixture()
    fixtures.push(candidateFixture)
    let candidateTemporaryTree
    const candidateBootstrap = createSuccessfulBootstrapDriver((invocation, callNumber) => {
      if (callNumber !== 1) return
      candidateTemporaryTree = invocation.options.cwd
      assertReplayTreeAuthority(candidateFixture.root, candidateTemporaryTree)
      assert.equal(
        fs.readFileSync(path.join(candidateTemporaryTree, 'policy.txt'), 'utf8'),
        'candidate\n'
      )
    })
    const candidateReport = runner.runPatchContract(
      createPlan(candidateFixture, {
        candidatePatch: {
          file: 'vendor/paperclip/patches/0002-candidate.patch',
          sha256: sha256File(candidateFixture.candidatePatch)
        },
        mode: 'candidate',
        through: '0002-candidate.patch'
      }),
      { bootstrapDriver: candidateBootstrap.driver }
    )
    assert.deepEqual(
      candidateReport.patches.map(({ file, source }) => ({ file, source })),
      [
        { file: 'vendor/paperclip/patches/0001-locked.patch', source: 'locked' },
        { file: 'vendor/paperclip/patches/0002-candidate.patch', source: 'candidate' }
      ]
    )
    assert.equal(candidateReport.pristine.unchanged, true)
    assert.equal(fs.existsSync(candidateTemporaryTree), false)
    assertFixedBootstrapCalls(
      candidateBootstrap.calls,
      candidateFixture.root,
      candidateTemporaryTree
    )
    assert.doesNotMatch(fs.readFileSync(runnerPath, 'utf8'), /\bos\.tmpdir\(\)/)

    const selfCheckFixture = createContractFixture()
    fixtures.push(selfCheckFixture)
    const selfCheckBootstrap = createSuccessfulBootstrapDriver()
    const selfCheckReport = runner.runSelfCheck(
      { offline: true, repositoryRoot: selfCheckFixture.root },
      { bootstrapDriver: selfCheckBootstrap.driver }
    )
    assert.deepEqual(selfCheckReport, {
      bootstrapScript: 'scripts/paperclip/bootstrap-pnpm.mjs',
      mode: 'offline',
      status: 'pass',
      version: '9.15.4'
    })
    assert.deepEqual(selfCheckBootstrap.calls, [
      {
        args: [
          path.join(selfCheckFixture.root, 'scripts/paperclip/bootstrap-pnpm.mjs'),
          '--mode=offline',
          '--version'
        ],
        command: process.execPath,
        options: {
          cwd: selfCheckFixture.root,
          encoding: 'utf8',
          shell: false
        }
      }
    ])

    const invalidStateFixture = createContractFixture()
    fixtures.push(invalidStateFixture)
    assert.throws(
      () =>
        runner.runPatchContract(
          createPlan(invalidStateFixture, {
            candidatePatch: {
              file: 'vendor/paperclip/patches/0002-candidate.patch',
              sha256: sha256File(invalidStateFixture.candidatePatch)
            },
            mode: 'candidate',
            sourceState: 'complete',
            through: '0002-candidate.patch'
          }),
          {
            bootstrapDriver: () => assert.fail('bootstrap must not run for invalid candidate state')
          }
        ),
      (error) => error?.code === 'CANDIDATE_REQUIRES_PATCHING'
    )
    assert.throws(
      () =>
        runner.runPatchContract(
          createPlan(invalidStateFixture, {
            candidatePatch: {
              file: 'vendor/paperclip/patches/0002-candidate.patch',
              sha256: sha256File(invalidStateFixture.candidatePatch)
            },
            mode: 'candidate',
            through: '0003-wrong.patch'
          }),
          { bootstrapDriver: () => assert.fail('bootstrap must not run for mismatched through') }
        ),
      (error) => error?.code === 'CANDIDATE_THROUGH_MISMATCH'
    )
    assert.throws(
      () =>
        runner.runPatchContract(createPlan(invalidStateFixture, { sourceState: 'acquiring' }), {
          bootstrapDriver: () => assert.fail('bootstrap must not run for acquiring state')
        }),
      (error) => error?.code === 'INVALID_SOURCE_STATE'
    )

    const badPatchFixture = createContractFixture()
    fixtures.push(badPatchFixture)
    fs.writeFileSync(badPatchFixture.candidatePatch, 'not a patch\n', 'utf8')
    assert.throws(
      () =>
        runner.runPatchContract(
          createPlan(badPatchFixture, {
            candidatePatch: {
              file: 'vendor/paperclip/patches/0002-candidate.patch',
              sha256: sha256File(badPatchFixture.candidatePatch)
            },
            mode: 'candidate',
            through: '0002-candidate.patch'
          }),
          { bootstrapDriver: () => assert.fail('bootstrap must not run after apply check failure') }
        ),
      (error) =>
        error?.code === 'PATCH_CHECK_FAILED' &&
        error?.report?.patches?.at(-1)?.checkExit !== 0 &&
        error?.report?.patches?.at(-1)?.applyExit === null
    )
    assert.equal(
      digestFixtureTree(badPatchFixture.pristineRoot),
      badPatchFixture.expectedPristineDigest
    )

    const versionFixture = createContractFixture()
    fixtures.push(versionFixture)
    let versionCalls = 0
    assert.throws(
      () =>
        runner.runPatchContract(createPlan(versionFixture), {
          bootstrapDriver() {
            versionCalls += 1
            return successfulBootstrapResult('10.0.0\n')
          }
        }),
      (error) => error?.code === 'PNPM_VERSION_MISMATCH'
    )
    assert.equal(versionCalls, 1)

    const offlineFixture = createContractFixture()
    fixtures.push(offlineFixture)
    const offlineCalls = []
    assert.throws(
      () =>
        runner.runPatchContract(createPlan(offlineFixture), {
          bootstrapDriver(invocation) {
            offlineCalls.push(invocation)
            if (offlineCalls.length === 1) return successfulBootstrapResult('9.15.4\n')
            return {
              exitCode: 73,
              stderr: 'ERR_PNPM_NO_OFFLINE_TARBALL',
              stdout: ''
            }
          }
        }),
      (error) => error?.code === 'OFFLINE_CACHE_MISS' && error?.report?.install?.exitCode === 73
    )
    assert.equal(offlineCalls.length, 2, 'test/build must not run after an offline cache miss')

    const groupedTestFixture = createContractFixture()
    fixtures.push(groupedTestFixture)
    const groupedTestCalls = []
    assert.throws(
      () =>
        runner.runPatchContract(
          createPlan(groupedTestFixture, {
            testArgvList: [
              ['exec', 'vitest', 'run', 'tests/paperclip-patches/fixture-policy.test.ts'],
              [
                'exec',
                process.execPath,
                '--test',
                '--test-reporter=spec',
                'tests/paperclip-patches/fixture-policy.test.mjs'
              ]
            ]
          }),
          {
            bootstrapDriver(invocation) {
              groupedTestCalls.push(invocation)
              if (groupedTestCalls.length === 1) return successfulBootstrapResult('9.15.4\n')
              if (groupedTestCalls.length === 4) {
                return { exitCode: 19, stderr: 'node group failed', stdout: '' }
              }
              return successfulBootstrapResult()
            }
          }
        ),
      (error) =>
        error?.code === 'PATCH_TEST_FAILED' &&
        error?.report?.test?.length === 2 &&
        error.report.test[0].exitCode === 0 &&
        error.report.test[1].exitCode === 19
    )
    assert.equal(groupedTestCalls.length, 4, 'build must not run after a test group fails')

    const mutationFixture = createContractFixture()
    fixtures.push(mutationFixture)
    assert.throws(
      () =>
        runner.runPatchContract(createPlan(mutationFixture), {
          bootstrapDriver(invocation) {
            if (invocation.args.at(-1) === '--version') {
              fs.writeFileSync(
                path.join(mutationFixture.pristineRoot, 'policy.txt'),
                'mutated\n',
                'utf8'
              )
              return successfulBootstrapResult('9.15.4\n')
            }
            return successfulBootstrapResult()
          }
        }),
      (error) =>
        error?.code === 'PRISTINE_MUTATED' &&
        error?.report?.pristine?.before === mutationFixture.expectedPristineDigest &&
        error?.report?.pristine?.after !== mutationFixture.expectedPristineDigest
    )
  } finally {
    for (const fixture of fixtures) fs.rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('delegates successor store authority to the acquisition verifier without fallback injection', async () => {
  assert.equal(fs.existsSync(acquisitionPath), true, 'missing acquisition module')
  assert.equal(fs.existsSync(runnerPath), true, 'missing scripts/paperclip/test-patches.mjs')
  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  const runner = await import(pathToFileURL(runnerPath).href)
  assert.equal(
    typeof acquisition.resolveVerifiedPnpmStore,
    'function',
    'acquisition must export its read-only successor store verifier'
  )
  assert.equal(typeof runner.resolveProductionStore, 'function')
  assert.equal(typeof runner.validateVerifiedStoreReport, 'function')
  assert.equal(typeof runner.buildPatchTestInvocations, 'function')
  assert.deepEqual(runner.PATCH_TEST_METADATA, {
    'board-chat-policy': {
      path: 'tests/paperclip-patches/board-chat-policy.test.ts',
      runner: 'vitest'
    },
    'embedded-guard': {
      path: 'tests/paperclip-patches/embedded-guard.test.ts',
      runner: 'vitest'
    },
    'embedded-managed-cli-engine-policy': {
      tests: [
        {
          path: 'tests/paperclip-patches/board-chat-policy.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/embedded-policy.test.ts',
          runner: 'vitest'
        }
      ]
    },
    'embedded-policy': {
      path: 'tests/paperclip-patches/embedded-policy.test.ts',
      runner: 'vitest'
    },
    'embedded-workspace-ui': {
      path: 'tests/paperclip-patches/embedded-workspace-ui.test.tsx',
      runner: 'vitest'
    },
    'executable-plugin-policy': {
      path: 'tests/paperclip-patches/executable-plugin-policy.test.ts',
      runner: 'vitest'
    },
    'locked-operation-transport': {
      path: 'tests/paperclip-patches/locked-operation-transport.test.mjs',
      runner: 'node'
    },
    'literal-operation-callsites': {
      tests: [
        {
          path: 'tests/paperclip-patches/embedded-workspace-ui.test.tsx',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/literal-operation-callsites.test.mjs',
          runner: 'node'
        },
        {
          path: 'tests/paperclip-patches/locked-operation-transport.test.mjs',
          runner: 'node'
        },
        {
          path: 'tests/paperclip-patches/operation-catalog-coverage.test.mjs',
          runner: 'node'
        },
        {
          path: 'tests/paperclip-patches/workspace-route-isolation.test.mjs',
          runner: 'node'
        }
      ],
      support: [
        'scripts/paperclip/verify-operation-catalog.mjs',
        'scripts/paperclip/verify-source-lock.mjs',
        'config/paperclip-transport-operations.json',
        'config/paperclip-transport-schemas.json'
      ]
    },
    'no-auto-workspace-triggers': {
      path: 'tests/paperclip-patches/no-auto-workspace-triggers.test.ts',
      runner: 'vitest'
    },
    'operation-catalog-coverage': {
      path: 'tests/paperclip-patches/operation-catalog-coverage.test.mjs',
      runner: 'node',
      support: [
        'scripts/paperclip/verify-operation-catalog.mjs',
        'scripts/paperclip/verify-source-lock.mjs',
        'config/paperclip-transport-operations.json',
        'config/paperclip-transport-schemas.json'
      ]
    },
    'skill-import-copy': {
      path: 'tests/paperclip-patches/skill-import-copy.test.tsx',
      runner: 'vitest'
    },
    'trusted-bootstrap-context': {
      path: 'tests/paperclip-patches/world-lifecycle-adapter.test.mjs',
      runner: 'node'
    },
    'ui-embed-entry': {
      path: 'tests/paperclip-patches/ui-embed-entry.test.tsx',
      runner: 'vitest'
    },
    'ui-host-adapters': {
      path: 'tests/paperclip-patches/ui-host-adapters.test.tsx',
      runner: 'vitest'
    },
    'upstream-app-restore': {
      path: 'tests/paperclip-patches/world-lifecycle-adapter.test.mjs',
      runner: 'node'
    },
    'verified-cli-executable-authority': {
      tests: [
        {
          path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
          runner: 'vitest'
        }
      ]
    },
    'managed-workspace-session-continuity': {
      tests: [
        {
          path: 'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
          runner: 'vitest'
        }
      ]
    },
    'held-cli-spawn-custody': {
      tests: [
        {
          path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
          runner: 'vitest'
        }
      ]
    },
    'held-cli-environment-probe-custody': {
      tests: [
        {
          path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
          runner: 'vitest'
        }
      ]
    },
    'held-cli-custody-basename': {
      tests: [
        {
          path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/held-cli-custody-basename.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
          runner: 'vitest'
        }
      ]
    },
    'workspace-route-isolation': {
      tests: [
        {
          path: 'tests/paperclip-patches/embedded-workspace-ui.test.tsx',
          runner: 'vitest'
        },
        {
          path: 'tests/paperclip-patches/workspace-route-isolation.test.mjs',
          runner: 'node'
        }
      ]
    },
    'world-lifecycle-adapter': {
      path: 'tests/paperclip-patches/world-lifecycle-adapter.test.mjs',
      runner: 'node'
    },
    'world-router-isolation': {
      path: 'tests/paperclip-patches/world-router-isolation.test.mjs',
      runner: 'node'
    }
  })
  assert.deepEqual(runner.buildPatchTestInvocations(['embedded-policy']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-policy.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['embedded-managed-cli-engine-policy']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/board-chat-policy.test.ts',
      'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
      'tests/paperclip-patches/embedded-policy.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['verified-cli-executable-authority']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
      'tests/paperclip-patches/verified-cli-executable-authority.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['managed-workspace-session-continuity']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
      'tests/paperclip-patches/verified-cli-executable-authority.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['held-cli-spawn-custody']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
      'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
      'tests/paperclip-patches/verified-cli-executable-authority.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['held-cli-environment-probe-custody']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
      'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
      'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
      'tests/paperclip-patches/verified-cli-executable-authority.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['held-cli-custody-basename']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
      'tests/paperclip-patches/held-cli-custody-basename.test.ts',
      'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
      'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
      'tests/paperclip-patches/verified-cli-executable-authority.test.ts'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['embedded-workspace-ui']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-workspace-ui.test.tsx'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['workspace-route-isolation']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-workspace-ui.test.tsx'
    ],
    [
      'exec',
      process.execPath,
      '--test',
      '--test-reporter=spec',
      'tests/paperclip-patches/workspace-route-isolation.test.mjs'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['literal-operation-callsites']), [
    [
      'exec',
      'vitest',
      'run',
      '--config',
      '.githave-paperclip-patch-vitest.config.mjs',
      '--reporter=default',
      'tests/paperclip-patches/embedded-workspace-ui.test.tsx'
    ],
    [
      'exec',
      process.execPath,
      '--test',
      '--test-reporter=spec',
      'tests/paperclip-patches/literal-operation-callsites.test.mjs',
      'tests/paperclip-patches/locked-operation-transport.test.mjs',
      'tests/paperclip-patches/operation-catalog-coverage.test.mjs',
      'tests/paperclip-patches/workspace-route-isolation.test.mjs'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['locked-operation-transport']), [
    [
      'exec',
      process.execPath,
      '--test',
      '--test-reporter=spec',
      'tests/paperclip-patches/locked-operation-transport.test.mjs'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['operation-catalog-coverage']), [
    [
      'exec',
      process.execPath,
      '--test',
      '--test-reporter=spec',
      'tests/paperclip-patches/operation-catalog-coverage.test.mjs'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['world-lifecycle-adapter']), [
    [
      'exec',
      process.execPath,
      '--test',
      '--test-reporter=spec',
      'tests/paperclip-patches/world-lifecycle-adapter.test.mjs'
    ]
  ])
  assert.deepEqual(runner.buildPatchTestInvocations(['world-router-isolation']), [
    [
      'exec',
      process.execPath,
      '--test',
      '--test-reporter=spec',
      'tests/paperclip-patches/world-router-isolation.test.mjs'
    ]
  ])
  assert.equal(typeof runner.buildExternalSupportFiles, 'function')
  const operationCatalogSupportFiles = runner.buildExternalSupportFiles([
    'operation-catalog-coverage'
  ])
  assert.deepEqual(operationCatalogSupportFiles, [
    {
      destination: 'config/paperclip-transport-operations.json',
      source: 'config/paperclip-transport-operations.json'
    },
    {
      destination: 'config/paperclip-transport-schemas.json',
      source: 'config/paperclip-transport-schemas.json'
    },
    {
      destination: 'scripts/paperclip/verify-operation-catalog.mjs',
      source: 'scripts/paperclip/verify-operation-catalog.mjs'
    },
    {
      destination: 'scripts/paperclip/verify-source-lock.mjs',
      source: 'scripts/paperclip/verify-source-lock.mjs'
    }
  ])
  assert.deepEqual(
    runner.buildExternalSupportFiles(['literal-operation-callsites']),
    operationCatalogSupportFiles
  )
  assert.deepEqual(
    runner.buildExternalSupportFiles([
      'literal-operation-callsites',
      'operation-catalog-coverage'
    ]),
    operationCatalogSupportFiles
  )
  assert.deepEqual(runner.buildExternalSupportFiles(['embedded-policy']), [])
  assert.equal(new Set(runner.SUPPORTED_PATCH_TESTS).size, runner.SUPPORTED_PATCH_TESTS.length)
  assert.deepEqual(
    runner.buildPatchTestInvocations(['locked-operation-transport', 'embedded-policy']),
    [
      [
        'exec',
        'vitest',
        'run',
        '--config',
        '.githave-paperclip-patch-vitest.config.mjs',
        '--reporter=default',
        'tests/paperclip-patches/embedded-policy.test.ts'
      ],
      [
        'exec',
        process.execPath,
        '--test',
        '--test-reporter=spec',
        'tests/paperclip-patches/locked-operation-transport.test.mjs'
      ]
    ]
  )
  for (const testIds of [[], ['embedded-policy', 'embedded-policy'], ['unknown-suite']]) {
    assert.throws(
      () => runner.buildPatchTestInvocations(testIds),
      (error) => error?.code === 'UNKNOWN_PATCH_TEST'
    )
  }

  const sourceLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'), 'utf8')
  )
  const predecessorSourceLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-13.json'), 'utf8')
  )
  const verifierModule = await import(
    pathToFileURL(path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')).href
  )
  const sourceLockDigest = verifierModule.canonicalSourceLockDigest(sourceLock)
  const predecessorSourceLockDigest =
    verifierModule.canonicalSourceLockDigest(predecessorSourceLock)
  const storePath = path.join(
    repositoryRoot,
    '.cache/paperclip/pnpm-store',
    sourceLockDigest,
    'store'
  )
  const verifiedReport = {
    contentDigest: '1'.repeat(64),
    files: 1,
    mode: 'offline',
    predecessorSourceLockDigest,
    schemaVersion: 2,
    sourceLockDigest,
    status: 'pass',
    storePath
  }

  assert.equal(
    runner.validateVerifiedStoreReport({
      predecessorSourceLock,
      report: verifiedReport,
      repositoryRoot,
      sourceLock
    }),
    storePath
  )

  for (const report of [
    { ...verifiedReport, schemaVersion: 1 },
    { ...verifiedReport, status: 'candidate' },
    { ...verifiedReport, mode: 'online' },
    { ...verifiedReport, sourceLockDigest: '2'.repeat(64) },
    { ...verifiedReport, predecessorSourceLockDigest: '3'.repeat(64) },
    { ...verifiedReport, contentDigest: 'not-a-digest' },
    { ...verifiedReport, files: 0 },
    { ...verifiedReport, storePath: path.join(repositoryRoot, '.cache/paperclip/other') },
    { ...verifiedReport, authority: 'extra-key' }
  ]) {
    assert.throws(
      () =>
        runner.validateVerifiedStoreReport({
          predecessorSourceLock,
          report,
          repositoryRoot,
          sourceLock
        }),
      (error) => error?.code === 'OFFLINE_CACHE_MISS'
    )
  }

  assert.throws(
    () =>
      runner.buildProductionPlan({
        repositoryRoot,
        selection: runner.parseArguments([
          '--test=embedded-policy',
          '--source-lock=vendor/paperclip/source-locks/epoch-9.json'
        ]),
        storeResolver: () => storePath
      }),
    (error) => error?.code === 'INVALID_ARGUMENTS'
  )

  const runnerSource = fs.readFileSync(runnerPath, 'utf8')
  assert.match(
    runnerSource,
    /import\s*\{\s*resolveVerifiedPnpmStore\s*\}\s*from\s*['"]\.\/acquire-upstream\.mjs['"]/
  )
  assert.doesNotMatch(runnerSource, /const STORE_RECEIPT\s*=/)
  assert.doesNotMatch(runnerSource, /storeResolver\s*=/)
  assert.equal(
    runnerSource.match(/['"]--side-effects-cache=false['"]/g)?.length,
    1,
    'production patch replay must disable side-effects caching for its only pnpm install'
  )
  assert.equal(
    runnerSource.match(/['"]--package-import-method=copy['"]/g)?.length,
    1,
    'production patch replay must copy package files so patch/build writes cannot mutate the verified pnpm store'
  )
  assert.doesNotMatch(
    runnerSource,
    /['"]--side-effects-cache-readonly['"]/
  )
  assert.match(
    runnerSource,
    /finally\s*\{[\s\S]*?resolveProductionStore\([\s\S]*?\)[\s\S]*?\}/,
    'production patch replay must reverify the same acquisition-owned store after consumption'
  )
})
