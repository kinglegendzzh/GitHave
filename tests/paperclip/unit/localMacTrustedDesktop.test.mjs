import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementation = await import(
  pathToFileURL(path.join(repositoryRoot, 'scripts/paperclip/trusted-desktop-driver.mjs')).href
)

function descriptor(root, support) {
  return Object.freeze({
    arch: 'arm64',
    artifactDigest: '1'.repeat(64),
    artifactPath: path.join(root, 'GitHave-Paperclip-2.0.0-darwin-arm64.dmg'),
    descriptorDigest: '2'.repeat(64),
    platform: 'darwin',
    support
  })
}

function driverFixture(t, artifactDescriptor, signatureStatus = 1) {
  const tempRoot = path.join(path.dirname(artifactDescriptor.artifactPath), 'desktop-temp')
  for (const directory of ['mount', 'tmp', 'user-data']) {
    fs.mkdirSync(path.join(tempRoot, directory), { recursive: true })
  }
  const operations = []
  const driver = implementation.createDarwinTrustedDesktopDriver(
    { artifactDescriptor, repositoryRoot },
    {
      assertRegularFile() {},
      commandRunner(invocation) {
        operations.push(invocation.operation)
        if (invocation.operation === 'mount-dmg') {
          const executable = path.join(
            tempRoot,
            'mount/GitHave.app/Contents/MacOS/GitHave'
          )
          fs.mkdirSync(path.dirname(executable), { recursive: true })
          fs.writeFileSync(executable, 'fixture')
          return { signal: null, status: 0 }
        }
        if (invocation.operation === 'verify-app-signature') {
          return { signal: null, status: signatureStatus }
        }
        return { signal: null, status: 0 }
      },
      makeTempRoot() {
        return tempRoot
      },
      removeTree() {},
      runWorker() {
        return { status: 'Verified' }
      }
    }
  )
  t.after(() => fs.rmSync(path.dirname(tempRoot), { recursive: true, force: true }))
  return { driver, operations }
}

test('LocalOnly install verifies the copied ad-hoc bundle exactly once without publisher identity', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-local-trusted-'))
  const artifactDescriptor = descriptor(root, {
    reason: 'adhoc_local_distribution',
    state: 'LocalOnly'
  })
  const fixture = driverFixture(t, artifactDescriptor, 0)
  const installed = fixture.driver.install({ artifactDescriptor })
  assert.equal(installed.status, 'Verified')
  assert.deepEqual(fixture.operations, [
    'mount-dmg',
    'install-app-copy',
    'verify-app-signature'
  ])
  fixture.driver.cleanup({ installationId: installed.installationId, sessionId: null })
  assert.deepEqual(fixture.operations, [
    'mount-dmg',
    'install-app-copy',
    'verify-app-signature',
    'detach-dmg'
  ])
})

test('non-local descriptors still require the existing codesign gate', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-signed-trusted-'))
  const artifactDescriptor = descriptor(root, {
    reason: 'publisher_evidence_not_verified',
    state: 'Unsupported'
  })
  const fixture = driverFixture(t, artifactDescriptor)
  assert.throws(
    () => fixture.driver.install({ artifactDescriptor }),
    (error) => error?.code === 'PACKAGED_HOST_INSTALL_REJECTED'
  )
  assert.deepEqual(fixture.operations, [
    'mount-dmg',
    'install-app-copy',
    'verify-app-signature',
    'detach-dmg'
  ])
})
