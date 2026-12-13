import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  canonicalJson,
  compareCodePoints,
  durableWriteJson,
  frozenClone,
  isPlainObject
} from './durableJson.js'

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const PLATFORM_IDS = new Set(['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64'])

export class PrivateToolStoreError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PrivateToolStoreError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PrivateToolStoreError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('TOOL_STORE_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('TOOL_STORE_INVALID', `${label} has unknown or missing fields`)
  }
}

function ensureRoot(root, label) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) {
    fail('TOOL_STORE_INVALID', `${label} must be absolute`)
  }
  try {
    const before = fs.lstatSync(root)
    if (!before.isDirectory() || before.isSymbolicLink()) {
      fail('TOOL_STORE_INVALID', `${label} must be a real directory`)
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  }
  const stat = fs.lstatSync(root)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('TOOL_STORE_INVALID', `${label} must be a real directory`)
  }
  return fs.realpathSync(root)
}

function ensureDirectory(directoryPath) {
  fs.mkdirSync(directoryPath, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(directoryPath)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('TOOL_STORE_INVALID', 'Tool store directory is unsafe')
  }
  return fs.realpathSync(directoryPath)
}

function assertContained(root, target, code = 'TOOL_STORE_INVALID') {
  const relative = path.relative(root, target)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail(code, 'Tool store path escapes its authority root')
  }
}

function validateRelativePath(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    path.posix.normalize(value) !== value ||
    value === '..' ||
    value.startsWith('../')
  ) {
    fail('TOOL_STORE_INVALID', `${label} is invalid`)
  }
}

