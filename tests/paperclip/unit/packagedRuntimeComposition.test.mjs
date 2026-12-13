import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/PackagedRuntimeComposition.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7 production runtime composition must implement the adjacent GREEN'
)

const { createPackagedRuntimeAuthority } = await import(pathToFileURL(implementationPath).href)
const { isVerifiedRuntimeReceipt } = await import(
  pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/runtimeManifest.js')).href
)
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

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

function write(root, relativePath, bytes, mode = 0o644) {
  const destination = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes, { mode })
  return {
    executable: mode === 0o755,
    kind:
      relativePath === 'bin/node' || relativePath === 'bin/postgres'
        ? 'executable'
        : relativePath === 'ui/paperclip-core.iife.js'
          ? 'ui-iife'
          : relativePath === 'ui/web/index.html'
            ? 'ui-web-index'
          : relativePath === 'server/dist/index.js'
            ? 'server-entry'
            : 'runtime-file',
    path: relativePath,
    sha256: sha256(bytes),
    size: bytes.length
  }
}

function fixture(t) {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-packaged-runtime-'))
  t.after(() => fs.rmSync(runtimeRoot, { force: true, recursive: true }))
  const iife = Buffer.from('(function(){globalThis.PaperclipCore={version:1}})();\n')
  const files = [
    write(runtimeRoot, 'bin/node', Buffer.from('node-arm64'), 0o755),
    write(runtimeRoot, 'bin/postgres', Buffer.from('postgres-arm64'), 0o755),
    write(runtimeRoot, 'server/dist/index.js', Buffer.from('export const server = true\n')),
    write(runtimeRoot, 'ui/paperclip-core.iife.js', iife),
    write(runtimeRoot, 'ui/web/index.html', Buffer.from('<!doctype html><title>Paperclip</title>\n'))
  ].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  const sourceLock = {
    schemaVersion: 10,
    lockEpoch: 10,
    state: 'complete',
    source: { remote: 'https://example.test/paperclip.git', commit: 'a'.repeat(40), tree: 'b'.repeat(40) },
    patches: [{ file: 'vendor/paperclip/patches/1009.patch', sha256: 'c'.repeat(64) }],
    operationCatalog: {
      path: 'config/paperclip-transport-operations.json',
      catalogVersion: 2,
      canonicalSha256: 'd'.repeat(64),
      coverageEvidenceDigest: 'e'.repeat(64)
    },
    operationSchemaRegistry: {
      path: 'config/paperclip-transport-schemas.json',
      schemaVersion: 1,
      catalogVersion: 2,
      canonicalSha256: 'f'.repeat(64)
    }
  }
  const sourceLockDigest = sha256(Buffer.from(canonicalJson(sourceLock)))
  const catalog = {
    schemaVersion: 1,
    protocolVersion: 1,
    catalogVersion: 2,
    sourceTree: sourceLock.source.tree,
    operations: []
  }
  const registry = {
    schemaVersion: 1,
    catalogVersion: 2,
    definitions: {}
  }
  const manifest = {
    schemaVersion: 1,
    protocolVersion: 1,
    platform: 'darwin',
    arch: 'arm64',
    source: sourceLock.source,
    sourceLockDigest,
    patches: sourceLock.patches,
    operationCatalog: sourceLock.operationCatalog,
    operationSchemaRegistry: sourceLock.operationSchemaRegistry,
    runtimeInputLockDigest: '1'.repeat(64),
    serverEntry: 'server/dist/index.js',
    uiIife: 'ui/paperclip-core.iife.js',
    processTree: {
      implementation: 'unix-process-group',
      supervisor: 'private-node-supervisor-v1'
    },
    coreExecutablePlugins: [],
    packages: [],
    files
  }
  fs.writeFileSync(
    path.join(runtimeRoot, 'runtime-manifest.json'),
    `${canonicalJson(manifest)}\n`
  )
  return {
    catalog,
    iife,
    manifest,
    registry,
    runtimeRoot,
    sourceLock,
    sourceLockDigest
  }
}

