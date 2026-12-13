import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import zlib from 'node:zlib'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bootstrapPath = path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs')

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha512Integrity(bytes) {
  return `sha512-${crypto.createHash('sha512').update(bytes).digest('base64')}`
}

function writeString(buffer, offset, length, value) {
  buffer.write(value, offset, Math.min(length, Buffer.byteLength(value)), 'utf8')
}

function writeOctal(buffer, offset, length, value) {
  const encoded = `${value.toString(8).padStart(length - 1, '0')}\0`
  writeString(buffer, offset, length, encoded)
}

function createTarEntry(name, contents) {
  const bytes = Buffer.from(contents)
  const header = Buffer.alloc(512)
  writeString(header, 0, 100, name)
  writeOctal(header, 100, 8, 0o644)
  writeOctal(header, 108, 8, 0)
  writeOctal(header, 116, 8, 0)
  writeOctal(header, 124, 12, bytes.length)
  writeOctal(header, 136, 12, 0)
  header.fill(0x20, 148, 156)
  header[156] = '0'.charCodeAt(0)
  writeString(header, 257, 6, 'ustar\0')
  writeString(header, 263, 2, '00')
  const checksum = header.reduce((sum, byte) => sum + byte, 0)
  writeString(header, 148, 8, `${checksum.toString(8).padStart(6, '0')}\0 `)
  const padding = Buffer.alloc((512 - (bytes.length % 512)) % 512)
  return Buffer.concat([header, bytes, padding])
}

function createPnpmArtifact() {
  const cliSource = [
    "'use strict'",
    "const { spawnSync } = require('node:child_process')",
    "const argv = process.argv.slice(2)",
    "if (argv.length === 1 && argv[0] === '--version') {",
    "  process.stdout.write('9.15.4\\n')",
    "} else if (argv.length === 2 && argv[0] === 'run' && argv[1] === 'nested-probe') {",
    "  const nested = spawnSync('pnpm', ['--version'], { encoding: 'utf8', shell: false })",
    "  if (nested.error) throw nested.error",
    "  process.stdout.write(nested.stdout)",
    "  process.stderr.write(nested.stderr)",
    "  process.exitCode = nested.status",
    '} else {',
    "  process.stdout.write(`${JSON.stringify({ argv, version: '9.15.4' })}\\n`)",
    '}',
    ''
  ].join('\n')
  const packageJson = '{"name":"pnpm","version":"9.15.4","bin":{"pnpm":"bin/pnpm.cjs"}}\n'
  const tar = Buffer.concat([
    createTarEntry('package/bin/pnpm.cjs', cliSource),
    createTarEntry('package/package.json', packageJson),
    Buffer.alloc(1024)
  ])
  return zlib.gzipSync(tar, { level: 9, mtime: 0 })
}

function createLock(artifact) {
  return {
    artifact: {
      entrypoint: 'package/bin/pnpm.cjs',
      integrity: sha512Integrity(artifact),
      sha256: sha256(artifact),
      size: artifact.length,
      url: 'https://registry.npmjs.org/pnpm/-/pnpm-9.15.4.tgz'
    },
    packageName: 'pnpm',
    publisher: {
      identity: 'pnpm-release-fixture',
      provenanceType: 'npm-registry-metadata',
      provenanceUrl: 'https://registry.npmjs.org/pnpm/9.15.4',
      registry: 'https://registry.npmjs.org'
    },
    schemaVersion: 1,
    version: '9.15.4'
  }
}

function writeExecutable(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents, { encoding: 'utf8', mode: 0o755 })
  fs.chmodSync(file, 0o755)
}

