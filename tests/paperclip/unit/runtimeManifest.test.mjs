import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { canonicalExecutablePluginClosureDigest } from '../../../scripts/paperclip/assemble-runtime.mjs'
import {
  createDarwinRuntimeInspector,
  isVerifiedRuntimeReceipt,
  parseRuntimeVerifierArguments,
  reverifyPackagedRuntimeReceipt,
  runtimeInputDigestForManifest,
  verifyRuntimeDirectory
} from '../../../src/main/paperclip/runtimeManifest.js'
import { canonicalSourceLockDigest } from '../../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const runtimeManifestPath = path.join(repositoryRoot, 'src/main/paperclip/runtimeManifest.js')
const mainIndexPath = path.join(repositoryRoot, 'src/main/index.js')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'),
    'utf8'
  )
)
const supersededSourceLocks = Array.from({ length: 29 }, (_, index) => index + 1).map((epoch) =>
  JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, `vendor/paperclip/source-locks/epoch-${epoch}.json`),
      'utf8'
    )
  )
)
const runtimeInputLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'), 'utf8')
)

test('production verifier CLI consumes only the fixed epoch-30 source lock', () => {
  const implementation = fs.readFileSync(runtimeManifestPath, 'utf8')
  assert.match(
    implementation,
    /const EPOCH_THIRTY_SOURCE_LOCK_PATH = 'vendor\/paperclip\/source-locks\/epoch-30\.json'/
  )
  assert.match(
    implementation,
    /readJson\(\s*path\.join\(repositoryRoot, EPOCH_THIRTY_SOURCE_LOCK_PATH\)/
  )
  assert.doesNotMatch(
    implementation,
    /paperclip\.source-lock\.json|source-locks\/(?:active|current|latest)\.json/
  )
})

test('Electron Main composes production services from the fixed epoch-30 source lock', () => {
  const implementation = fs.readFileSync(mainIndexPath, 'utf8')
  assert.match(
    implementation,
    /import paperclipSourceLock from '\.\.\/\.\.\/vendor\/paperclip\/source-locks\/epoch-30\.json'/
  )
  assert.doesNotMatch(
    implementation,
    /import paperclipSourceLock from '\.\.\/\.\.\/vendor\/paperclip\/source-locks\/epoch-(?:[1-9]|[12][0-9])\.json'/
  )
})

test('closes the production verifier CLI and Darwin executable inspector', async () => {
  assert.deepEqual(parseRuntimeVerifierArguments(['--platform=darwin', '--arch=x64'], 'darwin'), {
    platform: 'darwin',
    arch: 'x64'
  })
  for (const argv of [
    [],
    ['--platform=darwin', '--arch=universal'],
    ['--platform=darwin', '--arch=x64', '--runtime=/tmp/escape'],
    ['--platform=linux', '--arch=x64']
  ]) {
    assert.throws(
      () => parseRuntimeVerifierArguments(argv, 'darwin'),
      (error) => error?.code === 'RUNTIME_VERIFIER_CLI_INVALID'
    )
  }

  const calls = []
  const inspect = createDarwinRuntimeInspector(({ command, args }) => {
    calls.push([command, args])
    if (command === '/usr/bin/lipo') return { stdout: 'x86_64\n' }
    if (args[0] === '-l') {
      return { stdout: 'Load command 1\n      cmd LC_BUILD_VERSION\n platform 1\n' }
    }
    return {
      stdout:
        '/closed/bin/node:\n\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1.0.0)\n'
    }
  })
  assert.deepEqual(await inspect({ destination: 'bin/node', file: '/closed/bin/node' }), {
    format: 'mach-o',
    platform: 'darwin',
    arch: 'x64',
    architectures: ['x64'],
    dynamicDependencies: ['/usr/lib/libSystem.B.dylib'],
    destination: 'bin/node'
  })
  assert.deepEqual(calls, [
    ['/usr/bin/lipo', ['-archs', '/closed/bin/node']],
    ['/usr/bin/otool', ['-l', '/closed/bin/node']],
    ['/usr/bin/otool', ['-L', '/closed/bin/node']]
  ])
})

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function write(root, relativePath, bytes, mode = 0o644) {
  const absolute = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, bytes, { mode })
  return absolute
}

