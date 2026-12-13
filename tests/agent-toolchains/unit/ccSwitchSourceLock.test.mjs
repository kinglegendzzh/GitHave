import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CcSwitchCoreBuildError,
  loadCcSwitchCoreLock,
  validateCcSwitchCoreLock,
  verifyCcSwitchCoreBundle,
  verifyCcSwitchSource
} from '../../../scripts/agent-toolchains/build-cc-switch-core.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const sourceRoot =
  '/Volumes/Lenovo/tmp/githave/cc-switch/v3.20.0-0b5da510168914b251481654a568c3ffacd62cf4'
const bundleRoot = '/Volumes/Lenovo/tmp/githave/cc-switch/core-output-v5'

test('CC Switch Core lock fixes the upstream, toolchain, command and wrapper', () => {
  const lock = loadCcSwitchCoreLock({ repositoryRoot })
  assert.equal(lock.upstream.commit, '0b5da510168914b251481654a568c3ffacd62cf4')
  assert.equal(lock.upstream.tree, '79dde38ae1e3607a06ee9ecd10b785b4e192c397')
  assert.equal(lock.toolchain.rustVersion, '1.95.0')
  assert.deepEqual(lock.build.cargoArgs, ['build', '--release', '--locked', '--offline'])
  assert.deepEqual(lock.toolchain.targets, {
    'darwin-arm64': { cargoTarget: 'aarch64-apple-darwin', executable: 'githave-cc-switch-core' },
    'darwin-x64': { cargoTarget: 'x86_64-apple-darwin', executable: 'githave-cc-switch-core' },
    'win32-arm64': {
      cargoTarget: 'aarch64-pc-windows-msvc',
      executable: 'githave-cc-switch-core.exe'
    },
    'win32-x64': { cargoTarget: 'x86_64-pc-windows-msvc', executable: 'githave-cc-switch-core.exe' }
  })
})

test('CC Switch Core lock rejects mutable source and command drift', () => {
  const lock = structuredClone(loadCcSwitchCoreLock({ repositoryRoot }))
  lock.upstream.archiveOrigin = 'https://codeload.github.com/farion1231/cc-switch/tar.gz/main'
  assert.throws(
    () => validateCcSwitchCoreLock(lock),
    (error) =>
      error instanceof CcSwitchCoreBuildError && error.code === 'CC_SWITCH_CORE_LOCK_INVALID'
  )
  const commandDrift = structuredClone(loadCcSwitchCoreLock({ repositoryRoot }))
  commandDrift.build.cargoArgs = ['build', '--release']
  assert.throws(() => validateCcSwitchCoreLock(commandDrift), /Cargo build command drifted/u)
})

test(
  'fixed checkout and wrapper match the source lock when the acquired source is present',
  { skip: !fs.existsSync(sourceRoot) },
  () => {
    const evidence = verifyCcSwitchSource({ sourceRoot, repositoryRoot })
    assert.equal(evidence.commit, '0b5da510168914b251481654a568c3ffacd62cf4')
    assert.equal(evidence.inputs.length, 5)
    assert.equal(evidence.wrapper.byteLength > 0, true)
  }
)

test('wrapper never invokes the upstream Tauri application entrypoint', () => {
  const source = fs.readFileSync(
    path.join(repositoryRoot, 'vendor/cc-switch-core/src/main.rs'),
    'utf8'
  )
  assert.equal(source.includes('cc_switch_lib::run'), false)
  assert.equal(/tauri::|TrayIcon|updater|WebviewWindow/u.test(source), false)
  assert.match(source, /CC_SWITCH_TEST_HOME/u)
})

test(
  'verifies the exact arm64 Core, license, notices, SBOM and manifest closure',
  { skip: !fs.existsSync(bundleRoot) },
  () => {
    const receipt = verifyCcSwitchCoreBundle({ bundleRoot, repositoryRoot })
    assert.equal(receipt.platform, 'darwin-arm64')
    assert.equal(receipt.coreVersion, '1.0.0')
    assert.equal(receipt.upstreamCommit, '0b5da510168914b251481654a568c3ffacd62cf4')
    assert.equal(receipt.componentCount > 0, true)
    assert.match(receipt.bundleDigest, /^[a-f0-9]{64}$/u)
  }
)

test(
  'rejects extra files and byte drift in a built Core closure',
  { skip: !fs.existsSync(bundleRoot) },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-cc-switch-bundle-'))
    t.after(() => fs.rmSync(root, { force: true, recursive: true }))
    fs.cpSync(bundleRoot, root, { recursive: true })
    fs.writeFileSync(path.join(root, 'unexpected.txt'), 'drift')
    assert.throws(
      () => verifyCcSwitchCoreBundle({ bundleRoot: root, repositoryRoot }),
      (error) => error?.code === 'CC_SWITCH_CORE_BUNDLE_INVALID'
    )
    fs.rmSync(path.join(root, 'unexpected.txt'))
    fs.appendFileSync(path.join(root, 'THIRD_PARTY_NOTICES.cc-switch.txt'), 'drift')
    assert.throws(
      () => verifyCcSwitchCoreBundle({ bundleRoot: root, repositoryRoot }),
      (error) => error?.code === 'CC_SWITCH_CORE_BUNDLE_INVALID'
    )
  }
)
