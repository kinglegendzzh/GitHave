import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'

import {
  RUNTIME_TARGETS,
  canonicalRuntimeInputLockDigest,
  selectRuntimeInput,
  validateRuntimeInputLock
} from '../../../src/main/paperclip/runtimeInputLock.js'

const SHA = Object.freeze({
  source: '1'.repeat(64),
  node: '2'.repeat(64),
  pnpm: '3'.repeat(64),
  postgres: '4'.repeat(64),
  checksums: '5'.repeat(64),
  signature: '6'.repeat(64),
  metadata: '8'.repeat(64),
  runnerManifest: '9'.repeat(64)
})

const REGISTRY_PUBLIC_KEY = [
  '-----BEGIN PUBLIC KEY-----',
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
  '-----END PUBLIC KEY-----'
].join('\n')
const REGISTRY_PUBLIC_KEY_SHA256 = crypto
  .createHash('sha256')
  .update(REGISTRY_PUBLIC_KEY)
  .digest('hex')

const TARGETS = Object.freeze([
  ['darwin', 'x64', 'darwin-x64'],
  ['darwin', 'arm64', 'darwin-arm64'],
  ['win32', 'x64', 'win-x64'],
  ['linux', 'x64', 'linux-x64'],
  ['linux', 'arm64', 'linux-arm64']
])

function clone(value) {
  return structuredClone(value)
}

function componentUrl(component, version, artifactTag, suffix) {
  return `https://artifacts.example.test/${component}/v${version}/${component}-v${version}-${artifactTag}.${suffix}`
}

function registrySignature(component, version) {
  return {
    kind: 'npm-registry-ecdsa',
    metadataUrl: `https://registry.example.test/${component}/${version}`,
    metadataSha256: SHA.metadata,
    signature: 'MEUCIQD2Y3R1cmUtc2lnbmF0dXJlLWZpeHR1cmUtYnl0ZXMCIQD2Y3R1cmU=',
    keyId: 'SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U',
    publicKey: REGISTRY_PUBLIC_KEY,
    publicKeySha256: REGISTRY_PUBLIC_KEY_SHA256
  }
}

function makeRuntimeInput(platform, arch, artifactTag) {
  const processTree =
    platform === 'win32'
      ? {
          implementation: 'windows-job-object-helper',
          helper: {
            state: 'unfinalized',
            source: {
              path: 'native/paperclip-job-object-helper/main.cc',
              sha256: SHA.source,
              provenance: 'repository-reviewed-source'
            },
            protocolVersion: 1,
            buildToolchain: {
              target: 'x64-pc-windows-msvc',
              runnerImage: {
                repository: 'https://github.com/actions/runner-images.git',
                tag: 'win25/20260719.202',
                commit: 'a'.repeat(40),
                imageVersion: '20260719.202.1',
                manifestPath: 'images/windows/Windows2025-Readme.md',
                manifestSha256: SHA.runnerManifest
              },
              compiler: {
                family: 'msvc',
                componentId: 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
                version: '17.14.36510.44'
              },
              windowsSdk: {
                componentId: 'Microsoft.VisualStudio.Component.Windows11SDK.26100',
                version: '10.0.26100.0',
                packageVersion: '10.1.26100.7705'
              }
            },
            candidatePolicy: {
              authenticodeRequired: true,
              timestampRequired: true,
              immutablePublishRequired: true
            }
          }
        }
      : {
          implementation: 'unix-process-group',
          supervisor: 'private-node-supervisor-v1'
        }

  return {
    platform,
    arch,
    node: {
      version: '22.14.0',
      artifact: `node-v22.14.0-${artifactTag}.${platform === 'win32' ? 'zip' : 'tar.xz'}`,
      url: componentUrl('node', '22.14.0', artifactTag, platform === 'win32' ? 'zip' : 'tar.xz'),
      sha256: SHA.node,
      signature: {
        kind: 'openpgp-detached',
        checksumsUrl: 'https://artifacts.example.test/node/v22.14.0/SHASUMS256.txt',
        checksumsSha256: SHA.checksums,
        url: 'https://artifacts.example.test/node/v22.14.0/SHASUMS256.txt.sig',
        sha256: SHA.signature,
        signerFingerprint: 'A'.repeat(40),
        keyring: {
          repository: 'https://github.com/nodejs/release-keys.git',
          commit: 'b'.repeat(40),
          path: 'gpg-only-active-keys.md',
          sha256: 'c'.repeat(64)
        }
      },
      publisher: 'Fixture OpenJS release identity'
    },
    pnpm: {
      version: '9.15.4',
      artifact: 'pnpm-9.15.4.tgz',
      url: 'https://artifacts.example.test/pnpm/v9.15.4/pnpm-9.15.4.tgz',
      sha256: SHA.pnpm,
      integrity:
        'sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
      publisher: 'Fixture npm registry publisher identity',
      registrySignature: registrySignature('pnpm', '9.15.4')
    },
    postgres: {
      packageName: `@embedded-postgres/${artifactTag}`,
      packageVersion: '17.4.0',
      url: componentUrl('postgres', '17.4.0', artifactTag, platform === 'win32' ? 'zip' : 'tar.gz'),
      sha256: SHA.postgres,
      publisher: 'Fixture PostgreSQL release identity',
      registrySignature: registrySignature(`@embedded-postgres/${artifactTag}`, '17.4.0')
    },
    processTree
  }
}

