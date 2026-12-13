import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PaperclipManager } from '../../../src/main/paperclip/PaperclipManager.js'
import { createPackagedRuntimeManagerDriver } from '../../../src/main/paperclip/PackagedRuntimeManagerDriver.js'
import { createProductionManagedCliAuthorityComposition } from '../../../src/main/paperclip/agentCliCompatibilityLock.js'
import { verifyPackagedRuntimeDirectory } from '../../../src/main/paperclip/runtimeManifest.js'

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

function supervisorSource() {
  return `
import crypto from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const startTime = (pid) => String(Date.parse(execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
  encoding: 'utf8', env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }, shell: false
}).trim()))
const readExact = (fd, size) => {
  const bytes = Buffer.alloc(size)
  let offset = 0
  while (offset < size) {
    const count = fs.readSync(fd, bytes, offset, size - offset, null)
    if (count === 0) throw new Error('unexpected eof')
    offset += count
  }
  return bytes
}
const readFrame = () => {
  const size = readExact(6, 4).readUInt32BE(0)
  const bytes = readExact(6, size)
  return { bytes, frame: JSON.parse(bytes.toString('utf8')) }
}
const acknowledge = ({ bytes, frame }) => fs.writeSync(7, JSON.stringify({
  schemaVersion: 1,
  kind: frame.kind,
  sequence: frame.sequence,
  status: 'accepted',
  frameDigest: crypto.createHash('sha256').update(bytes).digest('hex')
}) + '\\n')

const launch = JSON.parse(fs.readFileSync(3, 'utf8'))
const guard = fs.readFileSync(5)
if (guard.length !== 32) process.exit(31)
guard.fill(0)
const configured = readFrame()
acknowledge(configured)
const tracePath = path.join(launch.userDataRoot, 'managed-cli-authority-trace.jsonl')
fs.appendFileSync(tracePath, JSON.stringify({ kind: configured.frame.kind }) + '\\n')

const childEnv = { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
const server = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { env: childEnv, stdio: 'ignore' })
const postgres = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { env: childEnv, stdio: 'ignore' })
process.stdout.write(JSON.stringify({
  schemaVersion: 1,
  status: 'ready',
  supervisor: { pid: process.pid, startTime: startTime(process.pid) },
  server: { pid: server.pid, startTime: startTime(server.pid) },
  postgres: { pid: postgres.pid, startTime: startTime(postgres.pid) },
  pgid: process.pid
}) + '\\n')

let buffered = Buffer.alloc(0)
const authorityInput = fs.createReadStream(null, { fd: 6, autoClose: true })
authorityInput.on('data', (chunk) => {
  buffered = Buffer.concat([buffered, chunk])
  while (buffered.length >= 4) {
    const size = buffered.readUInt32BE(0)
    if (buffered.length < size + 4) return
    const bytes = buffered.subarray(4, size + 4)
    buffered = buffered.subarray(size + 4)
    const frame = JSON.parse(bytes.toString('utf8'))
    acknowledge({ bytes, frame })
    fs.appendFileSync(tracePath, JSON.stringify({
      kind: frame.kind,
      cliId: frame.authority?.cliId ?? null
    }) + '\\n')
  }
})

const control = fs.createReadStream(null, { fd: 4, autoClose: true })
const stop = () => {
  for (const child of [server, postgres]) {
    try { child.kill('SIGTERM') } catch {}
  }
  setTimeout(() => process.exit(0), 40)
}
control.once('data', stop)
control.once('end', stop)
control.once('error', stop)
`
}

function write(root, relativePath, bytes, mode = 0o644, kind = 'runtime-file') {
  const destination = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes, { mode })
  return {
    executable: mode === 0o755,
    kind,
    path: relativePath,
    sha256: sha256(bytes),
    size: bytes.length
  }
}

function codexFixture(runtimeRoot) {
  const platformPackage =
    process.arch === 'arm64' ? '@openai/codex-darwin-arm64' : '@openai/codex-darwin-x64'
  const vendorTriple = process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'
  const relativePath = `server/node_modules/${platformPackage}/vendor/${vendorTriple}/bin/codex`
  const callsPath = path.join(runtimeRoot, 'codex-probe-calls.txt')
  const bytes = Buffer.from(
    `#!/bin/sh\nprintf '%s\\n' "$1" >> '${callsPath}'\n` +
      `if [ "$1" = "--version" ]; then printf 'codex-cli 0.145.0\\n'; exit 0; fi\n` +
      `if [ "$1" = "--help" ]; then printf 'Codex CLI\\nUsage: codex [OPTIONS]\\n'; exit 0; fi\n` +
      `exit 64\n`
  )
  const repository = {
    type: 'git',
    url: 'git+https://github.com/openai/codex.git',
    directory: 'codex-cli'
  }
  const files = [
    write(runtimeRoot, relativePath, bytes, 0o755, 'executable'),
    write(
      runtimeRoot,
      `server/node_modules/${platformPackage}/package.json`,
      Buffer.from(
        JSON.stringify({
          name: '@openai/codex',
          version: `0.145.0-darwin-${process.arch}`,
          license: 'Apache-2.0',
          os: ['darwin'],
          cpu: [process.arch],
          repository
        })
      )
    ),
    write(
      runtimeRoot,
      'server/node_modules/@openai/codex/package.json',
      Buffer.from(
        JSON.stringify({
          name: '@openai/codex',
          version: '0.145.0',
          license: 'Apache-2.0',
          bin: { codex: 'bin/codex.js' },
          repository,
          optionalDependencies: {
            [platformPackage]: `npm:@openai/codex@0.145.0-darwin-${process.arch}`
          }
        })
      )
    )
  ]
  return { artifactDigest: sha256(bytes), callsPath, files, relativePath }
}

