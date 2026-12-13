import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testPath = fileURLToPath(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const {
  PLATFORM_SNAPSHOT_BACKEND_SPECS,
  createPlatformSnapshotBackends
} = require(path.join(repositoryRoot, 'src/main/paperclip/PlatformSnapshotBackends.js'))
const { SnapshotBackendRegistry } = require(
  path.join(repositoryRoot, 'src/main/paperclip/SnapshotBackendRegistry.js')
)
const RESULT_PREFIX = 'PAPERCLIP_SNAPSHOT_PLATFORM:'

async function waitForFile(filePath, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Platform snapshot fixture coordination timed out')
}

function waitForExit(child) {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode)
  return new Promise((resolve) => child.once('exit', resolve))
}

async function runWriter(workspaceRoot) {
  const first = path.join(workspaceRoot, 'first.txt')
  const second = path.join(workspaceRoot, 'second.txt')
  await fs.promises.writeFile(first, 'A')
  await fs.promises.writeFile(second, 'A')
  process.stdout.write('WRITER_READY\n')
  await waitForFile(path.join(workspaceRoot, 'copy-start'))
  await fs.promises.writeFile(first, 'B')
  await fs.promises.writeFile(second, 'B')
  await fs.promises.writeFile(path.join(workspaceRoot, 'mid-write'), 'ready')
  await waitForFile(path.join(workspaceRoot, 'copy-mid-read'))
  await fs.promises.writeFile(first, 'A')
  await fs.promises.writeFile(second, 'A')
  await fs.promises.writeFile(path.join(workspaceRoot, 'aba-complete'), 'ready')
}

function unavailableDriver() {
  return {
    async probeHelper(request) {
      return {
        available: false,
        helperId: request.helperId,
        helperVersion: request.helperVersion,
        identityVerified: false,
        privilege: 'not_required',
        primitive: request.primitive,
        volumeIdentity: 'unavailable',
        workspaceVolumeIdentity: 'unavailable'
      }
    },
    async invokeHelper() {
      throw new Error('An unavailable helper must never execute')
    }
  }
}

function selectedPlatformSpec() {
  return PLATFORM_SNAPSHOT_BACKEND_SPECS.find((spec) => spec.platform === process.platform) ?? null
}

function captureInput(workspaceRoot, spec, overrides = {}) {
  return {
    platform: spec?.platform ?? process.platform,
    arch: process.arch,
    filesystem: spec?.filesystems[0] ?? 'unsupported',
    workspaceId: 'workspace-platform',
    workspaceRoot,
    leaseId: 'lease-platform',
    writerEpoch: 1,
    watcherHealthy: true,
    ...overrides
  }
}