function pluginFixture() {
  const moduleBytes = new Map([
    ['entry.mjs', Buffer.from("import { answer } from './lib.mjs'\nexport default answer\n")],
    ['lib.mjs', Buffer.from('export const answer = 42\n')]
  ])
  const modules = [...moduleBytes].map(([moduleId, bytes], index) => ({
    moduleId,
    sha256: sha256(bytes),
    size: bytes.length,
    dependencies: index === 0 ? ['lib.mjs'] : []
  }))
  const closure = {
    format: 'module-graph-v1',
    loader: {
      version: 'githave-content-addressed-esm-v1',
      sha256: 'c'.repeat(64)
    },
    modules
  }
  return {
    moduleBytes,
    record: {
      id: 'fixture-server-plugin',
      version: '1.2.3',
      executionSurface: 'server',
      sourceLockEntry: 'fixture-server-plugin@1.2.3',
      platform: 'darwin',
      arch: 'x64',
      license: 'MIT',
      provenance: 'fixture-immutable-source@abcdef0123456789',
      closure: {
        ...closure,
        digest: canonicalExecutablePluginClosureDigest(closure)
      }
    }
  }
}

function makeFixture(t, { windows = false, withPlugin = false } = {}) {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-manifest-'))
  t.after(() => fs.rmSync(runtimeRoot, { recursive: true, force: true }))
  const source = structuredClone(sourceLock)
  const inputs = structuredClone(runtimeInputLock)
  const target = windows ? { platform: 'win32', arch: 'x64' } : { platform: 'darwin', arch: 'x64' }
  const input = inputs.platforms.find(
    (candidate) => candidate.platform === target.platform && candidate.arch === target.arch
  )
  const plugin = withPlugin ? pluginFixture() : null
  if (plugin) {
    source.coreExecutablePlugins = [plugin.record]
    inputs.coreExecutablePlugins = [plugin.record]
  }

  const payloads = [
    ['server/empty-runtime-marker', Buffer.alloc(0), false, 'runtime-file'],
    ['bin/node', Buffer.from(`fixture ${target.platform} ${target.arch} node`), true, 'executable'],
    [
      'bin/postgres',
      Buffer.from(`fixture ${target.platform} ${target.arch} postgres`),
      true,
      'executable'
    ],
    [
      'bin/paperclip-supervisor.mjs',
      Buffer.from('export const supervisor = true\n'),
      true,
      'supervisor'
    ],
    ['licenses/Paperclip-MIT.txt', Buffer.from('MIT License\n'), false, 'license'],
    ['migrations/0001.sql', Buffer.from('select 1;\n'), false, 'migration'],
    ['server/index.mjs', Buffer.from('export const server = true\n'), false, 'server-entry'],
    ['skills/paperclip/SKILL.md', Buffer.from('# Paperclip\n'), false, 'skill'],
    [
      'ui/paperclip-core.iife.js',
      Buffer.from('(function(){globalThis.PaperclipCore={version:1}})();\n'),
      false,
      'ui-iife'
    ],
    [
      'ui/web/index.html',
      Buffer.from('<!doctype html><html><body><div id="root"></div></body></html>\n'),
      false,
      'ui-web-index'
    ]
  ]
  if (plugin) {
    for (const [moduleId, bytes] of plugin.moduleBytes) {
      payloads.push([`plugins/${plugin.record.id}/${moduleId}`, bytes, false, 'plugin-module'])
    }
  }
  if (windows) {
    const helperBytes = Buffer.from('fixture signed x64 PE helper bytes')
    const helperSha256 = sha256(helperBytes)
    input.processTree.helper = {
      ...input.processTree.helper,
      state: 'finalized',
      artifact: {
        url: `https://artifacts.example.test/paperclip-job-helper/${helperSha256}/paperclip-job-helper-${helperSha256}.exe`,
        sha256: helperSha256,
        abi: 'x64-pc-windows-msvc',
        peMachine: 'AMD64',
        publisher: 'Fixture Authenticode Publisher LLC',
        publisherThumbprint: 'A'.repeat(40),
        signatureStatus: 'valid',
        timestamp: '2026-08-12T00:00:00.000Z',
        immutableIdentity: `sha256:${helperSha256}`,
        license: { spdx: 'MIT', noticeSha256: 'd'.repeat(64) },
        candidateVerificationSha256: 'e'.repeat(64)
      }
    }
    payloads.push(['bin/paperclip-job-object-helper.exe', helperBytes, true, 'windows-job-helper'])
  }
  payloads.sort((left, right) => compareCodePoints(left[0], right[0]))
  const files = payloads.map(([relativePath, bytes, executable, kind]) => {
    write(runtimeRoot, relativePath, bytes, executable ? 0o755 : 0o644)
    return { path: relativePath, sha256: sha256(bytes), size: bytes.length, executable, kind }
  })
  const sourceLockDigest = canonicalSourceLockDigest(source)
  const runtimeInputLockDigest = runtimeInputDigestForManifest(inputs)
  const packageLicenseBytes = Buffer.from('MIT License for fixture runtime dependency\n')
  const packages = [
    {
      name: 'fixture-runtime-dependency',
      version: '1.2.3',
      license: 'MIT',
      packageJsonSha256: sha256(
        Buffer.from('{"name":"fixture-runtime-dependency","version":"1.2.3","license":"MIT"}\n')
      ),
      licenseFiles: [
        {
          path: 'server/node_modules/fixture-runtime-dependency/LICENSE',
          sha256: sha256(packageLicenseBytes),
          size: packageLicenseBytes.length
        }
      ]
    }
  ]
  const manifest = {
    schemaVersion: 1,
    protocolVersion: 1,
    platform: target.platform,
    arch: target.arch,
    source: structuredClone(source.source),
    sourceLockDigest,
    patches: source.patches.map((patch) => ({ file: patch.file, sha256: patch.sha256 })),
    operationCatalog: structuredClone(source.operationCatalog),
    operationSchemaRegistry: structuredClone(source.operationSchemaRegistry),
    runtimeInputLockDigest,
    serverEntry: 'server/index.mjs',
    uiIife: 'ui/paperclip-core.iife.js',
    processTree: structuredClone(input.processTree),
    coreExecutablePlugins: plugin ? [plugin.record] : [],
    packages,
    files
  }
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    name: `githave-paperclip-runtime-${target.platform}-${target.arch}`,
    sourceLockDigest,
    runtimeInputLockDigest,
    coreExecutablePlugins: plugin ? [plugin.record] : [],
    packages,
    files: files.map((file) => ({ path: file.path, sha256: file.sha256, size: file.size }))
  }
  const notices = [
    'Paperclip Core | MIT | locked source tree',
    `${packages[0].name}@${packages[0].version} | ${packages[0].license} | ${packages[0].licenseFiles[0].path}#${packages[0].licenseFiles[0].sha256}`,
    ...(plugin
      ? [
          `${plugin.record.id}@${plugin.record.version} | ${plugin.record.license} | ${plugin.record.provenance}`
        ]
      : [])
  ].join('\n')
  write(runtimeRoot, 'runtime-manifest.json', `${canonicalJson(manifest)}\n`)
  write(runtimeRoot, 'sbom.spdx.json', `${canonicalJson(sbom)}\n`)
  write(runtimeRoot, 'THIRD_PARTY_NOTICES.txt', `${notices}\n`)

  const inspectExecutable = async ({ destination }) => ({
    format: windows ? 'pe' : 'mach-o',
    platform: target.platform,
    arch: target.arch,
    architectures: windows ? undefined : ['x64'],
    dynamicDependencies: [],
    peMachine: destination.endsWith('.exe') ? 'AMD64' : undefined
  })
  const verifyWindowsSignature = async () => ({
    status: 'valid',
    publisher: input.processTree.helper.artifact.publisher,
    publisherThumbprint: input.processTree.helper.artifact.publisherThumbprint,
    timestamp: input.processTree.helper.artifact.timestamp
  })
  return {
    runtimeRoot,
    source,
    inputs,
    target,
    input,
    plugin,
    manifest,
    inspectExecutable,
    verifyWindowsSignature
  }
}