function makeLock() {
  return {
    schemaVersion: 1,
    sourceLockDigest: '7'.repeat(64),
    platforms: TARGETS.map(([platform, arch, artifactTag]) =>
      makeRuntimeInput(platform, arch, artifactTag)
    ),
    coreExecutablePlugins: []
  }
}

function expectInvalid(mutator, code = 'INVALID_RUNTIME_INPUT_LOCK') {
  const candidate = makeLock()
  mutator(candidate)
  assert.throws(
    () => validateRuntimeInputLock(candidate),
    (error) => error?.code === code && !JSON.stringify(error).includes('artifacts.example.test')
  )
}

test('accepts only the exact five immutable runtime input targets', () => {
  const lock = makeLock()
  const result = validateRuntimeInputLock(lock)

  assert.equal(result.schemaVersion, 1)
  assert.deepEqual(
    result.platforms.map(({ platform, arch }) => `${platform}-${arch}`),
    ['darwin-x64', 'darwin-arm64', 'win32-x64', 'linux-x64', 'linux-arm64']
  )
  assert.deepEqual(RUNTIME_TARGETS, [
    { platform: 'darwin', arch: 'x64' },
    { platform: 'darwin', arch: 'arm64' },
    { platform: 'win32', arch: 'x64' },
    { platform: 'linux', arch: 'x64' },
    { platform: 'linux', arch: 'arm64' }
  ])
  assert.match(canonicalRuntimeInputLockDigest(lock), /^[a-f0-9]{64}$/)
  assert.equal(
    canonicalRuntimeInputLockDigest(lock),
    canonicalRuntimeInputLockDigest(clone(lock))
  )

  const windows = selectRuntimeInput(lock, { platform: 'win32', arch: 'x64' })
  assert.equal(windows.processTree.helper.source.sha256, SHA.source)
  assert.equal(windows.processTree.helper.buildToolchain.compiler.family, 'msvc')
  assert.equal(
    windows.processTree.helper.buildToolchain.runnerImage.commit,
    'a'.repeat(40)
  )
  assert.equal(windows.processTree.helper.buildToolchain.windowsSdk.version, '10.0.26100.0')
})

test('rejects missing, duplicate, extra, and unsupported platform records', () => {
  expectInvalid((lock) => lock.platforms.pop(), 'RUNTIME_TARGET_SET_MISMATCH')
  expectInvalid((lock) => lock.platforms.push(clone(lock.platforms[0])), 'RUNTIME_TARGET_SET_MISMATCH')
  expectInvalid(
    (lock) => lock.platforms.push(makeRuntimeInput('freebsd', 'x64', 'freebsd-x64')),
    'RUNTIME_TARGET_SET_MISMATCH'
  )
  expectInvalid((lock) => {
    lock.platforms[0].arch = 'arm64'
  }, 'RUNTIME_TARGET_SET_MISMATCH')
  assert.throws(
    () => selectRuntimeInput(makeLock(), { platform: 'darwin', arch: 'universal' }),
    (error) => error?.code === 'UNSUPPORTED_RUNTIME_TARGET'
  )
})

test('rejects mutable coordinates, redirect-only URLs, placeholders, and malformed hashes', () => {
  for (const version of ['', 'latest', 'exact', 'TBD', '^22.14.0', '22.x']) {
    expectInvalid((lock) => {
      lock.platforms[0].node.version = version
    })
  }
  for (const url of [
    '',
    'http://artifacts.example.test/node-v22.14.0-darwin-x64.tar.xz',
    'https://artifacts.example.test/latest/node.tar.xz',
    'https://artifacts.example.test/releases/latest/download',
    'https://artifacts.example.test/download',
    'https://artifacts.example.test/node/v22.14.0/node.tar.xz?redirect=1'
  ]) {
    expectInvalid((lock) => {
      lock.platforms[0].node.url = url
    })
  }
  expectInvalid((lock) => {
    lock.platforms[0].node.sha256 = 'A'.repeat(64)
  })
  expectInvalid((lock) => {
    lock.platforms[0].postgres.registrySignature.signature = ''
  })
  expectInvalid((lock) => {
    lock.platforms[0].pnpm.integrity = 'sha512-placeholder'
  })
  expectInvalid((lock) => {
    lock.platforms[0].node.publisher = 'unknown'
  })
  expectInvalid((lock) => {
    lock.platforms[0].node.signature.keyring.commit = 'main'
  })
  expectInvalid((lock) => {
    lock.platforms[0].pnpm.registrySignature.publicKeySha256 = 'd'.repeat(64)
  })
})

test('requires the reviewed Windows helper source and hermetic MSVC SDK identities', () => {
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.source.path = '/tmp/helper.cc'
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.source.sha256 = '0'.repeat(63)
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.buildToolchain.compiler.family = 'clang-from-PATH'
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.buildToolchain.compiler.version = 'latest'
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.buildToolchain.runnerImage.commit = 'main'
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.buildToolchain.runnerImage.manifestSha256 = ''
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.buildToolchain.windowsSdk.componentId = 'from-PATH'
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.artifactSha256 = '8'.repeat(64)
  })
})

test('enforces closed object schemas throughout the lock', () => {
  expectInvalid((lock) => {
    lock.downloadFallback = true
  })
  expectInvalid((lock) => {
    lock.platforms[0].node.command = 'download node'
  })
  expectInvalid((lock) => {
    lock.platforms[0].processTree.fallback = 'single-pid'
  })
  expectInvalid((lock) => {
    lock.platforms[2].processTree.helper.buildToolchain.path = 'cl.exe'
  })
})