async function runSnapshotRequester(workspaceRoot) {
  const copiedRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'githave-copy-proof-'))
  try {
    await fs.promises.writeFile(path.join(workspaceRoot, 'copy-start'), 'ready')
    await waitForFile(path.join(workspaceRoot, 'mid-write'))
    await fs.promises.copyFile(
      path.join(workspaceRoot, 'first.txt'),
      path.join(copiedRoot, 'first.txt')
    )
    await fs.promises.writeFile(path.join(workspaceRoot, 'copy-mid-read'), 'ready')
    await waitForFile(path.join(workspaceRoot, 'aba-complete'))
    await fs.promises.copyFile(
      path.join(workspaceRoot, 'second.txt'),
      path.join(copiedRoot, 'second.txt')
    )
    const sourceValues = await Promise.all(['first.txt', 'second.txt'].map((name) =>
      fs.promises.readFile(path.join(workspaceRoot, name), 'utf8')))
    const copiedValues = await Promise.all(['first.txt', 'second.txt'].map((name) =>
      fs.promises.readFile(path.join(copiedRoot, name), 'utf8')))

    const spec = selectedPlatformSpec()
    const unavailableRegistry = new SnapshotBackendRegistry({
      backends: createPlatformSnapshotBackends({ driver: unavailableDriver() })
    })
    const unavailable = await unavailableRegistry.capture(captureInput(workspaceRoot, spec))
    const watcherLoss = await unavailableRegistry.capture(
      captureInput(workspaceRoot, spec, { leaseId: 'lease-watcher-loss', watcherHealthy: false })
    )

    const crashDriver = {
      async probeHelper(request) {
        return {
          available: true,
          helperId: request.helperId,
          helperVersion: request.helperVersion,
          identityVerified: true,
          privilege: 'preauthorized',
          primitive: request.primitive,
          volumeIdentity: 'volume-a',
          workspaceVolumeIdentity: 'volume-a'
        }
      },
      async invokeHelper(request) {
        if (request.operation === 'capture') throw new Error('backend crashed')
        return { released: true }
      }
    }
    const matchingSpec = spec ?? PLATFORM_SNAPSHOT_BACKEND_SPECS[0]
    const crashRegistry = new SnapshotBackendRegistry({
      backends: createPlatformSnapshotBackends({ driver: crashDriver })
        .filter((backend) => backend.id === matchingSpec.id)
    })
    const backendCrash = await crashRegistry.capture(captureInput(workspaceRoot, matchingSpec, {
      platform: matchingSpec.platform,
      filesystem: matchingSpec.filesystems[0],
      leaseId: 'lease-backend-crash'
    }))

    let releaseCount = 0
    const identityDriver = {
      async probeHelper(request) {
        return {
          available: true,
          helperId: request.helperId,
          helperVersion: request.helperVersion,
          identityVerified: true,
          privilege: 'preauthorized',
          primitive: request.primitive,
          volumeIdentity: 'volume-a',
          workspaceVolumeIdentity: 'volume-a'
        }
      },
      async invokeHelper(request) {
        if (request.operation === 'capture') {
          return {
            handleId: 'handle-platform',
            immutableRoot: copiedRoot,
            sourceIdentity: 'source-a',
            snapshotIdentity: 'snapshot-a',
            captureBoundary: 'boundary-a'
          }
        }
        if (request.operation === 'verifyIdentity') {
          return {
            status: 'invalid',
            sourceIdentity: 'source-a',
            snapshotIdentity: 'snapshot-a'
          }
        }
        releaseCount += 1
        return { released: true }
      }
    }
    const identityRegistry = new SnapshotBackendRegistry({
      backends: createPlatformSnapshotBackends({ driver: identityDriver })
        .filter((backend) => backend.id === matchingSpec.id)
    })
    const identityFailure = await identityRegistry.capture(captureInput(workspaceRoot, matchingSpec, {
      platform: matchingSpec.platform,
      filesystem: matchingSpec.filesystems[0],
      leaseId: 'lease-identity-failure'
    }))

    process.stdout.write(`${RESULT_PREFIX}${JSON.stringify({
      abaObserved: sourceValues.join('') === 'AA' && copiedValues.join('') === 'BA',
      backendCrash,
      copyAtomic: copiedValues.join('') === sourceValues.join(''),
      identityFailure,
      identityReleaseCount: releaseCount,
      platform: process.platform,
      arch: process.arch,
      stableReview: 'unsupported',
      unavailable,
      watcherLoss
    })}\n`)
  } finally {
    await fs.promises.rm(copiedRoot, { recursive: true, force: true })
  }
}

const childMode = process.argv[2]
const childWorkspace = process.argv[3]

if (childMode === '--writer') {
  await runWriter(childWorkspace)
} else if (childMode === '--snapshot-requester') {
  await runSnapshotRequester(childWorkspace)
} else {
  test('reports actual platform stable review honestly while proving multi-process hazards', async () => {
    const workspaceRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'githave-snapshot-platform-')
    )
    let writer
    let requester
    try {
      writer = spawn(process.execPath, [testPath, '--writer', workspaceRoot], {
        cwd: repositoryRoot,
        env: {},
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      const writerExitPromise = waitForExit(writer)
      let writerOutput = ''
      for await (const chunk of writer.stdout) {
        writerOutput += chunk.toString('utf8')
        if (writerOutput.includes('WRITER_READY')) break
      }
      assert.match(writerOutput, /WRITER_READY/)

      requester = spawn(process.execPath, [testPath, '--snapshot-requester', workspaceRoot], {
        cwd: repositoryRoot,
        env: {},
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      const requesterExitPromise = waitForExit(requester)
      let stdout = ''
      let stderr = ''
      requester.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
      requester.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
      const requesterExit = await requesterExitPromise
      const writerExit = await writerExitPromise
      assert.equal(requesterExit, 0, stderr)
      assert.equal(writerExit, 0)
      const line = stdout.split(/\r?\n/).find((entry) => entry.startsWith(RESULT_PREFIX))
      assert.ok(line, `missing platform snapshot result: ${stdout}`)
      const result = JSON.parse(line.slice(RESULT_PREFIX.length))
      assert.equal(result.stableReview, 'unsupported')
      assert.equal(result.abaObserved, true)
      assert.equal(result.copyAtomic, false)
      assert.equal(result.unavailable.consistency, 'live_unstable')
      assert.equal(result.watcherLoss.reasonCode, 'watcher_unhealthy')
      assert.deepEqual(result.backendCrash, {
        consistency: 'live_unstable',
        reasonCode: 'snapshot_capture_failed'
      })
      assert.equal(result.identityFailure.consistency, 'live_unstable')
      assert.equal(result.identityFailure.reasonCode, 'snapshot_identity_invalid')
      assert.equal(result.identityReleaseCount, 1)
      process.stdout.write(`stableReview=unsupported platform=${result.platform} arch=${result.arch}\n`)
    } finally {
      if (requester && requester.exitCode === null) requester.kill('SIGKILL')
      if (writer && writer.exitCode === null) writer.kill('SIGKILL')
      await fs.promises.rm(workspaceRoot, { recursive: true, force: true })
    }
  })
}