async function verifyFixture(fixture, overrides = {}) {
  return verifyRuntimeDirectory({
    repositoryRoot,
    runtimeRoot: fixture.runtimeRoot,
    sourceLock: fixture.source,
    runtimeInputLock: fixture.inputs,
    target: fixture.target,
    inspectExecutable: fixture.inspectExecutable,
    verifyWindowsSignature: fixture.verifyWindowsSignature,
    now: () => 1_786_492_800_000,
    ...overrides
  })
}

function rewriteManifest(fixture, mutator) {
  const manifest = structuredClone(fixture.manifest)
  mutator(manifest)
  fs.writeFileSync(
    path.join(fixture.runtimeRoot, 'runtime-manifest.json'),
    `${canonicalJson(manifest)}\n`
  )
}

test('verifies the complete directory and returns an unforgeable Main-only receipt', async (t) => {
  const fixture = makeFixture(t)
  const receipt = await verifyFixture(fixture)

  assert.equal(fixture.source.schemaVersion, 30)
  assert.equal(fixture.source.lockEpoch, 30)
  assert.equal(fixture.source.state, 'complete')
  assert.deepEqual(
    fixture.source.patches.slice(-22).map((patch) => path.posix.basename(patch.file)),
    [
      '1018-embedded-first-use.patch',
      '1019-embedded-core-i18n.patch',
      '1020-embedded-theme-bridge.patch',
      '1021-embedded-issues-core-closure.patch',
      '1022-embedded-issues-operation-authority.patch',
      '1023-embedded-core-views-closure.patch',
      '1024-core-remediation.patch',
      '1025-embedded-surface-remediation.patch',
      '1026-embedded-locale-fallback.patch',
      '1027-embedded-issue-dialog-close.patch',
      '1028-embedded-claude-strict-tool-surface.patch',
      '1029-embedded-core-ux-polish.patch',
      '1030-embedded-production-core.patch',
      '1031-embedded-core-visual-system.patch',
      '1032-embedded-dual-mode-shell.patch',
      '1033-embedded-native-professional-mode.patch',
      '1034-professional-ui-locale-bootstrap.patch',
      '1035-embedded-simple-mode-hardening.patch',
      '1036-embedded-simple-mode-isolation.patch',
      '1037-embedded-simple-mode-visual-system-v4.patch',
      '1038-embedded-simple-mode-visual-system-v5.patch',
      '1039-embedded-simple-dashboard-i18n-v6.patch'
    ]
  )
  assert.equal(isVerifiedRuntimeReceipt(receipt), true)
  assert.equal(isVerifiedRuntimeReceipt({ ...receipt }), false)
  assert.equal(receipt.platform, 'darwin')
  assert.equal(receipt.arch, 'x64')
  assert.equal(
    receipt.runtimeManifestDigest,
    sha256(fs.readFileSync(path.join(fixture.runtimeRoot, 'runtime-manifest.json')))
  )
  assert.match(receipt.runtimeRootIdentity.device, /^\d+$/)
  assert.match(receipt.runtimeRootIdentity.inode, /^\d+$/)
  assert.equal(receipt.verifiedAt, '2026-08-12T00:00:00.000Z')
  assert.equal(
    receipt.operationCatalogDigest,
    fixture.source.operationCatalog.canonicalSha256
  )
  assert.equal(
    receipt.operationSchemaRegistryDigest,
    fixture.source.operationSchemaRegistry.canonicalSha256
  )
  assert.equal(
    receipt.operationTransportPatchDigest,
    fixture.source.patches.find((patch) =>
      patch.file.endsWith('/1001-locked-operation-transport.patch')
    ).sha256
  )
  assert.equal('runtimeRoot' in receipt, false)
})

