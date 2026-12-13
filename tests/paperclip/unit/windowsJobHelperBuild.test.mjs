import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import {
  selectRuntimeInput,
  validateRuntimeInputLock
} from '../../../src/main/paperclip/runtimeInputLock.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'scripts/paperclip/build-windows-job-helper.mjs'
)
const sourceRelativePath = 'native/paperclip-job-object-helper/main.cc'
const realLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'), 'utf8')
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-12A RED: build-windows-job-helper.mjs must implement the adjacent GREEN'
)

const { buildWindowsJobHelperCandidate } = await import(pathToFileURL(implementationPath).href)

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function write(root, relativePath, bytes) {
  const destination = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes)
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-windows-helper-build-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const sourceBytes = fs.readFileSync(path.join(repositoryRoot, sourceRelativePath))
  write(root, sourceRelativePath, sourceBytes)
  const lock = structuredClone(realLock)
  const input = lock.platforms.find(
    (candidate) => candidate.platform === 'win32' && candidate.arch === 'x64'
  )
  const helper = input.processTree.helper
  const runnerManifestBytes = Buffer.from('fixture locked Windows 2025 runner manifest\n')
  helper.buildToolchain.runnerImage.manifestSha256 = sha256(runnerManifestBytes)
  const unsignedBytes = Buffer.from('fixture unsigned x64 PE helper')
  const signedBytes = Buffer.from('fixture Authenticode signed x64 PE helper')
  const calls = []
  let compileCalls = 0
  const driver = {
    async inspectRunnerImage(expected) {
      calls.push('runner:inspect')
      return { ...expected, manifestBytes: runnerManifestBytes }
    },
    async inspectToolchain(expected) {
      calls.push('toolchain:inspect')
      return {
        compiler: {
          ...expected.compiler,
          executable: 'C:\\BuildTools\\VC\\bin\\Hostx64\\x64\\cl.exe',
          sha256: '1'.repeat(64)
        },
        linker: {
          executable: 'C:\\BuildTools\\VC\\bin\\Hostx64\\x64\\link.exe',
          sha256: '2'.repeat(64)
        },
        headers: { sha256: '3'.repeat(64) },
        libraries: { sha256: '4'.repeat(64) },
        windowsSdk: { ...expected.windowsSdk }
      }
    },
    async compile(invocation) {
      calls.push('candidate:compile')
      compileCalls += 1
      assert.equal(invocation.command, 'C:\\BuildTools\\VC\\bin\\Hostx64\\x64\\cl.exe')
      assert.equal(invocation.shell, false)
      assert.equal(invocation.offline, true)
      assert.deepEqual(invocation.env, {})
      assert.equal(invocation.args.includes(sourceRelativePath), true)
      assert.equal(invocation.args.includes('/MT'), true)
      assert.equal(invocation.args.includes('/Brepro'), true)
      assert.equal(invocation.args.includes('/guard:cf'), true)
      assert.equal(invocation.args.includes('bcrypt.lib'), true)
      assert.equal(invocation.args.some((argument) => /(?:latest|PATH)/i.test(argument)), false)
      return { exitCode: 0, artifactBytes: unsignedBytes, pdbSha256: '5'.repeat(64) }
    },
    async sign(input) {
      calls.push('candidate:sign')
      assert.equal(input.unsignedSha256, sha256(unsignedBytes))
      assert.equal(input.policy.authenticodeRequired, true)
      assert.equal(input.policy.timestampRequired, true)
      return {
        artifactBytes: signedBytes,
        signature: {
          status: 'valid',
          publisher: 'GitHave Release Signing LLC',
          publisherThumbprint: 'A'.repeat(40),
          timestamp: '2026-08-13T00:00:00.000Z'
        }
      }
    },
    async inspectPe(input) {
      calls.push('candidate:inspect-pe')
      assert.deepEqual(input.artifactBytes, signedBytes)
      return {
        format: 'pe',
        machine: 'AMD64',
        abi: 'x64-pc-windows-msvc',
        imports: ['BCRYPT.dll', 'KERNEL32.dll']
      }
    }
  }
  return { root, lock, helper, driver, calls, get compileCalls() { return compileCalls } }
}

test('the real lock fixes reviewed source and hermetic runner/toolchain identity without final artifact claims', () => {
  const validated = validateRuntimeInputLock(structuredClone(realLock), { repositoryRoot })
  const windows = selectRuntimeInput(validated, { platform: 'win32', arch: 'x64' })
  const helper = windows.processTree.helper
  assert.equal(helper.state, 'unfinalized')
  assert.equal(helper.source.path, sourceRelativePath)
  assert.equal(
    helper.source.sha256,
    sha256(fs.readFileSync(path.join(repositoryRoot, sourceRelativePath)))
  )
  assert.deepEqual(helper.buildToolchain.runnerImage, {
    repository: 'https://github.com/actions/runner-images.git',
    tag: 'win25/20260719.202',
    commit: '444f43d8af66ce2143910f3499b99677a6b25b2e',
    imageVersion: '20260719.202.1',
    manifestPath: 'images/windows/Windows2025-Readme.md',
    manifestSha256: 'f883208f32b6374ae62e7faf74cc89c1fb1635dac1e83da2336399f9acae30e6'
  })
  assert.deepEqual(helper.buildToolchain.compiler, {
    family: 'msvc',
    componentId: 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    version: '17.14.36510.44'
  })
  assert.deepEqual(helper.buildToolchain.windowsSdk, {
    componentId: 'Microsoft.VisualStudio.Component.Windows11SDK.26100',
    version: '10.0.26100.0',
    packageVersion: '10.1.26100.7705'
  })
  for (const forbidden of ['artifact', 'artifactSha256', 'abi', 'peMachine', 'publisher', 'license']) {
    assert.equal(Object.hasOwn(helper, forbidden), false)
  }
})

