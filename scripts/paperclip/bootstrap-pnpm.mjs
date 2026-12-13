#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import zlib from 'node:zlib'

export const PINNED_PNPM_VERSION = '9.15.4'

const MAX_ARTIFACT_BYTES = 128 * 1024 * 1024
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024
const OFFICIAL_ARTIFACT_URL =
  'https://registry.npmjs.org/pnpm/-/pnpm-9.15.4.tgz'
const OFFICIAL_METADATA_URL = 'https://registry.npmjs.org/pnpm/9.15.4'
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org'
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const PLACEHOLDER_PATTERN = /(?:placeholder|unknown|tbd|todo|latest)/i

class PnpmBootstrapError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PnpmBootstrapError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PnpmBootstrapError(code, message)
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertExactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('INVALID_BOOTSTRAP_LOCK', `${label} must be an object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('INVALID_BOOTSTRAP_LOCK', `${label} has unknown or missing keys`)
  }
}

function isExactSha512Integrity(value) {
  if (typeof value !== 'string' || !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(value)) return false
  try {
    return Buffer.from(value.slice('sha512-'.length), 'base64').length === 64
  } catch {
    return false
  }
}

export function validateBootstrapLock(lock) {
  assertExactKeys(
    lock,
    ['artifact', 'packageName', 'publisher', 'schemaVersion', 'version'],
    'bootstrap lock'
  )
  assertExactKeys(
    lock.artifact,
    ['entrypoint', 'integrity', 'sha256', 'size', 'url'],
    'bootstrap lock artifact'
  )
  assertExactKeys(
    lock.publisher,
    ['identity', 'provenanceType', 'provenanceUrl', 'registry'],
    'bootstrap lock publisher'
  )

  if (
    lock.schemaVersion !== 1 ||
    lock.packageName !== 'pnpm' ||
    lock.version !== PINNED_PNPM_VERSION ||
    lock.artifact.url !== OFFICIAL_ARTIFACT_URL ||
    lock.artifact.entrypoint !== 'package/bin/pnpm.cjs' ||
    !isExactSha512Integrity(lock.artifact.integrity) ||
    !SHA256_PATTERN.test(lock.artifact.sha256) ||
    !Number.isSafeInteger(lock.artifact.size) ||
    lock.artifact.size <= 0 ||
    lock.artifact.size > MAX_ARTIFACT_BYTES ||
    lock.publisher.registry !== OFFICIAL_REGISTRY ||
    lock.publisher.provenanceType !== 'npm-registry-metadata' ||
    lock.publisher.provenanceUrl !== OFFICIAL_METADATA_URL ||
    typeof lock.publisher.identity !== 'string' ||
    lock.publisher.identity.length === 0 ||
    PLACEHOLDER_PATTERN.test(lock.publisher.identity)
  ) {
    fail('INVALID_BOOTSTRAP_LOCK', 'pnpm bootstrap lock is not exact and immutable')
  }

  return lock
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('INVALID_ARGUMENTS', 'Arguments must be an array of strings')
  }
  if (argv.length < 2 || !new Set(['--mode=online', '--mode=offline']).has(argv[0])) {
    fail('INVALID_ARGUMENTS', 'First argument must be --mode=online or --mode=offline')
  }
  const mode = argv[0].slice('--mode='.length)
  if (argv.length === 2 && argv[1] === '--version') {
    return { argv: ['--version'], mode }
  }
  if (
    argv[1] !== '--' ||
    argv.length < 3 ||
    argv.slice(2).some((argument) => argument.length === 0 || argument.includes('\0'))
  ) {
    fail('INVALID_ARGUMENTS', 'Forwarded pnpm argv must follow a standalone -- delimiter')
  }
  return { argv: argv.slice(2), mode }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha512Integrity(bytes) {
  return `sha512-${crypto.createHash('sha512').update(bytes).digest('base64')}`
}

function verifyDownloadedArtifact(bytes, lock) {
  if (!Buffer.isBuffer(bytes)) fail('INVALID_DOWNLOAD_RESULT', 'Download driver must return bytes')
  if (bytes.length !== lock.artifact.size) {
    fail('ARTIFACT_SIZE_MISMATCH', 'Downloaded pnpm artifact size does not match the lock')
  }
  if (sha256(bytes) !== lock.artifact.sha256) {
    fail('ARTIFACT_DIGEST_MISMATCH', 'Downloaded pnpm artifact SHA-256 does not match the lock')
  }
  if (sha512Integrity(bytes) !== lock.artifact.integrity) {
    fail('ARTIFACT_INTEGRITY_MISMATCH', 'Downloaded pnpm artifact integrity does not match the lock')
  }
}

function verifyCachedArtifact(bytes, lock) {
  try {
    verifyDownloadedArtifact(bytes, lock)
  } catch {
    fail('CACHE_DIGEST_MISMATCH', 'Cached pnpm artifact does not match the locked bytes')
  }
}

function artifactCachePath(cacheRoot, lock) {
  if (typeof cacheRoot !== 'string' || cacheRoot.length === 0) {
    fail('INVALID_ARGUMENTS', 'cacheRoot must be a non-empty path')
  }
  return path.join(
    path.resolve(cacheRoot),
    'sha256',
    lock.artifact.sha256,
    `pnpm-${PINNED_PNPM_VERSION}.tgz`
  )
}

function fsyncDirectory(directory) {
  const descriptor = fs.openSync(directory, 'r')
  try {
    fs.fsyncSync(descriptor)
  } finally {
    fs.closeSync(descriptor)
  }
}

function writeCacheAtomically(target, bytes) {
  const directory = path.dirname(target)
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const temporary = path.join(
    directory,
    `.pnpm-${process.pid}-${crypto.randomBytes(12).toString('hex')}.tmp`
  )
  const descriptor = fs.openSync(temporary, 'wx', 0o600)
  try {
    fs.writeFileSync(descriptor, bytes)
    fs.fsyncSync(descriptor)
  } finally {
    fs.closeSync(descriptor)
  }
  try {
    fs.renameSync(temporary, target)
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error
    fs.unlinkSync(temporary)
  }
  fsyncDirectory(directory)
}

async function defaultDownloadDriver({ expectedBytes, url }) {
  return await new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { accept: 'application/octet-stream' } }, (response) => {
      if (response.statusCode !== 200) {
        response.resume()
        reject(new PnpmBootstrapError('ARTIFACT_DOWNLOAD_FAILED', `Unexpected HTTP ${response.statusCode}`))
        return
      }
      if (response.headers.location !== undefined) {
        response.resume()
        reject(new PnpmBootstrapError('ARTIFACT_REDIRECT_FORBIDDEN', 'Artifact redirects are forbidden'))
        return
      }
      const contentLength = Number(response.headers['content-length'])
      if (Number.isFinite(contentLength) && contentLength !== expectedBytes) {
        response.resume()
        reject(new PnpmBootstrapError('ARTIFACT_SIZE_MISMATCH', 'Artifact Content-Length drifted'))
        return
      }
      const chunks = []
      let received = 0
      response.on('data', (chunk) => {
        received += chunk.length
        if (received > expectedBytes || received > MAX_ARTIFACT_BYTES) {
          request.destroy(new PnpmBootstrapError('ARTIFACT_SIZE_MISMATCH', 'Artifact exceeded locked size'))
          return
        }
        chunks.push(chunk)
      })
      response.on('end', () => resolve(Buffer.concat(chunks)))
    })
    request.setTimeout(30_000, () => {
      request.destroy(new PnpmBootstrapError('ARTIFACT_DOWNLOAD_TIMEOUT', 'Artifact download timed out'))
    })
    request.on('error', reject)
  })
}

async function acquireArtifact({ cacheRoot, downloadDriver, lock, mode }) {
  const cachePath = artifactCachePath(cacheRoot, lock)
  if (fs.existsSync(cachePath)) {
    const bytes = fs.readFileSync(cachePath)
    verifyCachedArtifact(bytes, lock)
    return { bytes, cachePath, source: 'cache' }
  }
  if (mode === 'offline') {
    fail('OFFLINE_CACHE_MISS', 'Pinned pnpm artifact is absent from the offline cache')
  }
  const bytes = await downloadDriver({
    expectedBytes: lock.artifact.size,
    url: lock.artifact.url
  })
  verifyDownloadedArtifact(bytes, lock)
  writeCacheAtomically(cachePath, bytes)
  const cachedBytes = fs.readFileSync(cachePath)
  verifyCachedArtifact(cachedBytes, lock)
  return { bytes: cachedBytes, cachePath, source: 'download' }
}

function readNullTerminatedString(buffer, start, length) {
  const slice = buffer.subarray(start, start + length)
  const zero = slice.indexOf(0)
  return slice.subarray(0, zero === -1 ? slice.length : zero).toString('utf8')
}

function readTarOctal(buffer, start, length, label) {
  const raw = readNullTerminatedString(buffer, start, length).trim()
  if (!/^[0-7]+$/.test(raw)) fail('INVALID_PNPM_ARCHIVE', `Invalid tar ${label}`)
  const value = Number.parseInt(raw, 8)
  if (!Number.isSafeInteger(value) || value < 0) fail('INVALID_PNPM_ARCHIVE', `Unsafe tar ${label}`)
  return value
}

function validateTarChecksum(header) {
  const expected = readTarOctal(header, 148, 8, 'checksum')
  const candidate = Buffer.from(header)
  candidate.fill(0x20, 148, 156)
  const actual = candidate.reduce((sum, byte) => sum + byte, 0)
  if (actual !== expected) fail('INVALID_PNPM_ARCHIVE', 'Tar header checksum mismatch')
}

function requireSafeArchivePath(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value)
  ) {
    fail('INVALID_PNPM_ARCHIVE', 'Tar entry path is unsafe')
  }
  const normalized = path.posix.normalize(value)
  if (normalized !== value || normalized === '..' || normalized.startsWith('../')) {
    fail('INVALID_PNPM_ARCHIVE', 'Tar entry escaped the isolated toolchain')
  }
  return normalized.replace(/\/$/, '')
}

function resolveArchivePath(root, archivePath) {
  const safe = requireSafeArchivePath(archivePath)
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(resolvedRoot, ...safe.split('/'))
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    fail('INVALID_PNPM_ARCHIVE', 'Tar entry escaped the isolated toolchain')
  }
  return resolved
}

function parsePaxRecords(bytes) {
  const records = {}
  let offset = 0
  while (offset < bytes.length) {
    const space = bytes.indexOf(0x20, offset)
    if (space === -1) fail('INVALID_PNPM_ARCHIVE', 'Malformed PAX record length')
    const length = Number.parseInt(bytes.subarray(offset, space).toString('ascii'), 10)
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > bytes.length) {
      fail('INVALID_PNPM_ARCHIVE', 'Malformed PAX record')
    }
    const record = bytes.subarray(space + 1, offset + length - 1).toString('utf8')
    const equals = record.indexOf('=')
    if (equals <= 0) fail('INVALID_PNPM_ARCHIVE', 'Malformed PAX key/value')
    records[record.slice(0, equals)] = record.slice(equals + 1)
    offset += length
  }
  return records
}

function extractArtifact(artifact, destination, entrypoint) {
  let tar
  try {
    tar = zlib.gunzipSync(artifact, { maxOutputLength: MAX_UNPACKED_BYTES })
  } catch {
    fail('INVALID_PNPM_ARCHIVE', 'pnpm artifact is not a bounded gzip archive')
  }
  const written = new Set()
  let offset = 0
  let nextPax = null
  let nextLongPath = null

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    validateTarChecksum(header)
    const headerSize = readTarOctal(header, 124, 12, 'size')
    const dataStart = offset + 512
    const dataEnd = dataStart + headerSize
    if (dataEnd > tar.length) fail('INVALID_PNPM_ARCHIVE', 'Tar entry exceeds archive bounds')
    const data = tar.subarray(dataStart, dataEnd)
    const type = String.fromCharCode(header[156] || 0)
    const name = readNullTerminatedString(header, 0, 100)
    const prefix = readNullTerminatedString(header, 345, 155)
    const headerPath = prefix.length === 0 ? name : `${prefix}/${name}`

    if (type === 'x' || type === 'g') {
      const pax = parsePaxRecords(data)
      if (type === 'x') nextPax = pax
    } else if (type === 'L') {
      nextLongPath = readNullTerminatedString(data, 0, data.length)
    } else if (type === '0' || type === '\0' || type === '5') {
      const archivePath = nextPax?.path ?? nextLongPath ?? headerPath
      nextPax = null
      nextLongPath = null
      const safePath = requireSafeArchivePath(archivePath)
      if (written.has(safePath)) fail('INVALID_PNPM_ARCHIVE', `Duplicate tar entry: ${safePath}`)
      written.add(safePath)
      const target = resolveArchivePath(destination, safePath)
      if (type === '5') {
        fs.mkdirSync(target, { mode: 0o700, recursive: true })
      } else {
        fs.mkdirSync(path.dirname(target), { mode: 0o700, recursive: true })
        fs.writeFileSync(target, data, { mode: 0o600, flag: 'wx' })
      }
    } else {
      fail('INVALID_PNPM_ARCHIVE', `Unsupported tar entry type: ${type}`)
    }

    offset = dataStart + Math.ceil(headerSize / 512) * 512
  }

  const executable = resolveArchivePath(destination, entrypoint)
  if (!fs.existsSync(executable) || !fs.statSync(executable).isFile()) {
    fail('INVALID_PNPM_ARCHIVE', 'Locked pnpm entrypoint is missing from the artifact')
  }
  return executable
}

function executePnpm(executable, argv, environment, workingDirectory) {
  const shimDirectory = path.join(path.dirname(path.dirname(executable)), '.githave-bin')
  fs.mkdirSync(shimDirectory, { mode: 0o700, recursive: true })
  const wrapperSource = [
    `#!${process.execPath}`,
    `process.argv[1] = ${JSON.stringify(executable)}`,
    `require(${JSON.stringify(executable)})`,
    ''
  ].join('\n')
  const wrapperPath = path.join(shimDirectory, 'pnpm')
  if (fs.existsSync(wrapperPath)) {
    if (fs.readFileSync(wrapperPath, 'utf8') !== wrapperSource) {
      fail('PNPM_SHIM_DRIFT', 'Pinned pnpm shim changed during execution')
    }
  } else {
    fs.writeFileSync(wrapperPath, wrapperSource, { mode: 0o700, flag: 'wx' })
  }
  fs.chmodSync(wrapperPath, 0o700)
  if (process.platform === 'win32') {
    const unsafeWindowsLauncher = /[\r\n"&|<>^%!]/
    if (unsafeWindowsLauncher.test(process.execPath) || unsafeWindowsLauncher.test(executable)) {
      fail('PNPM_SHIM_PATH_UNSAFE', 'Pinned pnpm shim path cannot be represented safely')
    }
    const windowsWrapperPath = path.join(shimDirectory, 'pnpm.cmd')
    const windowsWrapperSource = `@"${process.execPath}" "${executable}" %*\r\n`
    if (fs.existsSync(windowsWrapperPath)) {
      if (fs.readFileSync(windowsWrapperPath, 'utf8') !== windowsWrapperSource) {
        fail('PNPM_SHIM_DRIFT', 'Pinned Windows pnpm shim changed during execution')
      }
    } else {
      fs.writeFileSync(windowsWrapperPath, windowsWrapperSource, { mode: 0o700, flag: 'wx' })
    }
  }
  const inheritedPath = typeof environment.PATH === 'string' ? environment.PATH : ''
  const executionEnvironment = {
    ...environment,
    PATH:
      inheritedPath.length === 0
        ? shimDirectory
        : `${shimDirectory}${path.delimiter}${inheritedPath}`
  }
  const child = spawnSync(process.execPath, [executable, ...argv], {
    cwd: workingDirectory,
    encoding: 'utf8',
    env: executionEnvironment,
    maxBuffer: 64 * 1024 * 1024,
    shell: false
  })
  return {
    exitCode: Number.isInteger(child.status) ? child.status : 1,
    stderr: child.stderr ?? child.error?.message ?? '',
    stdout: child.stdout ?? ''
  }
}