test('reverifies a packaged receipt from stable root identity and manifest bytes without rescanning payloads', async (t) => {
  const fixture = makeFixture(t)
  const receipt = await verifyFixture(fixture)

  fs.writeFileSync(path.join(fixture.runtimeRoot, 'server/index.mjs'), 'payload is not reopened')
  assert.equal(
    reverifyPackagedRuntimeReceipt({ receipt, runtimeRoot: fixture.runtimeRoot }),
    receipt
  )

  rewriteManifest(fixture, (manifest) => {
    manifest.protocolVersion = 2
  })
  assert.throws(
    () => reverifyPackagedRuntimeReceipt({ receipt, runtimeRoot: fixture.runtimeRoot }),
    (error) => error?.code === 'RUNTIME_MANIFEST_INVALID'
  )

  const replacementRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-replacement-'))
  t.after(() => fs.rmSync(replacementRoot, { recursive: true, force: true }))
  fs.copyFileSync(
    path.join(fixture.runtimeRoot, 'runtime-manifest.json'),
    path.join(replacementRoot, 'runtime-manifest.json')
  )
  assert.throws(
    () => reverifyPackagedRuntimeReceipt({ receipt, runtimeRoot: replacementRoot }),
    (error) => error?.code === 'RUNTIME_ROOT_IDENTITY_MISMATCH'
  )
})

