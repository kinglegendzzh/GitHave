import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { verifyPackagedRuntimeDirectory } from './runtimeManifest.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u

export class PackagedRuntimeCompositionError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PackagedRuntimeCompositionError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PackagedRuntimeCompositionError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('PACKAGED_RUNTIME_MANIFEST_INVALID', 'Packaged runtime authority is not canonical')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function same(left, right) {
  return canonicalJson(left) === canonicalJson(right)
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    fail('PACKAGED_RUNTIME_MANIFEST_INVALID', 'Packaged runtime manifest is unavailable')
  }
}

function regularFile(root, relativePath) {
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    relativePath.includes('\0') ||
    relativePath.includes('\\') ||
    path.posix.isAbsolute(relativePath) ||
    path.posix.normalize(relativePath) !== relativePath ||
    relativePath === '.' ||
    relativePath.startsWith('../')
  ) {
    fail('PACKAGED_RUNTIME_FILE_SET_MISMATCH', 'Packaged runtime path is not closed')
  }
  const absolute = path.resolve(root, ...relativePath.split('/'))
  if (!absolute.startsWith(`${path.resolve(root)}${path.sep}`)) {
    fail('PACKAGED_RUNTIME_FILE_SET_MISMATCH', 'Packaged runtime path escaped its root')
  }
  let stat
  let bytes
  try {
    stat = fs.lstatSync(absolute)
    bytes = fs.readFileSync(absolute)
  } catch {
    fail('PACKAGED_RUNTIME_FILE_SET_MISMATCH', 'Packaged runtime file is unavailable')
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail('PACKAGED_RUNTIME_FILE_SET_MISMATCH', 'Packaged runtime file identity is invalid')
  }
  return { absolute, bytes, stat }
}

function validateInputs(input) {
  if (
    !isPlainObject(input) ||
    !['darwin', 'linux', 'win32'].includes(input.platform) ||
    !['arm64', 'x64'].includes(input.arch) ||
    typeof input.runtimeRoot !== 'string' ||
    !path.isAbsolute(input.runtimeRoot) ||
    !isPlainObject(input.sourceLock) ||
    input.sourceLock.state !== 'complete' ||
    !isPlainObject(input.catalog) ||
    !isPlainObject(input.registry) ||
    !isPlainObject(input.worldManifest) ||
    typeof input.inspectExecutable !== 'function'
  ) {
    fail('PACKAGED_RUNTIME_INPUT_INVALID', 'Packaged runtime composition input is incomplete')
  }
}

function validateManifest(input, manifest, manifestDigest) {
  const expectedSourceLockDigest = sha256(Buffer.from(canonicalJson(input.sourceLock)))
  if (
    !isPlainObject(manifest) ||
    manifest.schemaVersion !== 1 ||
    manifest.protocolVersion !== 1 ||
    manifest.platform !== input.platform ||
    manifest.arch !== input.arch ||
    manifest.sourceLockDigest !== expectedSourceLockDigest ||
    !same(manifest.source, input.sourceLock.source) ||
    !same(manifest.patches, input.sourceLock.patches) ||
    !same(manifest.operationCatalog, input.sourceLock.operationCatalog) ||
    !same(manifest.operationSchemaRegistry, input.sourceLock.operationSchemaRegistry) ||
    !Array.isArray(manifest.files) ||
    manifest.serverEntry !== 'server/dist/index.js' ||
    manifest.uiIife !== 'ui/paperclip-core.iife.js' ||
    !SHA256_PATTERN.test(manifestDigest)
  ) {
    fail('PACKAGED_RUNTIME_MANIFEST_INVALID', 'Packaged runtime manifest binding drifted')
  }
  if (
    input.worldManifest.bundle?.sourceLockDigest !== expectedSourceLockDigest ||
    input.worldManifest.operationCatalog?.canonicalSha256 !==
      input.sourceLock.operationCatalog.canonicalSha256 ||
    input.worldManifest.operationSchemaRegistry?.canonicalSha256 !==
      input.sourceLock.operationSchemaRegistry.canonicalSha256 ||
    input.catalog.catalogVersion !== input.sourceLock.operationCatalog.catalogVersion ||
    input.catalog.sourceTree !== input.sourceLock.source.tree ||
    input.registry.catalogVersion !== input.sourceLock.operationSchemaRegistry.catalogVersion ||
    input.registry.schemaVersion !== input.sourceLock.operationSchemaRegistry.schemaVersion
  ) {
    fail('PACKAGED_RUNTIME_AUTHORITY_MISMATCH', 'Packaged operation authority drifted')
  }
  return expectedSourceLockDigest
}

