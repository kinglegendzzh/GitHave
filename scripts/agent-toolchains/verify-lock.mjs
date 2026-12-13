import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadLockedToolRegistry } from '../../src/main/agentToolchains/LockedToolRegistry.js'

export class ToolchainAssetVerificationError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ToolchainAssetVerificationError'
    this.code = code
  }
}

function fail(message) {
  throw new ToolchainAssetVerificationError('TOOLCHAIN_ASSET_INVALID', message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function digestFile(filePath) {
  const hash = crypto.createHash('sha256')
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024)
    let position = 0
    while (true) {
      const read = fs.readSync(descriptor, buffer, 0, buffer.length, position)
      if (read === 0) break
      hash.update(buffer.subarray(0, read))
      position += read
    }
    return hash.digest('hex')
  } finally {
    fs.closeSync(descriptor)
  }
}

function enumerateAsset(root) {
  const files = []
  function visit(relativeDirectory) {
    const directoryPath = relativeDirectory === '' ? root : path.join(root, relativeDirectory)
    const entries = fs.readdirSync(directoryPath, { withFileTypes: true })
    for (const entry of entries) {
      const relativePath =
        relativeDirectory === '' ? entry.name : path.posix.join(relativeDirectory, entry.name)
      const absolutePath = path.join(root, relativePath)
      const stat = fs.lstatSync(absolutePath)
      if (stat.isSymbolicLink()) fail('Tool asset contains a symbolic link')
      if (stat.isDirectory()) {
        visit(relativePath)
      } else if (stat.isFile()) {
        files.push({
          path: relativePath,
          byteLength: stat.size,
          sha256: digestFile(absolutePath),
          mode: (stat.mode & 0o111) === 0 ? 'data' : 'executable'
        })
      } else {
        fail('Tool asset contains a non-regular entry')
      }
    }
  }
  visit('')
  return files.sort((left, right) => compareCodePoints(left.path, right.path))
}

export function verifyAgentToolchainsLock({ repositoryRoot, lockPath } = {}) {
  const registry = loadLockedToolRegistry({ repositoryRoot, lockPath })
  const report = {
    schemaVersion: registry.schemaVersion,
    lockRevision: registry.lockRevision,
    registryDigest: registry.registryDigest,
    toolCount: registry.toolIds.length,
    existingAuthorities: [],
    lockedTools: [],
    pendingTools: [],
    unsupportedTools: []
  }
  for (const toolId of registry.toolIds) {
    const selection = registry.select(toolId, 'darwin-arm64')
    if (selection.platform.availability === 'existing_authority') {
      report.existingAuthorities.push(toolId)
    } else if (selection.platform.availability === 'locked_assets') {
      report.lockedTools.push(toolId)
    } else if (selection.platform.availability === 'unsupported') {
      report.unsupportedTools.push(toolId)
    } else {
      report.pendingTools.push(toolId)
    }
  }
  return deepFreeze(report)
}

export function verifyLockedAssetDirectory({ registry, toolId, platformId, channelId, assetRoot }) {
  if (typeof assetRoot !== 'string' || !path.isAbsolute(assetRoot)) {
    fail('Tool asset root must be absolute')
  }
  const rootStat = fs.lstatSync(assetRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    fail('Tool asset root must be a real directory')
  }
  const canonicalRoot = fs.realpathSync(assetRoot)
  const selection = registry.select(toolId, platformId)
  if (selection.platform.availability !== 'locked_assets') {
    fail('Tool does not have locked assets')
  }
  const channel = selection.platform.channels[channelId]
  if (channel === undefined) fail('Unknown locked asset channel')
  const observedTree = enumerateAsset(canonicalRoot)
  const observedTreeDigest = crypto
    .createHash('sha256')
    .update(canonicalJson(observedTree))
    .digest('hex')
  if (observedTree.length !== channel.fileCount || observedTreeDigest !== channel.treeDigest) {
    fail('Tool asset tree manifest drifted')
  }
  const observedFiles = []
  for (const expected of channel.files) {
    const observed = observedTree.find((candidate) => candidate.path === expected.path)
    if (observed === undefined || canonicalJson(observed) !== canonicalJson(expected)) {
      fail('Tool asset file content or mode drifted')
    }
    const filePath = path.join(canonicalRoot, expected.path)
    const stat = fs.lstatSync(filePath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
      fail('Tool asset file identity is unsafe')
    }
    observedFiles.push(observed)
  }
  const entrypoint = path.join(canonicalRoot, channel.entrypoint)
  const manifestDigest = crypto
    .createHash('sha256')
    .update(
      canonicalJson({
        registryDigest: registry.registryDigest,
        toolId,
        platformId,
        channelId,
        version: channel.version,
        treeDigest: observedTreeDigest,
        fileCount: observedTree.length,
        files: observedFiles
      })
    )
    .digest('hex')
  return deepFreeze({
    toolId,
    platformId,
    channelId,
    version: channel.version,
    registryDigest: registry.registryDigest,
    manifestDigest,
    entrypoint,
    license: structuredClone(channel.license),
    treeDigest: observedTreeDigest,
    fileCount: observedTree.length,
    files: observedFiles
  })
}

const currentFile = fileURLToPath(import.meta.url)
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === currentFile) {
  const repositoryRoot = path.resolve(path.dirname(currentFile), '../..')
  process.stdout.write(
    `${JSON.stringify(verifyAgentToolchainsLock({ repositoryRoot }), null, 2)}\n`
  )
}