test('rejects superseded epoch-1 through epoch-29 authority and runtime evidence', async (t) => {
  const fixture = makeFixture(t)
  for (const superseded of supersededSourceLocks) {
    await assert.rejects(
      verifyFixture(fixture, { sourceLock: superseded }),
      (error) => error?.code === 'RUNTIME_MANIFEST_INVALID'
    )
    const supersededReceiptShape = Object.freeze({
      schemaVersion: 1,
      sourceLockDigest: canonicalSourceLockDigest(superseded),
      operationCatalogDigest: superseded.operationCatalog.canonicalSha256
    })
    assert.equal(isVerifiedRuntimeReceipt(supersededReceiptShape), false)
  }
})

test('allows PostgreSQL vendor fat Mach-O only when the target slice exists', async (t) => {
  const postgresFat = makeFixture(t)
  await verifyFixture(postgresFat, {
    inspectExecutable: async ({ destination }) => ({
      format: 'mach-o',
      platform: 'darwin',
      arch: 'x64',
      architectures: destination === 'bin/postgres' ? ['arm64', 'x64'] : ['x64'],
      dynamicDependencies: []
    })
  })

  const nodeFat = makeFixture(t)
  await assert.rejects(
    verifyFixture(nodeFat, {
      inspectExecutable: async ({ destination }) => ({
        format: 'mach-o',
        platform: 'darwin',
        arch: 'x64',
        architectures: destination === 'bin/node' ? ['arm64', 'x64'] : ['x64'],
        dynamicDependencies: []
      })
    }),
    (error) => error?.code === 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
  )

  const missingTarget = makeFixture(t)
  await assert.rejects(
    verifyFixture(missingTarget, {
      inspectExecutable: async ({ destination }) => ({
        format: 'mach-o',
        platform: 'darwin',
        arch: 'x64',
        architectures: destination === 'bin/postgres' ? ['arm64'] : ['x64'],
        dynamicDependencies: []
      })
    }),
    (error) => error?.code === 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
  )
})

test('rejects source/tree/patch/catalog/input/protocol/platform/file/bundle drift and extras', async (t) => {
  const mutations = [
    ['source commit', (manifest) => (manifest.source.commit = '0'.repeat(40))],
    ['source tree', (manifest) => (manifest.source.tree = '0'.repeat(40))],
    ['patch', (manifest) => (manifest.patches[0].sha256 = '0'.repeat(64))],
    ['catalog', (manifest) => (manifest.operationCatalog.canonicalSha256 = '0'.repeat(64))],
    [
      'schema registry',
      (manifest) => (manifest.operationSchemaRegistry.canonicalSha256 = '0'.repeat(64))
    ],
    ['runtime input', (manifest) => (manifest.runtimeInputLockDigest = '0'.repeat(64))],
    ['protocol', (manifest) => (manifest.protocolVersion = 2)],
    ['platform', (manifest) => (manifest.platform = 'linux')],
    ['file digest', (manifest) => (manifest.files[0].sha256 = '0'.repeat(64))],
    [
      'web entry kind',
      (manifest) => {
        manifest.files.find((file) => file.path === 'ui/web/index.html').kind = 'runtime-file'
      }
    ],
    [
      'bundle digest',
      (manifest) => {
        manifest.files.find((file) => file.path === manifest.uiIife).sha256 = 'f'.repeat(64)
      }
    ]
  ]
  for (const [label, mutate] of mutations) {
    const fixture = makeFixture(t)
    rewriteManifest(fixture, mutate)
    await assert.rejects(
      verifyFixture(fixture),
      (error) =>
        error?.code === 'RUNTIME_MANIFEST_INVALID' && !error.message.includes(fixture.runtimeRoot),
      label
    )
  }

  const tampered = makeFixture(t)
  fs.writeFileSync(path.join(tampered.runtimeRoot, 'server/index.mjs'), 'tampered')
  await assert.rejects(
    verifyFixture(tampered),
    (error) => error?.code === 'RUNTIME_FILE_DIGEST_MISMATCH'
  )

  const extra = makeFixture(t)
  write(extra.runtimeRoot, 'server/unlisted.mjs', 'extra')
  await assert.rejects(verifyFixture(extra), (error) => error?.code === 'RUNTIME_FILE_SET_MISMATCH')
})