async function createFixture(t) {
  const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-production-cli-authority-'))
  const runtimeRoot = path.join(root, 'runtime')
  const userDataRoot = path.join(root, 'user-data')
  fs.mkdirSync(path.join(runtimeRoot, 'bin'), { recursive: true })
  fs.mkdirSync(userDataRoot, { recursive: true })
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))

  fs.linkSync(process.execPath, path.join(runtimeRoot, 'bin/node'))
  fs.linkSync(process.execPath, path.join(runtimeRoot, 'bin/postgres'))
  const nodeBytes = fs.readFileSync(process.execPath)
  const codex = codexFixture(runtimeRoot)
  const iife = Buffer.from('(function(){globalThis.PaperclipCore={version:1}})();\n')
  const files = [
    {
      executable: true,
      kind: 'executable',
      path: 'bin/node',
      sha256: sha256(nodeBytes),
      size: nodeBytes.length
    },
    {
      executable: true,
      kind: 'executable',
      path: 'bin/postgres',
      sha256: sha256(nodeBytes),
      size: nodeBytes.length
    },
    write(runtimeRoot, 'bin/paperclip-supervisor.mjs', Buffer.from(supervisorSource()), 0o755, 'supervisor'),
    write(runtimeRoot, 'server/dist/index.js', Buffer.from('export const server = true\n'), 0o644, 'server-entry'),
    write(runtimeRoot, 'ui/paperclip-core.iife.js', iife, 0o644, 'ui-iife'),
    ...codex.files
  ].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))

  const sourceLock = {
    schemaVersion: 11,
    lockEpoch: 11,
    state: 'complete',
    source: {
      remote: 'https://example.test/paperclip.git',
      commit: 'a'.repeat(40),
      tree: 'b'.repeat(40)
    },
    patches: [{ file: 'vendor/paperclip/patches/1010.patch', sha256: 'c'.repeat(64) }],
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
  const manifest = {
    schemaVersion: 1,
    protocolVersion: 1,
    platform: 'darwin',
    arch: process.arch,
    source: sourceLock.source,
    sourceLockDigest: sha256(Buffer.from(canonicalJson(sourceLock))),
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
  fs.writeFileSync(path.join(runtimeRoot, 'runtime-manifest.json'), `${canonicalJson(manifest)}\n`)
  const catalog = {
    schemaVersion: 1,
    protocolVersion: 1,
    catalogVersion: 2,
    sourceTree: sourceLock.source.tree,
    operations: []
  }
  const receipt = await verifyPackagedRuntimeDirectory({
    catalog,
    inspectExecutable: async ({ destination }) => ({
      arch: process.arch,
      architectures: [process.arch],
      destination,
      dynamicDependencies: [],
      format: 'mach-o',
      platform: 'darwin'
    }),
    runtimeRoot,
    sourceLock,
    target: { platform: 'darwin', arch: process.arch }
  })
  const compatibilityLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-agent-cli.lock.json'), 'utf8')
  )
  return {
    catalog,
    codex,
    compatibilityLock,
    manifest,
    receipt,
    runtimeRoot,
    sourceLock,
    userDataRoot
  }
}

test('production composition provisions fixed CLI authority before any agent request', { timeout: 20_000 }, async (t) => {
  assert.equal(typeof createProductionManagedCliAuthorityComposition, 'function')
  const fixture = await createFixture(t)
  const managedCliAuthority = createProductionManagedCliAuthorityComposition({
    compatibilityLock: fixture.compatibilityLock,
    runtimeManifest: fixture.manifest,
    runtimeRoot: fixture.runtimeRoot,
    target: { platform: 'darwin', arch: process.arch }
  })
  const driver = createPackagedRuntimeManagerDriver({
    catalog: fixture.catalog,
    managedCliAuthority,
    receipt: fixture.receipt,
    reverifyRuntime: async () => fixture.receipt,
    runtimeManifest: fixture.manifest,
    runtimeRoot: fixture.runtimeRoot,
    sourceLock: fixture.sourceLock,
    userDataRoot: fixture.userDataRoot
  })
  const manager = PaperclipManager.create(fixture.receipt, driver)

  try {
    await manager.ensureReady()
    assert.deepEqual(driver.requestAuthority(), {
      status: 'ready',
      clis: {
        claude: { cliId: 'claude', status: 'verified', reason: null },
        codex: { cliId: 'codex', status: 'verified', reason: null }
      }
    })
    assert.deepEqual(
      fs
        .readFileSync(path.join(fixture.userDataRoot, 'managed-cli-authority-trace.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
      [
        { kind: 'configure' },
        { kind: 'authority', cliId: 'claude' },
        { kind: 'authority', cliId: 'codex' }
      ]
    )
    assert.deepEqual(fs.readFileSync(fixture.codex.callsPath, 'utf8').trim().split('\n'), [
      '--version',
      '--help'
    ])
    assert.doesNotMatch(
      JSON.stringify(driver.requestAuthority()),
      /path|command|argv|cwd|env|digest|nonce|token/i
    )

    await manager.ensureReady()
    assert.equal(
      fs
        .readFileSync(path.join(fixture.userDataRoot, 'managed-cli-authority-trace.jsonl'), 'utf8')
        .trim()
        .split('\n').length,
      3
    )
  } finally {
    await manager.stop()
  }
  assert.equal(driver.activeProcessCount(), 0)
})