test('creates the per-architecture world artifact and closed operation authority from verified packaged bytes', async (t) => {
  const value = fixture(t)
  const inspectedDestinations = []
  let mainLoopHeartbeat = false
  const heartbeat = new Promise((resolve) => {
    setImmediate(() => {
      mainLoopHeartbeat = true
      resolve()
    })
  })
  const result = await createPackagedRuntimeAuthority({
    arch: 'arm64',
    catalog: value.catalog,
    inspectExecutable: async ({ destination }) => {
      inspectedDestinations.push(destination)
      return {
        arch: 'arm64',
        destination,
        dynamicDependencies: [],
        format: 'mach-o',
        platform: 'darwin'
      }
    },
    platform: 'darwin',
    registry: value.registry,
    runtimeRoot: value.runtimeRoot,
    sourceLock: value.sourceLock,
    worldManifest: {
      schemaVersion: 1,
      protocolVersion: 1,
      worldId: 1001,
      maxPacketBytes: 1048576,
      packetKinds: ['request', 'response', 'event', 'stream-open', 'stream-data', 'stream-credit', 'stream-close', 'cancel'],
      methods: {},
      forbiddenPayloadKeys: [],
      operationCatalog: {
        path: value.sourceLock.operationCatalog.path,
        catalogVersion: 2,
        canonicalSha256: value.sourceLock.operationCatalog.canonicalSha256,
        sourceLockDigest: value.sourceLockDigest,
        coverageEvidenceDigest: value.sourceLock.operationCatalog.coverageEvidenceDigest
      },
      operationSchemaRegistry: {
        path: value.sourceLock.operationSchemaRegistry.path,
        schemaVersion: 1,
        catalogVersion: 2,
        canonicalSha256: value.sourceLock.operationSchemaRegistry.canonicalSha256
      },
      bundle: {
        kind: 'self-contained-iife',
        runtimeScriptLoading: false,
        source: 'immutable-resource',
        sourceLockDigest: value.sourceLockDigest,
        runtimeManifestDigest: '0'.repeat(64),
        sha256: sha256(value.iife),
        size: value.iife.length
      }
    }
  })

  assert.equal(mainLoopHeartbeat, true, 'runtime verification must yield to the Electron Main loop')
  await heartbeat
  assert.equal(result.runtimeManifest.platform, 'darwin')
  assert.equal(result.runtimeManifest.arch, 'arm64')
  assert.equal(result.worldManifest.bundle.runtimeManifestDigest, result.runtimeManifestDigest)
  assert.equal(result.artifact.relativeFile, 'ui/paperclip-core.iife.js')
  assert.equal(result.artifact.sha256, sha256(value.iife))
  assert.equal(result.operationAuthority.catalog, value.catalog)
  assert.equal(result.operationAuthority.registry, value.registry)
  assert.equal(result.operationAuthority.sourceLock, value.sourceLock)
  assert.equal(result.operationAuthorityDescriptor.catalog.operations.length, 0)
  assert.equal(isVerifiedRuntimeReceipt(result.managerReceipt), true)
  assert.equal(result.managerReceipt.runtimeManifestDigest, result.runtimeManifestDigest)
  assert.equal(result.managerReceipt.platform, 'darwin')
  assert.equal(result.managerReceipt.arch, 'arm64')
  assert.deepEqual(inspectedDestinations, ['bin/node', 'bin/postgres'])
  assert.equal(Object.isFrozen(result), true)
})

test('rejects target, source-lock, manifest, and IIFE drift before returning any authority', async (t) => {
  for (const mutation of ['arch', 'sourceLock', 'iife']) {
    const value = fixture(t)
    if (mutation === 'arch') value.manifest.arch = 'x64'
    if (mutation === 'sourceLock') value.manifest.sourceLockDigest = '9'.repeat(64)
    if (mutation === 'iife') {
      fs.appendFileSync(path.join(value.runtimeRoot, 'ui/paperclip-core.iife.js'), 'drift')
    }
    fs.writeFileSync(
      path.join(value.runtimeRoot, 'runtime-manifest.json'),
      `${canonicalJson(value.manifest)}\n`
    )
    await assert.rejects(
      createPackagedRuntimeAuthority({
        arch: 'arm64',
        catalog: value.catalog,
        inspectExecutable: async ({ destination }) => ({
          arch: 'arm64',
          destination,
          dynamicDependencies: [],
          format: 'mach-o',
          platform: 'darwin'
        }),
        platform: 'darwin',
        registry: value.registry,
        runtimeRoot: value.runtimeRoot,
        sourceLock: value.sourceLock,
        worldManifest: {
          protocolVersion: 1,
          bundle: {
            runtimeManifestDigest: '0'.repeat(64),
            sourceLockDigest: value.sourceLockDigest,
            sha256: sha256(value.iife),
            size: value.iife.length
          }
        }
      }),
      (error) => error?.code?.startsWith('PACKAGED_RUNTIME_')
    )
  }
})