test('requires exact executable plugin graph equality across manifest, SBOM, notices, and bytes', async (t) => {
  const fixture = makeFixture(t, { withPlugin: true })
  assert.equal(isVerifiedRuntimeReceipt(await verifyFixture(fixture)), true)

  const manifestDrift = makeFixture(t, { withPlugin: true })
  rewriteManifest(manifestDrift, (manifest) => {
    manifest.coreExecutablePlugins[0].closure.modules[0].dependencies = ['outside.mjs']
  })
  await assert.rejects(
    verifyFixture(manifestDrift),
    (error) => error?.code === 'RUNTIME_PLUGIN_CLOSURE_MISMATCH'
  )

  const sbomDrift = makeFixture(t, { withPlugin: true })
  const sbomPath = path.join(sbomDrift.runtimeRoot, 'sbom.spdx.json')
  const sbom = JSON.parse(fs.readFileSync(sbomPath, 'utf8'))
  sbom.coreExecutablePlugins = []
  fs.writeFileSync(sbomPath, `${canonicalJson(sbom)}\n`)
  await assert.rejects(
    verifyFixture(sbomDrift),
    (error) => error?.code === 'RUNTIME_PLUGIN_CLOSURE_MISMATCH'
  )

  const noticeDrift = makeFixture(t, { withPlugin: true })
  fs.writeFileSync(
    path.join(noticeDrift.runtimeRoot, 'THIRD_PARTY_NOTICES.txt'),
    'Paperclip Core | MIT | locked source tree\n'
  )
  await assert.rejects(
    verifyFixture(noticeDrift),
    (error) => error?.code === 'RUNTIME_PLUGIN_CLOSURE_MISMATCH'
  )

  const byteDrift = makeFixture(t, { withPlugin: true })
  fs.writeFileSync(
    path.join(byteDrift.runtimeRoot, 'plugins/fixture-server-plugin/lib.mjs'),
    'tampered'
  )
  await assert.rejects(
    verifyFixture(byteDrift),
    (error) => error?.code === 'RUNTIME_FILE_DIGEST_MISMATCH'
  )
})

test('binds finalized Windows helper bytes, PE identity, and Authenticode evidence', async (t) => {
  const fixture = makeFixture(t, { windows: true })
  assert.equal(isVerifiedRuntimeReceipt(await verifyFixture(fixture)), true)

  const wrongPe = makeFixture(t, { windows: true })
  await assert.rejects(
    verifyFixture(wrongPe, {
      inspectExecutable: async () => ({
        format: 'pe',
        platform: 'win32',
        arch: 'x64',
        peMachine: 'I386',
        dynamicDependencies: []
      })
    }),
    (error) => error?.code === 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
  )

  const wrongSignature = makeFixture(t, { windows: true })
  await assert.rejects(
    verifyFixture(wrongSignature, {
      verifyWindowsSignature: async () => ({
        status: 'valid',
        publisher: 'Different Publisher',
        publisherThumbprint: 'B'.repeat(40),
        timestamp: wrongSignature.input.processTree.helper.artifact.timestamp
      })
    }),
    (error) => error?.code === 'WINDOWS_HELPER_SIGNATURE_MISMATCH'
  )
})