export async function runPinnedPnpm(
  {
    argv,
    cacheRoot,
    environment = process.env,
    lock,
    mode,
    workingDirectory = process.cwd()
  } = {},
  { downloadDriver = defaultDownloadDriver } = {}
) {
  validateBootstrapLock(lock)
  if (
    !new Set(['online', 'offline']).has(mode) ||
    !Array.isArray(argv) ||
    argv.length === 0 ||
    argv.some((argument) => typeof argument !== 'string' || argument.includes('\0')) ||
    !isPlainObject(environment) ||
    typeof workingDirectory !== 'string' ||
    workingDirectory.length === 0 ||
    typeof downloadDriver !== 'function'
  ) {
    fail('INVALID_ARGUMENTS', 'runPinnedPnpm received invalid arguments')
  }

  const artifact = await acquireArtifact({ cacheRoot, downloadDriver, lock, mode })
  const isolatedDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-pnpm-toolchain-'))
  let report
  try {
    const executable = extractArtifact(artifact.bytes, isolatedDirectory, lock.artifact.entrypoint)
    const versionResult = executePnpm(executable, ['--version'], environment, workingDirectory)
    if (versionResult.exitCode !== 0 || versionResult.stdout.trim() !== PINNED_PNPM_VERSION) {
      fail('PNPM_VERSION_MISMATCH', 'Verified pnpm artifact did not report version 9.15.4')
    }
    const execution =
      argv.length === 1 && argv[0] === '--version'
        ? versionResult
        : executePnpm(executable, argv, environment, workingDirectory)
    report = {
      artifact: {
        cachePath: artifact.cachePath,
        sha256: lock.artifact.sha256,
        source: artifact.source
      },
      exitCode: execution.exitCode,
      mode,
      stderr: execution.stderr,
      stdout: execution.stdout,
      toolchain: {
        cleaned: false,
        isolated: true
      },
      version: PINNED_PNPM_VERSION
    }
  } finally {
    fs.rmSync(isolatedDirectory, { force: true, recursive: true })
    if (report !== undefined) report.toolchain.cleaned = !fs.existsSync(isolatedDirectory)
  }
  return report
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  try {
    const selection = parseArguments(process.argv.slice(2))
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const lock = JSON.parse(
      fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-pnpm-bootstrap.lock.json'), 'utf8')
    )
    const report = await runPinnedPnpm({
      ...selection,
      cacheRoot: path.join(repositoryRoot, '.cache/paperclip-pnpm'),
      lock,
      workingDirectory: process.cwd()
    })
    if (report.stdout.length > 0) process.stdout.write(report.stdout)
    if (report.stderr.length > 0) process.stderr.write(report.stderr)
    process.exitCode = report.exitCode
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_PNPM_BOOTSTRAP_ERROR'
    process.stderr.write(`${JSON.stringify({ code, message: error?.message })}\n`)
    process.exitCode = 1
  }
}
