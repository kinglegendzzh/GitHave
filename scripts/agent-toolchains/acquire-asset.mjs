import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export class ToolchainAcquisitionError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ToolchainAcquisitionError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ToolchainAcquisitionError(code, message)
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function ensurePrivateDirectory(directoryPath) {
  fs.mkdirSync(directoryPath, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(directoryPath)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Download directory is unsafe')
  }
}

function assertContained(root, target) {
  const relative = path.relative(root, target)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Download target escapes the private root')
  }
}

function fileExists(target) {
  try {
    fs.lstatSync(target)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

function digestFile(filePath) {
  const hash = crypto.createHash('sha256')
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024)
    let position = 0
    while (true) {
      const length = fs.readSync(descriptor, buffer, 0, buffer.length, position)
      if (length === 0) break
      hash.update(buffer.subarray(0, length))
      position += length
    }
    return hash.digest('hex')
  } finally {
    fs.closeSync(descriptor)
  }
}

function validateExistingArtifact(artifactPath, channel) {
  const stat = fs.lstatSync(artifactPath)
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1 ||
    stat.size !== channel.byteLength ||
    digestFile(artifactPath) !== channel.sha256
  ) {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Existing locked artifact drifted')
  }
}

function validateResponseIdentity(response, channel) {
  let finalUrl
  try {
    finalUrl = new URL(response.url)
  } catch {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Locked asset response URL is invalid')
  }
  const origin = new URL(channel.origin)
  if (
    finalUrl.protocol !== 'https:' ||
    (finalUrl.href !== origin.href &&
      !channel.redirectHosts.includes(finalUrl.hostname.toLowerCase()))
  ) {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Locked asset response identity drifted')
  }
}

async function streamResponseToFile(response, partialPath, channel) {
  const hash = crypto.createHash('sha256')
  let bytes = 0
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length
      if (bytes > channel.byteLength) {
        callback(new Error('Locked asset exceeded its declared length'))
        return
      }
      hash.update(chunk)
      callback(null, chunk)
    }
  })
  const source =
    response.body !== null && response.body !== undefined
      ? Readable.fromWeb(response.body)
      : Readable.from(Buffer.from(await response.arrayBuffer()))
  await pipeline(source, meter, fs.createWriteStream(partialPath, { flags: 'wx', mode: 0o600 }))
  return { bytes, digest: hash.digest('hex') }
}

export async function acquireLockedAsset({
  registry,
  toolId,
  platformId,
  channelId,
  downloadRoot,
  fetchImpl = globalThis.fetch
}) {
  const selection = registry.select(toolId, platformId)
  if (selection.platform.availability !== 'locked_assets') {
    fail('TOOLCHAIN_ACQUISITION_FORBIDDEN', 'Tool asset source is not locked')
  }
  const channel = selection.platform.channels[channelId]
  if (channel === undefined) {
    fail('TOOLCHAIN_ACQUISITION_FORBIDDEN', 'Tool channel is not locked')
  }
  if (
    typeof downloadRoot !== 'string' ||
    !path.isAbsolute(downloadRoot) ||
    typeof fetchImpl !== 'function'
  ) {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Acquisition inputs are invalid')
  }
  ensurePrivateDirectory(downloadRoot)
  const canonicalRoot = fs.realpathSync(downloadRoot)
  const toolRoot = path.join(canonicalRoot, toolId)
  const versionRoot = path.join(toolRoot, channel.version)
  ensurePrivateDirectory(toolRoot)
  ensurePrivateDirectory(versionRoot)
  if (fs.realpathSync(toolRoot) !== toolRoot || fs.realpathSync(versionRoot) !== versionRoot) {
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Download path cannot traverse symbolic links')
  }
  const artifactPath = path.join(versionRoot, channel.assetName)
  const partialPath = `${artifactPath}.partial`
  assertContained(canonicalRoot, artifactPath)
  if (fileExists(artifactPath)) {
    validateExistingArtifact(artifactPath, channel)
    return deepFreeze({
      toolId,
      platformId,
      channelId,
      version: channel.version,
      artifactPath,
      artifactDigest: channel.sha256,
      byteLength: channel.byteLength,
      registryDigest: registry.registryDigest
    })
  }
  fs.rmSync(partialPath, { force: true })
  let directoryDescriptor = null
  try {
    const response = await fetchImpl(channel.origin, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      credentials: 'omit'
    })
    if (
      response === null ||
      typeof response !== 'object' ||
      response.ok !== true ||
      response.status !== 200 ||
      (response.body === null && typeof response.arrayBuffer !== 'function')
    ) {
      fail('TOOLCHAIN_ACQUISITION_FAILED', 'Locked asset response identity drifted')
    }
    validateResponseIdentity(response, channel)
    const contentLength = response.headers?.get?.('content-length')
    if (
      contentLength !== null &&
      contentLength !== undefined &&
      Number(contentLength) !== channel.byteLength
    ) {
      fail('TOOLCHAIN_ACQUISITION_FAILED', 'Locked asset response length drifted')
    }
    const written = await streamResponseToFile(response, partialPath, channel)
    if (written.bytes !== channel.byteLength || written.digest !== channel.sha256) {
      fail('TOOLCHAIN_ACQUISITION_FAILED', 'Locked asset digest or size drifted')
    }
    const descriptor = fs.openSync(partialPath, 'r')
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    fs.renameSync(partialPath, artifactPath)
    directoryDescriptor = fs.openSync(versionRoot, 'r')
    fs.fsyncSync(directoryDescriptor)
    fs.closeSync(directoryDescriptor)
    directoryDescriptor = null
    return deepFreeze({
      toolId,
      platformId,
      channelId,
      version: channel.version,
      artifactPath,
      artifactDigest: written.digest,
      byteLength: written.bytes,
      registryDigest: registry.registryDigest
    })
  } catch (error) {
    if (directoryDescriptor !== null) {
      try {
        fs.closeSync(directoryDescriptor)
      } catch {
        // Best-effort cleanup after a failed durable write.
      }
    }
    fs.rmSync(partialPath, { force: true })
    if (error?.code?.startsWith('TOOLCHAIN_ACQUISITION_')) throw error
    fail('TOOLCHAIN_ACQUISITION_FAILED', 'Locked asset acquisition failed')
  }
}
