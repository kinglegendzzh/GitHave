import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/before-pack.cjs')
const require = createRequire(import.meta.url)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-15 RED: before-pack.cjs must implement the adjacent GREEN'
)

const beforePack = require(implementationPath)
const {
  applyManagedAgentResourceSelection,
  applyPaperclipRuntimeSelection,
  selectPaperclipRuntime
} = beforePack
const ccSwitchCoreRoot = '/Volumes/Lenovo/tmp/githave/cc-switch/core-output-v5'

const targets = Object.freeze([
  { platform: 'darwin', arch: 'x64', format: 'mach-o' },
  { platform: 'darwin', arch: 'arm64', format: 'mach-o' },
  { platform: 'win32', arch: 'x64', format: 'pe' },
  { platform: 'linux', arch: 'x64', format: 'elf' },
  { platform: 'linux', arch: 'arm64', format: 'elf' }
])

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function executableBytes(platform, arch) {
  if (platform === 'darwin') {
    const bytes = Buffer.alloc(32)
    bytes.writeUInt32LE(0xfeedfacf, 0)
    bytes.writeUInt32LE(arch === 'x64' ? 0x01000007 : 0x0100000c, 4)
    return bytes
  }
  if (platform === 'win32') {
    const bytes = Buffer.alloc(128)
    bytes.write('MZ', 0, 'ascii')
    bytes.writeUInt32LE(64, 0x3c)
    bytes.write('PE\0\0', 64, 'binary')
    bytes.writeUInt16LE(0x8664, 68)
    return bytes
  }
  const bytes = Buffer.alloc(64)
  bytes[0] = 0x7f
  bytes.write('ELF', 1, 'ascii')
  bytes[4] = 2
  bytes[5] = 1
  bytes.writeUInt16LE(arch === 'x64' ? 62 : 183, 18)
  return bytes
}

function write(root, relativePath, bytes, mode = 0o644) {
  const destination = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes, { mode })
}

function createRuntime(root, target, overrides = {}) {
  const runtimeRoot = path.join(
    root,
    '.paperclip-dist',
    `${target.platform}-${target.arch}`,
    'runtime'
  )
  const nodeBytes = executableBytes(target.platform, target.arch)
  const postgresBytes = executableBytes(target.platform, target.arch)
  const helperBytes = executableBytes('win32', 'x64')
  const files = [
    {
      path: 'bin/node',
      sha256: sha256(nodeBytes),
      size: nodeBytes.length,
      executable: true,
      kind: 'executable'
    },
    {
      path: 'bin/postgres',
      sha256: sha256(postgresBytes),
      size: postgresBytes.length,
      executable: true,
      kind: 'executable'
    }
  ]
  write(runtimeRoot, 'bin/node', nodeBytes, 0o755)
  write(runtimeRoot, 'bin/postgres', postgresBytes, 0o755)
  let processTree = {
    implementation: 'unix-process-group',
    supervisor: 'private-node-supervisor-v1'
  }
  if (target.platform === 'win32' && overrides.omitHelper !== true) {
    write(runtimeRoot, 'bin/paperclip-job-object-helper.exe', helperBytes, 0o755)
    files.push({
      path: 'bin/paperclip-job-object-helper.exe',
      sha256: sha256(helperBytes),
      size: helperBytes.length,
      executable: true,
      kind: 'windows-job-helper'
    })
    processTree = {
      implementation: 'windows-job-object-helper',
      helper: {
        state: 'finalized',
        artifact: {
          sha256: sha256(helperBytes),
          abi: 'x64-pc-windows-msvc',
          peMachine: 'AMD64',
          publisher: 'GitHave Release Signing LLC',
          publisherThumbprint: 'A'.repeat(40),
          signatureStatus: 'valid'
        }
      }
    }
  }
  const manifest = {
    schemaVersion: 1,
    protocolVersion: 1,
    platform: target.platform,
    arch: target.arch,
    processTree,
    files
  }
  write(runtimeRoot, 'runtime-manifest.json', Buffer.from(`${JSON.stringify(manifest)}\n`))
  return { runtimeRoot, manifest, nodeBytes, postgresBytes, helperBytes }
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-before-pack-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const target of targets) createRuntime(root, target)
  return root
}

function validSignature({ expected }) {
  return {
    status: 'valid',
    publisher: expected.publisher,
    publisherThumbprint: expected.publisherThumbprint
  }
}