function sha256File(filePath) {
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

function fileIdentity(stat) {
  return {
    platform: process.platform,
    device: String(stat.dev),
    inode: String(stat.ino),
    size: stat.size,
    mtimeMs: stat.mtimeMs
  }
}

function sameIdentity(left, right) {
  return canonicalJson(left) === canonicalJson(right)
}

function validatePointer(pointer, expectedToolId, code) {
  exactKeys(
    pointer,
    [
      'pointerSchemaVersion',
      'toolId',
      'version',
      'installationId',
      'receiptDigest',
      'manifestDigest',
      'updatedAt'
    ],
    'tool pointer'
  )
  if (
    pointer.pointerSchemaVersion !== 1 ||
    pointer.toolId !== expectedToolId ||
    !SEMVER_PATTERN.test(pointer.version) ||
    !ID_PATTERN.test(pointer.installationId) ||
    !SHA256_PATTERN.test(pointer.receiptDigest) ||
    !SHA256_PATTERN.test(pointer.manifestDigest) ||
    typeof pointer.updatedAt !== 'string' ||
    new Date(pointer.updatedAt).toISOString() !== pointer.updatedAt
  ) {
    fail(code, 'Tool pointer is invalid')
  }
}

function validateReceipt(receipt, code) {
  exactKeys(
    receipt,
    [
      'receiptSchemaVersion',
      'toolId',
      'platformId',
      'version',
      'installationId',
      'registryDigest',
      'manifestDigest',
      'entrypoint',
      'entrypointDigest',
      'fileIdentity',
      'updatedAt'
    ],
    'tool receipt'
  )
  exactKeys(
    receipt.fileIdentity,
    ['platform', 'device', 'inode', 'size', 'mtimeMs'],
    'tool entrypoint identity'
  )
  validateRelativePath(receipt.entrypoint, 'Tool entrypoint')
  if (
    receipt.receiptSchemaVersion !== 1 ||
    !ID_PATTERN.test(receipt.toolId) ||
    !PLATFORM_IDS.has(receipt.platformId) ||
    !SEMVER_PATTERN.test(receipt.version) ||
    !ID_PATTERN.test(receipt.installationId) ||
    !SHA256_PATTERN.test(receipt.registryDigest) ||
    !SHA256_PATTERN.test(receipt.manifestDigest) ||
    !SHA256_PATTERN.test(receipt.entrypointDigest) ||
    !['darwin', 'linux', 'win32'].includes(receipt.fileIdentity.platform) ||
    !/^\d+$/u.test(receipt.fileIdentity.device) ||
    !/^\d+$/u.test(receipt.fileIdentity.inode) ||
    !Number.isSafeInteger(receipt.fileIdentity.size) ||
    receipt.fileIdentity.size < 0 ||
    typeof receipt.fileIdentity.mtimeMs !== 'number' ||
    !Number.isFinite(receipt.fileIdentity.mtimeMs) ||
    typeof receipt.updatedAt !== 'string' ||
    new Date(receipt.updatedAt).toISOString() !== receipt.updatedAt
  ) {
    fail(code, 'Tool receipt is invalid')
  }
}

function readJsonFile(filePath, code) {
  try {
    const stat = fs.lstatSync(filePath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
      fail(code, 'Tool metadata is not a safe regular file')
    }
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    if (error?.code === code) throw error
    fail(code, 'Tool metadata cannot be decoded')
  }
}

function noSymlinkPath(root, relativePath) {
  let current = root
  for (const segment of relativePath.split('/')) {
    current = path.join(current, segment)
    const stat = fs.lstatSync(current)
    if (stat.isSymbolicLink()) fail('TOOL_STORE_INVALID', 'Tool entrypoint path contains a symlink')
  }
}

export function createPrivateToolStore({ binaryRoot, userDataRoot, allowedToolIds } = {}) {
  if (
    !Array.isArray(allowedToolIds) ||
    allowedToolIds.length === 0 ||
    new Set(allowedToolIds).size !== allowedToolIds.length ||
    allowedToolIds.some((toolId) => typeof toolId !== 'string' || !ID_PATTERN.test(toolId))
  ) {
    fail('TOOL_STORE_INVALID', 'Private tool store requires closed tool IDs')
  }
  const allowed = new Set(allowedToolIds)
  const canonicalBinaryRoot = ensureRoot(binaryRoot, 'Binary root')
  const canonicalUserDataRoot = ensureRoot(userDataRoot, 'User data root')
  const binaryToUser = path.relative(canonicalBinaryRoot, canonicalUserDataRoot)
  const userToBinary = path.relative(canonicalUserDataRoot, canonicalBinaryRoot)
  if (
    binaryToUser === '' ||
    (!binaryToUser.startsWith('..') && !path.isAbsolute(binaryToUser)) ||
    (!userToBinary.startsWith('..') && !path.isAbsolute(userToBinary))
  ) {
    fail('TOOL_STORE_INVALID', 'Binary and user data roots must be disjoint')
  }
  const versionsRoot = ensureDirectory(path.join(canonicalBinaryRoot, 'versions'))
  const stagingRoot = ensureDirectory(path.join(canonicalBinaryRoot, 'staging'))
  const metadataRoot = ensureDirectory(path.join(canonicalBinaryRoot, 'metadata'))

  function assertToolId(toolId) {
    if (!allowed.has(toolId)) fail('TOOL_STORE_INVALID', 'Unknown managed tool')
  }

  function assertVersion(version) {
    if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
      fail('TOOL_STORE_INVALID', 'Tool version must be exact semver')
    }
  }

  function pointerPath(toolId, pointerKind) {
    assertToolId(toolId)
    if (!['active', 'predecessor'].includes(pointerKind)) {
      fail('TOOL_STORE_INVALID', 'Unknown tool pointer kind')
    }
    const toolMetadataRoot = ensureDirectory(path.join(metadataRoot, toolId))
    return path.join(toolMetadataRoot, `${pointerKind}.json`)
  }

  function readPointer(toolId, pointerKind) {
    const filePath = pointerPath(toolId, pointerKind)
    try {
      fs.lstatSync(filePath)
    } catch (error) {
      if (error?.code === 'ENOENT') return null
      throw error
    }
    const pointer = readJsonFile(filePath, 'TOOL_STORE_RECEIPT_DRIFT')
    validatePointer(pointer, toolId, 'TOOL_STORE_RECEIPT_DRIFT')
    return frozenClone(pointer)
  }

  function versionPath(toolId, version) {
    assertToolId(toolId)
    assertVersion(version)
    const toolVersionsRoot = ensureDirectory(path.join(versionsRoot, toolId))
    const target = path.join(toolVersionsRoot, version)
    assertContained(canonicalBinaryRoot, target)
    return target
  }

  function userDataPath(toolId) {
    assertToolId(toolId)
    const target = path.join(canonicalUserDataRoot, toolId)
    assertContained(canonicalUserDataRoot, target)
    return target
  }

  function prepareStaging(input) {
    exactKeys(input, ['toolId', 'attemptId'], 'prepare staging input')
    assertToolId(input.toolId)
    if (typeof input.attemptId !== 'string' || !ID_PATTERN.test(input.attemptId)) {
      fail('TOOL_STORE_INVALID', 'Attempt ID is invalid')
    }
    const toolStagingRoot = ensureDirectory(path.join(stagingRoot, input.toolId))
    const target = path.join(toolStagingRoot, input.attemptId)
    assertContained(canonicalBinaryRoot, target)
    try {
      fs.mkdirSync(target, { mode: 0o700 })
    } catch (error) {
      if (error?.code === 'EEXIST') fail('TOOL_STORE_INVALID', 'Staging attempt already exists')
      throw error
    }
    return frozenClone({ toolId: input.toolId, attemptId: input.attemptId, stagingPath: target })
  }

  function promoteVersion(input) {
    exactKeys(
      input,
      [
        'toolId',
        'platformId',
        'version',
        'attemptId',
        'installationId',
        'registryDigest',
        'manifestDigest',
        'entrypoint',
        'entrypointDigest',
        'updatedAt'
      ],
      'promote version input'
    )
    assertToolId(input.toolId)
    assertVersion(input.version)
    if (
      !PLATFORM_IDS.has(input.platformId) ||
      !ID_PATTERN.test(input.attemptId) ||
      !ID_PATTERN.test(input.installationId) ||
      !SHA256_PATTERN.test(input.registryDigest) ||
      !SHA256_PATTERN.test(input.manifestDigest) ||
      !SHA256_PATTERN.test(input.entrypointDigest) ||
      typeof input.updatedAt !== 'string' ||
      new Date(input.updatedAt).toISOString() !== input.updatedAt
    ) {
      fail('TOOL_STORE_INVALID', 'Promotion identity is invalid')
    }
    validateRelativePath(input.entrypoint, 'Tool entrypoint')
    const stagingPath = path.join(stagingRoot, input.toolId, input.attemptId)
    assertContained(canonicalBinaryRoot, stagingPath)
    const stagingStat = fs.lstatSync(stagingPath)
    if (!stagingStat.isDirectory() || stagingStat.isSymbolicLink()) {
      fail('TOOL_STORE_INVALID', 'Staging root is unsafe')
    }
    noSymlinkPath(stagingPath, input.entrypoint)
    const stagedEntrypoint = path.join(stagingPath, input.entrypoint)
    const entrypointStat = fs.lstatSync(stagedEntrypoint)
    if (
      !entrypointStat.isFile() ||
      entrypointStat.isSymbolicLink() ||
      entrypointStat.nlink !== 1 ||
      (entrypointStat.mode & 0o111) === 0 ||
      sha256File(stagedEntrypoint) !== input.entrypointDigest
    ) {
      fail('TOOL_STORE_INVALID', 'Staged entrypoint is not verified')
    }
    const receipt = {
      receiptSchemaVersion: 1,
      toolId: input.toolId,
      platformId: input.platformId,
      version: input.version,
      installationId: input.installationId,
      registryDigest: input.registryDigest,
      manifestDigest: input.manifestDigest,
      entrypoint: input.entrypoint,
      entrypointDigest: input.entrypointDigest,
      fileIdentity: fileIdentity(entrypointStat),
      updatedAt: input.updatedAt
    }
    validateReceipt(receipt, 'TOOL_STORE_INVALID')
    const receiptDigest = crypto.createHash('sha256').update(canonicalJson(receipt)).digest('hex')
    durableWriteJson(path.join(stagingPath, '.githave-receipt.json'), receipt)
    const targetVersionPath = versionPath(input.toolId, input.version)
    try {
      fs.lstatSync(targetVersionPath)
      fail('TOOL_STORE_INVALID', 'Version is already installed')
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    fs.renameSync(stagingPath, targetVersionPath)
    const versionParentDescriptor = fs.openSync(path.dirname(targetVersionPath), 'r')
    try {
      fs.fsyncSync(versionParentDescriptor)
    } finally {
      fs.closeSync(versionParentDescriptor)
    }
    const previous = readPointer(input.toolId, 'active')
    if (previous !== null) {
      durableWriteJson(pointerPath(input.toolId, 'predecessor'), previous)
    } else {
      fs.rmSync(pointerPath(input.toolId, 'predecessor'), { force: true })
    }
    const pointer = {
      pointerSchemaVersion: 1,
      toolId: input.toolId,
      version: input.version,
      installationId: input.installationId,
      receiptDigest,
      manifestDigest: input.manifestDigest,
      updatedAt: input.updatedAt
    }
    durableWriteJson(pointerPath(input.toolId, 'active'), pointer)
    return frozenClone({
      ...pointer,
      entrypointPath: path.join(targetVersionPath, input.entrypoint),
      versionPath: targetVersionPath
    })
  }

  function inspectVersion(toolId, version) {
    const targetVersionPath = versionPath(toolId, version)
    const rootStat = fs.lstatSync(targetVersionPath)
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
      fail('TOOL_STORE_RECEIPT_DRIFT', 'Active version root is unsafe')
    }
    const receiptPath = path.join(targetVersionPath, '.githave-receipt.json')
    const receipt = readJsonFile(receiptPath, 'TOOL_STORE_RECEIPT_DRIFT')
    validateReceipt(receipt, 'TOOL_STORE_RECEIPT_DRIFT')
    const observedReceiptDigest = crypto
      .createHash('sha256')
      .update(canonicalJson(receipt))
      .digest('hex')
    if (receipt.toolId !== toolId || receipt.version !== version) {
      fail('TOOL_STORE_RECEIPT_DRIFT', 'Active receipt binding drifted')
    }
    noSymlinkPath(targetVersionPath, receipt.entrypoint)
    const entrypointPath = path.join(targetVersionPath, receipt.entrypoint)
    const stat = fs.lstatSync(entrypointPath)
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      (stat.mode & 0o111) === 0 ||
      sha256File(entrypointPath) !== receipt.entrypointDigest ||
      !sameIdentity(fileIdentity(stat), receipt.fileIdentity)
    ) {
      fail('TOOL_STORE_RECEIPT_DRIFT', 'Active entrypoint identity drifted')
    }
    return frozenClone({
      receipt,
      receiptDigest: observedReceiptDigest,
      entrypointPath,
      versionPath: targetVersionPath
    })
  }

  function inspectActive(toolId) {
    const pointer = readPointer(toolId, 'active')
    if (pointer === null) return null
    const inspected = inspectVersion(toolId, pointer.version)
    if (
      inspected.receiptDigest !== pointer.receiptDigest ||
      inspected.receipt.installationId !== pointer.installationId ||
      inspected.receipt.manifestDigest !== pointer.manifestDigest
    ) {
      fail('TOOL_STORE_RECEIPT_DRIFT', 'Active receipt binding drifted')
    }
    return frozenClone({ pointer, ...inspected })
  }

  function activateVersion(input) {
    exactKeys(input, ['toolId', 'version', 'updatedAt'], 'activate version input')
    assertToolId(input.toolId)
    assertVersion(input.version)
    if (
      typeof input.updatedAt !== 'string' ||
      Number.isNaN(Date.parse(input.updatedAt)) ||
      new Date(input.updatedAt).toISOString() !== input.updatedAt
    ) {
      fail('TOOL_STORE_INVALID', 'Activation timestamp is invalid')
    }
    const inspected = inspectVersion(input.toolId, input.version)
    const previous = readPointer(input.toolId, 'active')
    if (previous !== null && previous.version !== input.version) {
      durableWriteJson(pointerPath(input.toolId, 'predecessor'), previous)
    }
    const pointer = {
      pointerSchemaVersion: 1,
      toolId: input.toolId,
      version: input.version,
      installationId: inspected.receipt.installationId,
      receiptDigest: inspected.receiptDigest,
      manifestDigest: inspected.receipt.manifestDigest,
      updatedAt: input.updatedAt
    }
    durableWriteJson(pointerPath(input.toolId, 'active'), pointer)
    return frozenClone({ ...pointer, entrypointPath: inspected.entrypointPath })
  }

  function cleanupStaging(input) {
    exactKeys(input, ['toolId', 'attemptId'], 'cleanup staging input')
    assertToolId(input.toolId)
    if (typeof input.attemptId !== 'string' || !ID_PATTERN.test(input.attemptId)) {
      fail('TOOL_STORE_INVALID', 'Attempt ID is invalid')
    }
    const target = path.join(stagingRoot, input.toolId, input.attemptId)
    assertContained(canonicalBinaryRoot, target)
    try {
      const stat = fs.lstatSync(target)
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        fail('TOOL_STORE_INVALID', 'Staging cleanup target is unsafe')
      }
      fs.rmSync(target, { recursive: true, force: false })
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    return frozenClone({ toolId: input.toolId, attemptId: input.attemptId, cleaned: true })
  }

  function removeManagedRuntime(input) {
    exactKeys(input, ['toolId', 'version'], 'remove runtime input')
    const target = versionPath(input.toolId, input.version)
    try {
      const stat = fs.lstatSync(target)
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        fail('TOOL_STORE_INVALID', 'Managed runtime root is unsafe')
      }
      fs.rmSync(target, { recursive: true, force: false })
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    for (const kind of ['active', 'predecessor']) {
      const current = readPointer(input.toolId, kind)
      if (current?.version === input.version)
        fs.rmSync(pointerPath(input.toolId, kind), { force: true })
    }
    return frozenClone({ toolId: input.toolId, version: input.version, userDataPreserved: true })
  }

  function purgeUserData(input) {
    exactKeys(input, ['toolId', 'confirmation'], 'purge user data input')
    assertToolId(input.toolId)
    if (input.confirmation !== `PURGE:${input.toolId}`) {
      fail('TOOL_STORE_PURGE_CONFIRMATION_REQUIRED', 'Exact purge confirmation is required')
    }
    const target = userDataPath(input.toolId)
    try {
      const stat = fs.lstatSync(target)
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        fail('TOOL_STORE_INVALID', 'User data root is unsafe')
      }
      fs.rmSync(target, { recursive: true, force: false })
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    return frozenClone({ toolId: input.toolId, purged: true })
  }

  return Object.freeze({
    binaryRoot: canonicalBinaryRoot,
    userDataRoot: canonicalUserDataRoot,
    pointerPath,
    readPointer,
    versionPath,
    userDataPath,
    prepareStaging,
    promoteVersion,
    inspectVersion,
    inspectActive,
    activateVersion,
    cleanupStaging,
    removeManagedRuntime,
    purgeUserData
  })
}