function operationAuthorityDescriptor(input, sourceLockDigest) {
  if (!Array.isArray(input.catalog.operations)) {
    fail('PACKAGED_RUNTIME_AUTHORITY_MISMATCH', 'Packaged operation catalog is invalid')
  }
  return deepFreeze({
    catalog: {
      canonicalSha256: input.sourceLock.operationCatalog.canonicalSha256,
      catalogVersion: input.catalog.catalogVersion,
      operations: input.catalog.operations.map((operation) => ({
        operationId: operation.operationId,
        capabilityMethod: operation.capabilityMethod,
        requestSchemaId: operation.requestSchemaId,
        responseSchemaId: operation.responseSchemaId,
        eventSchemaId: operation.eventSchemaId,
        stream: operation.stream,
        maxRequestBytes: operation.maxRequestBytes,
        maxResponseBytes: operation.maxResponseBytes,
        maxFrameBytes: operation.maxFrameBytes,
        timeoutMs: operation.timeoutMs,
        initialCreditBytes: operation.initialCreditBytes
      })),
      protocolVersion: input.catalog.protocolVersion,
      sourceLockDigest,
      sourceTree: input.catalog.sourceTree
    },
    registry: {
      canonicalSha256: input.sourceLock.operationSchemaRegistry.canonicalSha256,
      document: structuredClone(input.registry)
    }
  })
}

export async function createPackagedRuntimeAuthority(input = {}) {
  validateInputs(input)
  let rootStat
  try {
    rootStat = fs.lstatSync(input.runtimeRoot)
  } catch {
    fail('PACKAGED_RUNTIME_ROOT_INVALID', 'Packaged runtime root is unavailable')
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    fail('PACKAGED_RUNTIME_ROOT_INVALID', 'Packaged runtime root identity is invalid')
  }
  const manifestPath = path.join(input.runtimeRoot, 'runtime-manifest.json')
  const manifestFile = regularFile(input.runtimeRoot, 'runtime-manifest.json')
  const manifest = readJson(manifestPath)
  const runtimeManifestDigest = sha256(manifestFile.bytes)
  const sourceLockDigest = validateManifest(input, manifest, runtimeManifestDigest)
  const managerReceipt = await verifyPackagedRuntimeDirectory({
    catalog: input.catalog,
    inspectExecutable: input.inspectExecutable,
    runtimeRoot: path.resolve(input.runtimeRoot),
    sourceLock: input.sourceLock,
    target: { platform: input.platform, arch: input.arch }
  })
  const iifeEntry = manifest.files.find((entry) => entry.path === manifest.uiIife)
  const iifeFile = regularFile(input.runtimeRoot, manifest.uiIife)
  const iife = iifeEntry === undefined ? null : { ...iifeFile, entry: iifeEntry }
  if (
    !iife ||
    iife.entry.kind !== 'ui-iife' ||
    iife.entry.executable !== false ||
    input.worldManifest.bundle?.sha256 !== iife.entry.sha256 ||
    input.worldManifest.bundle?.size !== iife.entry.size
  ) {
    fail('PACKAGED_RUNTIME_IIFE_MISMATCH', 'Packaged Paperclip IIFE identity drifted')
  }

  const worldManifest = deepFreeze({
    ...structuredClone(input.worldManifest),
    bundle: {
      ...structuredClone(input.worldManifest.bundle),
      runtimeManifestDigest
    }
  })
  const runtimeManifestAuthority = deepFreeze({
    protocolVersion: manifest.protocolVersion,
    source: structuredClone(input.sourceLock.source),
    sourceLockDigest,
    operationCatalog: structuredClone(input.sourceLock.operationCatalog),
    operationSchemaRegistry: structuredClone(input.sourceLock.operationSchemaRegistry)
  })
  const operationAuthority = deepFreeze({
    catalog: deepFreeze(input.catalog),
    registry: deepFreeze(input.registry),
    sourceLock: deepFreeze(input.sourceLock),
    runtimeManifest: runtimeManifestAuthority
  })
  return deepFreeze({
    artifact: {
      relativeFile: manifest.uiIife,
      resourceRoot: path.resolve(input.runtimeRoot),
      sha256: iife.entry.sha256,
      sourceUrl: `githave-paperclip://core/${iife.entry.sha256}`
    },
    operationAuthority,
    operationAuthorityDescriptor: operationAuthorityDescriptor(input, sourceLockDigest),
    managerReceipt,
    runtimeManifest: structuredClone(manifest),
    runtimeManifestDigest,
    runtimeRoot: path.resolve(input.runtimeRoot),
    worldManifest
  })
}