test('selects exactly one manifest-bound runtime for all five closed targets', (t) => {
  const root = fixture(t)
  for (const target of targets) {
    const selection = selectPaperclipRuntime({
      repositoryRoot: root,
      platform: target.platform,
      arch: target.arch,
      builderConfig: { extraResources: [], asarUnpack: [] },
      verifyWindowsSignature: validSignature
    })
    assert.equal(selection.schemaVersion, 1)
    assert.equal(selection.target, `${target.platform}-${target.arch}`)
    assert.equal(selection.destination, 'paperclip-runtime')
    assert.equal(selection.source, path.join(root, '.paperclip-dist', selection.target, 'runtime'))
    assert.match(selection.runtimeManifestDigest, /^[a-f0-9]{64}$/)
    assert.deepEqual(selection.executables, {
      node: { format: target.format, arch: target.arch },
      postgres: { format: target.format, arch: target.arch }
    })
    assert.equal(Object.hasOwn(selection, 'helper'), target.platform === 'win32')
  }
})

test('adds one exact extraResource without duplicating generic resources or asarUnpack', (t) => {
  const root = fixture(t)
  const config = {
    extraResources: [{ from: 'assets', to: 'assets' }],
    asarUnpack: ['native/**']
  }
  const selection = applyPaperclipRuntimeSelection({
    repositoryRoot: root,
    platform: 'darwin',
    arch: 'x64',
    builderConfig: config,
    verifyWindowsSignature: validSignature
  })
  assert.equal(selection.target, 'darwin-x64')
  assert.deepEqual(config.extraResources, [
    { from: 'assets', to: 'assets' },
    {
      from: path.join(root, '.paperclip-dist/darwin-x64/runtime'),
      to: 'paperclip-runtime',
      filter: ['**/*']
    }
  ])
  assert.deepEqual(config.asarUnpack, ['native/**'])
  assert.throws(
    () => applyPaperclipRuntimeSelection({
      repositoryRoot: root,
      platform: 'darwin',
      arch: 'x64',
      builderConfig: config,
      verifyWindowsSignature: validSignature
    }),
    (error) => error?.code === 'PAPERCLIP_RUNTIME_RESOURCE_DUPLICATE'
  )

  for (const builderConfig of [
    { extraResources: [{ from: '.paperclip-dist/**/*', to: 'resources' }], asarUnpack: [] },
    { extraResources: [], asarUnpack: ['.paperclip-dist/**'] },
    { extraResources: [{ from: 'anything', to: 'paperclip-runtime' }], asarUnpack: [] }
  ]) {
    assert.throws(
      () => selectPaperclipRuntime({
        repositoryRoot: root,
        platform: 'darwin',
        arch: 'x64',
        builderConfig,
        verifyWindowsSignature: validSignature
      }),
      (error) => error?.code === 'PAPERCLIP_RUNTIME_RESOURCE_DUPLICATE'
    )
  }
})

test('stages a private runtime copy so builder hardlinks cannot mutate source identity', (t) => {
  const root = fixture(t)
  const stagingRoot = path.join(root, 'package-tmp')
  fs.mkdirSync(stagingRoot)
  const config = { extraResources: [], asarUnpack: [] }
  const selection = applyPaperclipRuntimeSelection({
    repositoryRoot: root,
    platform: 'darwin',
    arch: 'arm64',
    builderConfig: config,
    stagingRoot,
    verifyWindowsSignature: validSignature
  })
  const trustedNode = path.join(root, '.paperclip-dist/darwin-arm64/runtime/bin/node')
  const stagedNode = path.join(selection.source, 'bin/node')

  assert.equal(selection.source.startsWith(`${stagingRoot}${path.sep}`), true)
  assert.equal(config.extraResources[0].from, selection.source)
  assert.equal(fs.readFileSync(stagedNode).equals(fs.readFileSync(trustedNode)), true)
  assert.notEqual(fs.statSync(stagedNode).ino, fs.statSync(trustedNode).ino)
  assert.equal(fs.statSync(trustedNode).nlink, 1)
  assert.equal(fs.statSync(stagedNode).nlink, 1)
})

test('accepts the actual electron-builder class-instance context shape', async (t) => {
  const root = fixture(t)
  const config = { extraResources: [], asarUnpack: [] }
  class MacPackagerFixture {
    constructor() {
      this.config = config
      this.info = { projectDir: root }
    }
  }
  const result = await beforePack({
    appDir: root,
    arch: 3,
    electronPlatformName: 'darwin',
    packager: new MacPackagerFixture()
  })
  assert.equal(result.target, 'darwin-arm64')
  assert.equal(config.extraResources.length, 1)
})