test('builds and signs one offline x64 candidate with byte-level toolchain evidence', async (t) => {
  const setup = fixture(t)
  const before = JSON.stringify(setup.lock)
  const report = await buildWindowsJobHelperCandidate({
    repositoryRoot: setup.root,
    runtimeInputLock: setup.lock,
    offline: true,
    driver: setup.driver
  })

  assert.equal(JSON.stringify(setup.lock), before)
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.status, 'signed_candidate_verified')
  assert.equal(report.target, 'win32-x64')
  assert.deepEqual(report.source, setup.helper.source)
  assert.deepEqual(report.runnerImage, setup.helper.buildToolchain.runnerImage)
  assert.equal(report.protocolVersion, 1)
  assert.equal(report.unsignedArtifact.sha256.length, 64)
  assert.equal(report.signedArtifact.sha256.length, 64)
  assert.equal(report.signedArtifact.size > 0, true)
  assert.deepEqual(report.binary, {
    format: 'pe',
    machine: 'AMD64',
    abi: 'x64-pc-windows-msvc',
    imports: ['BCRYPT.dll', 'KERNEL32.dll']
  })
  assert.deepEqual(report.toolchain.compiler, {
    family: 'msvc',
    componentId: 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    version: '17.14.36510.44',
    sha256: '1'.repeat(64)
  })
  assert.equal(report.toolchain.linker.sha256, '2'.repeat(64))
  assert.equal(report.toolchain.headers.sha256, '3'.repeat(64))
  assert.equal(report.toolchain.libraries.sha256, '4'.repeat(64))
  assert.equal(report.pdbSha256, '5'.repeat(64))
  assert.equal(report.signature.publisher, 'GitHave Release Signing LLC')
  assert.deepEqual(setup.calls, [
    'runner:inspect',
    'toolchain:inspect',
    'candidate:compile',
    'candidate:sign',
    'candidate:inspect-pe'
  ])
  assert.doesNotMatch(JSON.stringify(report), /(?:executable|C:\\\\|outputPath|cwd|command|argv)/)
})

test('rejects source, runner manifest, or toolchain drift before compilation', async (t) => {
  const sourceDrift = fixture(t)
  fs.appendFileSync(path.join(sourceDrift.root, sourceRelativePath), '\n// drift\n')
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: sourceDrift.root,
      runtimeInputLock: sourceDrift.lock,
      offline: true,
      driver: sourceDrift.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_SOURCE_DIGEST_MISMATCH'
  )
  assert.equal(sourceDrift.compileCalls, 0)

  const manifestDrift = fixture(t)
  manifestDrift.driver.inspectRunnerImage = async (expected) => ({
    ...expected,
    manifestBytes: Buffer.from('different runner manifest bytes')
  })
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: manifestDrift.root,
      runtimeInputLock: manifestDrift.lock,
      offline: true,
      driver: manifestDrift.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_RUNNER_IDENTITY_MISMATCH'
  )
  assert.equal(manifestDrift.compileCalls, 0)

  const toolchainDrift = fixture(t)
  const originalInspectToolchain = toolchainDrift.driver.inspectToolchain
  toolchainDrift.driver.inspectToolchain = async (expected) => {
    const actual = await originalInspectToolchain(expected)
    actual.compiler.version = 'latest'
    return actual
  }
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: toolchainDrift.root,
      runtimeInputLock: toolchainDrift.lock,
      offline: true,
      driver: toolchainDrift.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH'
  )
  assert.equal(toolchainDrift.compileCalls, 0)
})

test('fails closed on compile, signing, PE, or dependency evidence failure', async (t) => {
  const compileFailure = fixture(t)
  compileFailure.driver.compile = async () => ({ exitCode: 2 })
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: compileFailure.root,
      runtimeInputLock: compileFailure.lock,
      offline: true,
      driver: compileFailure.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_BUILD_FAILED'
  )

  const signatureFailure = fixture(t)
  signatureFailure.driver.sign = async () => ({
    artifactBytes: Buffer.from('unsigned'),
    signature: { status: 'unknown' }
  })
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: signatureFailure.root,
      runtimeInputLock: signatureFailure.lock,
      offline: true,
      driver: signatureFailure.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_SIGNATURE_FAILED'
  )

  const wrongPe = fixture(t)
  wrongPe.driver.inspectPe = async () => ({
    format: 'pe',
    machine: 'ARM64',
    abi: 'aarch64-pc-windows-msvc',
    imports: ['BCRYPT.dll', 'KERNEL32.dll']
  })
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: wrongPe.root,
      runtimeInputLock: wrongPe.lock,
      offline: true,
      driver: wrongPe.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_PE_IDENTITY_MISMATCH'
  )

  const extraDependency = fixture(t)
  extraDependency.driver.inspectPe = async () => ({
    format: 'pe',
    machine: 'AMD64',
    abi: 'x64-pc-windows-msvc',
    imports: ['BCRYPT.dll', 'KERNEL32.dll', 'WINHTTP.dll']
  })
  await assert.rejects(
    buildWindowsJobHelperCandidate({
      repositoryRoot: extraDependency.root,
      runtimeInputLock: extraDependency.lock,
      offline: true,
      driver: extraDependency.driver
    }),
    (error) => error?.code === 'WINDOWS_HELPER_DEPENDENCY_MISMATCH'
  )
})