test('boots only the integrity-pinned pnpm 9.15.4 artifact in online and offline modes', async () => {
  assert.equal(fs.existsSync(bootstrapPath), true, 'missing scripts/paperclip/bootstrap-pnpm.mjs')
  const bootstrap = await import(pathToFileURL(bootstrapPath).href)

  assert.equal(bootstrap.PINNED_PNPM_VERSION, '9.15.4')
  assert.deepEqual(bootstrap.parseArguments(['--mode=online', '--version']), {
    argv: ['--version'],
    mode: 'online'
  })
  assert.deepEqual(
    bootstrap.parseArguments([
      '--mode=offline',
      '--',
      'install',
      '--offline',
      '--frozen-lockfile'
    ]),
    {
      argv: ['install', '--offline', '--frozen-lockfile'],
      mode: 'offline'
    }
  )
  for (const argv of [
    [],
    ['--version'],
    ['--mode=latest', '--version'],
    ['--mode=online'],
    ['--mode=online', '--version', 'extra'],
    ['--mode=online', '--']
  ]) {
    assert.throws(
      () => bootstrap.parseArguments(argv),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }

  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-pnpm-bootstrap-'))
  try {
    const artifact = createPnpmArtifact()
    const lock = createLock(artifact)
    assert.deepEqual(bootstrap.validateBootstrapLock(lock), lock)

    for (const mutate of [
      (candidate) => {
        candidate.version = '10.0.0'
      },
      (candidate) => {
        candidate.artifact.url = 'https://registry.npmjs.org/pnpm/-/latest.tgz'
      },
      (candidate) => {
        candidate.artifact.integrity = 'sha512-placeholder'
      },
      (candidate) => {
        candidate.publisher.provenanceUrl = 'https://registry.npmjs.org/pnpm/latest'
      },
      (candidate) => {
        candidate.extra = true
      }
    ]) {
      const candidate = structuredClone(lock)
      mutate(candidate)
      assert.throws(
        () => bootstrap.validateBootstrapLock(candidate),
        (error) => error?.code === 'INVALID_BOOTSTRAP_LOCK'
      )
    }

    const fakeBin = path.join(fixtureRoot, 'fake-bin')
    const pathPnpmSentinel = path.join(fixtureRoot, 'path-pnpm-was-called')
    writeExecutable(
      path.join(fakeBin, 'pnpm'),
      [
        `#!${process.execPath}`,
        "const fs = require('node:fs')",
        "fs.writeFileSync(process.env.PNPM_SENTINEL, 'called')",
        "process.stdout.write('10.0.0\\n')",
        ''
      ].join('\n')
    )
    const environment = {
      PATH: fakeBin,
      PNPM_SENTINEL: pathPnpmSentinel
    }
    const cacheRoot = path.join(fixtureRoot, 'cache')
    const expectedCachePath = path.join(
      cacheRoot,
      'sha256',
      lock.artifact.sha256,
      'pnpm-9.15.4.tgz'
    )
    const downloads = []
    const online = await bootstrap.runPinnedPnpm(
      {
        argv: ['--version'],
        cacheRoot,
        environment,
        lock,
        mode: 'online'
      },
      {
        async downloadDriver(request) {
          downloads.push(request)
          return Buffer.from(artifact)
        }
      }
    )
    assert.deepEqual(downloads, [
      {
        expectedBytes: artifact.length,
        url: lock.artifact.url
      }
    ])
    assert.deepEqual(
      {
        artifact: online.artifact,
        exitCode: online.exitCode,
        mode: online.mode,
        stderr: online.stderr,
        stdout: online.stdout,
        toolchain: online.toolchain,
        version: online.version
      },
      {
        artifact: {
          cachePath: expectedCachePath,
          sha256: lock.artifact.sha256,
          source: 'download'
        },
        exitCode: 0,
        mode: 'online',
        stderr: '',
        stdout: '9.15.4\n',
        toolchain: {
          cleaned: true,
          isolated: true
        },
        version: '9.15.4'
      }
    )
    assert.deepEqual(fs.readFileSync(expectedCachePath), artifact)
    assert.equal(fs.existsSync(pathPnpmSentinel), false, 'PATH pnpm 10 must never be invoked')

    const offline = await bootstrap.runPinnedPnpm(
      {
        argv: ['--version'],
        cacheRoot,
        environment,
        lock,
        mode: 'offline'
      },
      {
        downloadDriver() {
          assert.fail('offline mode must not invoke the download driver')
        }
      }
    )
    assert.equal(offline.stdout, online.stdout)
    assert.equal(offline.version, online.version)
    assert.equal(offline.artifact.source, 'cache')
    assert.equal(fs.existsSync(pathPnpmSentinel), false)

    const forwarded = await bootstrap.runPinnedPnpm(
      {
        argv: ['install', '--offline', '--frozen-lockfile'],
        cacheRoot,
        environment,
        lock,
        mode: 'offline'
      },
      {
        downloadDriver() {
          assert.fail('cached forwarded execution must not download')
        }
      }
    )
    assert.deepEqual(JSON.parse(forwarded.stdout), {
      argv: ['install', '--offline', '--frozen-lockfile'],
      version: '9.15.4'
    })

    const nested = await bootstrap.runPinnedPnpm(
      {
        argv: ['run', 'nested-probe'],
        cacheRoot,
        environment,
        lock,
        mode: 'offline'
      },
      {
        downloadDriver() {
          assert.fail('cached nested execution must not download')
        }
      }
    )
    assert.equal(nested.exitCode, 0)
    assert.equal(nested.stdout, '9.15.4\n')
    assert.equal(fs.existsSync(pathPnpmSentinel), false, 'nested pnpm must use the pinned shim')

    const emptyCacheRoot = path.join(fixtureRoot, 'empty-cache')
    await assert.rejects(
      () =>
        bootstrap.runPinnedPnpm(
          {
            argv: ['--version'],
            cacheRoot: emptyCacheRoot,
            environment,
            lock,
            mode: 'offline'
          },
          {
            downloadDriver() {
              assert.fail('offline cache miss must not download')
            }
          }
        ),
      (error) => error?.code === 'OFFLINE_CACHE_MISS'
    )

    fs.writeFileSync(expectedCachePath, Buffer.from('tampered'))
    await assert.rejects(
      () =>
        bootstrap.runPinnedPnpm(
          {
            argv: ['--version'],
            cacheRoot,
            environment,
            lock,
            mode: 'offline'
          },
          {
            downloadDriver() {
              assert.fail('tampered offline cache must not download')
            }
          }
        ),
      (error) => error?.code === 'CACHE_DIGEST_MISMATCH'
    )
  } finally {
    fs.rmSync(fixtureRoot, { force: true, recursive: true })
  }
})