test(
  'stages one verified CC Switch Core closure and the two locked authorities',
  { skip: !fs.existsSync(ccSwitchCoreRoot) },
  async (t) => {
    const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-agent-toolchain-pack-'))
    t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
    const config = { extraResources: [], asarUnpack: [] }
    const selection = await applyManagedAgentResourceSelection({
      repositoryRoot,
      bundleRoot: ccSwitchCoreRoot,
      platform: 'darwin',
      arch: 'arm64',
      builderConfig: config,
      stagingRoot
    })
    assert.equal(selection.state, 'verified')
    assert.match(selection.bundleDigest, /^[a-f0-9]{64}$/u)
    assert.equal(config.extraResources.length, 4)
    assert.deepEqual(
      config.extraResources.map((entry) => entry.to),
      [
        'cc-switch-core',
        'agent-toolchains/agent-toolchains.lock.json',
        'agent-toolchains/cc-switch-core.lock.json',
        'agent-toolchains/notices'
      ]
    )
    assert.equal(
      fs.existsSync(path.join(selection.source, 'githave-cc-switch-core')),
      true
    )
    await assert.rejects(
      applyManagedAgentResourceSelection({
        repositoryRoot,
        bundleRoot: ccSwitchCoreRoot,
        platform: 'darwin',
        arch: 'arm64',
        builderConfig: config,
        stagingRoot
      }),
      (error) => error?.code === 'AGENT_TOOLCHAIN_RESOURCE_DUPLICATE'
    )
  }
)

test('rejects a missing runtime or executable architecture drift', (t) => {
  const root = fixture(t)
  assert.throws(
    () => selectPaperclipRuntime({
      repositoryRoot: root,
      platform: 'darwin',
      arch: 'universal',
      builderConfig: { extraResources: [], asarUnpack: [] },
      verifyWindowsSignature: validSignature
    }),
    (error) => error?.code === 'PAPERCLIP_RUNTIME_TARGET_INVALID'
  )
  fs.rmSync(path.join(root, '.paperclip-dist/linux-arm64'), { recursive: true, force: true })
  assert.throws(
    () => selectPaperclipRuntime({
      repositoryRoot: root,
      platform: 'linux',
      arch: 'arm64',
      builderConfig: { extraResources: [], asarUnpack: [] },
      verifyWindowsSignature: validSignature
    }),
    (error) => error?.code === 'PAPERCLIP_RUNTIME_MISSING'
  )

  const node = path.join(root, '.paperclip-dist/darwin-x64/runtime/bin/node')
  fs.writeFileSync(node, executableBytes('darwin', 'arm64'))
  assert.throws(
    () => selectPaperclipRuntime({
      repositoryRoot: root,
      platform: 'darwin',
      arch: 'x64',
      builderConfig: { extraResources: [], asarUnpack: [] },
      verifyWindowsSignature: validSignature
    }),
    (error) =>
      ['PAPERCLIP_RUNTIME_FILE_DIGEST_MISMATCH', 'PAPERCLIP_RUNTIME_ARCH_MISMATCH'].includes(
        error?.code
      )
  )
})

test('Windows requires the finalized signed AMD64 helper bytes', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-before-pack-win-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  createRuntime(root, targets[2], { omitHelper: true })
  const input = {
    repositoryRoot: root,
    platform: 'win32',
    arch: 'x64',
    builderConfig: { extraResources: [], asarUnpack: [] }
  }
  assert.throws(
    () => selectPaperclipRuntime({ ...input, verifyWindowsSignature: validSignature }),
    (error) => error?.code === 'PAPERCLIP_WINDOWS_HELPER_MISSING'
  )

  fs.rmSync(path.join(root, '.paperclip-dist'), { recursive: true, force: true })
  const runtime = createRuntime(root, targets[2])
  assert.throws(
    () => selectPaperclipRuntime({
      ...input,
      verifyWindowsSignature: () => ({ status: 'invalid' })
    }),
    (error) => error?.code === 'PAPERCLIP_WINDOWS_HELPER_SIGNATURE_INVALID'
  )
  const helper = path.join(runtime.runtimeRoot, 'bin/paperclip-job-object-helper.exe')
  fs.writeFileSync(helper, executableBytes('darwin', 'x64'))
  runtime.manifest.files.find((entry) => entry.kind === 'windows-job-helper').sha256 = sha256(
    fs.readFileSync(helper)
  )
  runtime.manifest.files.find((entry) => entry.kind === 'windows-job-helper').size =
    fs.statSync(helper).size
  runtime.manifest.processTree.helper.artifact.sha256 = sha256(fs.readFileSync(helper))
  fs.writeFileSync(
    path.join(runtime.runtimeRoot, 'runtime-manifest.json'),
    `${JSON.stringify(runtime.manifest)}\n`
  )
  assert.throws(
    () => selectPaperclipRuntime({ ...input, verifyWindowsSignature: validSignature }),
    (error) => error?.code === 'PAPERCLIP_RUNTIME_ARCH_MISMATCH'
  )
})
