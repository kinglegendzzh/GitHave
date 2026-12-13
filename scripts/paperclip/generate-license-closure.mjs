#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REQUIRED_SINGLETON_KINDS = Object.freeze(['font', 'native', 'node', 'paperclip', 'postgres'])
const ALLOWED_KINDS = new Set([...REQUIRED_SINGLETON_KINDS, 'package'])
const COMPONENT_KEYS = Object.freeze(['files', 'kind', 'license', 'name', 'noticePath', 'version'])

export class LicenseClosureError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LicenseClosureError'
    this.code = code
  }
}

function fail(code, message) {
  throw new LicenseClosureError(code, message)
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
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

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} is not closed`)
  }
}

function validateRelativePath(value, code, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/u.test(value) ||
    path.posix.normalize(value) !== value ||
    value === '.' ||
    value.startsWith('../')
  ) {
    fail(code, `${label} is not a closed relative path`)
  }
  return value
}

function resolveInside(root, relativePath, code, label) {
  validateRelativePath(relativePath, code, label)
  const destination = path.resolve(root, ...relativePath.split('/'))
  if (!destination.startsWith(`${root}${path.sep}`)) {
    fail(code, `${label} escaped the runtime root`)
  }
  return destination
}

function requireRegularFile(filePath, code, label) {
  let stat
  try {
    stat = fs.lstatSync(filePath)
  } catch {
    fail(code, `${label} is missing`)
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail(code, `${label} must be a regular file`)
  }
  return stat
}

function requireExplicitFile(root, filePath, basename, code, label) {
  const expected = path.join(root, basename)
  if (path.resolve(filePath) !== expected) {
    fail(code, `${label} must use the fixed runtime path`)
  }
  requireRegularFile(expected, code, label)
  return expected
}

function readJson(filePath, code, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    fail(code, `${label} is invalid`)
  }
}

function indexEvidenceFiles(files, code, label) {
  if (!Array.isArray(files) || files.length === 0) {
    fail(code, `${label} file coverage is empty`)
  }
  const indexed = new Map()
  for (const record of files) {
    if (
      !isPlainObject(record) ||
      typeof record.path !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(record.sha256) ||
      !Number.isSafeInteger(record.size) ||
      record.size < 0
    ) {
      fail(code, `${label} file record is invalid`)
    }
    validateRelativePath(record.path, code, `${label} file`)
    if (indexed.has(record.path)) fail(code, `${label} contains duplicate files`)
    indexed.set(record.path, {
      path: record.path,
      sha256: record.sha256,
      size: record.size
    })
  }
  return indexed
}

function validateFileCoverage(runtimeRoot, manifestFiles, sbomFiles) {
  if (manifestFiles.size !== sbomFiles.size) {
    fail('LICENSE_SBOM_MISMATCH', 'Manifest and SBOM file counts differ')
  }
  for (const [relativePath, manifestRecord] of manifestFiles) {
    const sbomRecord = sbomFiles.get(relativePath)
    if (
      sbomRecord === undefined ||
      sbomRecord.sha256 !== manifestRecord.sha256 ||
      sbomRecord.size !== manifestRecord.size
    ) {
      fail('LICENSE_SBOM_MISMATCH', 'Manifest and SBOM file identities differ')
    }
    const filePath = resolveInside(
      runtimeRoot,
      relativePath,
      'LICENSE_FILE_DIGEST_MISMATCH',
      'Runtime file'
    )
    const stat = requireRegularFile(filePath, 'LICENSE_FILE_DIGEST_MISMATCH', 'Runtime file')
    const bytes = fs.readFileSync(filePath)
    if (stat.size !== manifestRecord.size || sha256(bytes) !== manifestRecord.sha256) {
      fail('LICENSE_FILE_DIGEST_MISMATCH', 'Runtime file bytes drifted')
    }
  }
}

function validateComponents(components, runtimeRoot, manifestFiles) {
  if (!Array.isArray(components) || components.length === 0) {
    fail('LICENSE_COMPONENT_MISSING', 'License component inventory is empty')
  }
  const kindCounts = new Map()
  const ownedFiles = new Map()
  const receipts = []
  for (const component of components) {
    exactKeys(component, COMPONENT_KEYS, 'LICENSE_COMPONENT_INVALID', 'License component')
    if (
      !ALLOWED_KINDS.has(component.kind) ||
      typeof component.name !== 'string' ||
      component.name.length === 0 ||
      typeof component.version !== 'string' ||
      component.version.length === 0 ||
      typeof component.license !== 'string' ||
      component.license.length === 0 ||
      !Array.isArray(component.files) ||
      component.files.length === 0
    ) {
      fail('LICENSE_COMPONENT_INVALID', 'License component identity is invalid')
    }
    kindCounts.set(component.kind, (kindCounts.get(component.kind) ?? 0) + 1)
    if (
      component.kind === 'paperclip' &&
      (component.name !== 'paperclip-core' || component.license !== 'MIT')
    ) {
      fail('PAPERCLIP_LICENSE_MISMATCH', 'Paperclip Core must retain its MIT license')
    }
    validateRelativePath(component.noticePath, 'LICENSE_NOTICE_INVALID', 'License notice')
    if (!component.files.includes(component.noticePath)) {
      fail('LICENSE_NOTICE_INVALID', 'License notice is not owned by its component')
    }
    const noticeFile = resolveInside(
      runtimeRoot,
      component.noticePath,
      'LICENSE_NOTICE_INVALID',
      'License notice'
    )
    requireRegularFile(noticeFile, 'LICENSE_NOTICE_INVALID', 'License notice')
    const noticeBytes = fs.readFileSync(noticeFile)
    if (noticeBytes.length === 0) fail('LICENSE_NOTICE_INVALID', 'License notice is empty')

    const files = []
    const componentPaths = new Set()
    for (const relativePath of component.files) {
      validateRelativePath(relativePath, 'LICENSE_COMPONENT_INVALID', 'Component file')
      if (componentPaths.has(relativePath)) {
        fail('LICENSE_COMPONENT_INVALID', 'Component file list contains duplicates')
      }
      componentPaths.add(relativePath)
      const manifestRecord = manifestFiles.get(relativePath)
      if (manifestRecord === undefined) {
        fail('LICENSE_FILE_UNOWNED', 'Component references a file outside the manifest')
      }
      if (ownedFiles.has(relativePath)) {
        fail('LICENSE_COMPONENT_INVALID', 'Runtime file has multiple component owners')
      }
      ownedFiles.set(relativePath, component.name)
      files.push({ ...manifestRecord })
    }
    files.sort((left, right) => compareCodePoints(left.path, right.path))
    receipts.push({
      files,
      kind: component.kind,
      license: component.license,
      name: component.name,
      noticePath: component.noticePath,
      noticeSha256: sha256(noticeBytes),
      version: component.version
    })
  }
  for (const kind of REQUIRED_SINGLETON_KINDS) {
    if (kindCounts.get(kind) !== 1) {
      fail('LICENSE_COMPONENT_MISSING', `Required ${kind} license component is missing`)
    }
  }
  if ((kindCounts.get('package') ?? 0) < 1) {
    fail('LICENSE_COMPONENT_MISSING', 'Required package license component is missing')
  }
  if (ownedFiles.size !== manifestFiles.size) {
    fail('LICENSE_FILE_UNOWNED', 'Every runtime file must have exactly one component owner')
  }
  receipts.sort((left, right) => {
    const kindOrder = compareCodePoints(left.kind, right.kind)
    return kindOrder === 0 ? compareCodePoints(left.name, right.name) : kindOrder
  })
  return receipts
}

export function generateLicenseClosure(options) {
  exactKeys(
    options,
    ['components', 'manifestPath', 'outputPath', 'runtimeRoot', 'sbomPath'],
    'LICENSE_ARGUMENT_INVALID',
    'License closure options'
  )
  if (typeof options.runtimeRoot !== 'string' || options.runtimeRoot.length === 0) {
    fail('LICENSE_ARGUMENT_INVALID', 'Explicit runtime root is required')
  }
  const runtimeRoot = path.resolve(options.runtimeRoot)
  const rootStat = fs.lstatSync(runtimeRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    fail('LICENSE_ARGUMENT_INVALID', 'Runtime root must be a regular directory')
  }
  const manifestPath = requireExplicitFile(
    runtimeRoot,
    options.manifestPath,
    'runtime-manifest.json',
    'LICENSE_MANIFEST_INVALID',
    'Runtime manifest'
  )
  const sbomPath = requireExplicitFile(
    runtimeRoot,
    options.sbomPath,
    'sbom.spdx.json',
    'LICENSE_SBOM_MISMATCH',
    'Runtime SBOM'
  )
  const outputPath = path.join(runtimeRoot, 'license-closure.json')
  if (path.resolve(options.outputPath) !== outputPath) {
    fail('LICENSE_ARGUMENT_INVALID', 'License output must use the fixed runtime path')
  }
  if (fs.existsSync(outputPath)) {
    fail('LICENSE_OUTPUT_COLLISION', 'License closure output already exists')
  }

  const manifestBytes = fs.readFileSync(manifestPath)
  const sbomBytes = fs.readFileSync(sbomPath)
  const manifest = readJson(manifestPath, 'LICENSE_MANIFEST_INVALID', 'Runtime manifest')
  const sbom = readJson(sbomPath, 'LICENSE_SBOM_MISMATCH', 'Runtime SBOM')
  const manifestFiles = indexEvidenceFiles(
    manifest.files,
    'LICENSE_MANIFEST_INVALID',
    'Runtime manifest'
  )
  const sbomFiles = indexEvidenceFiles(sbom.files, 'LICENSE_SBOM_MISMATCH', 'Runtime SBOM')
  const components = validateComponents(options.components, runtimeRoot, manifestFiles)
  validateFileCoverage(runtimeRoot, manifestFiles, sbomFiles)
  const receipt = {
    components,
    outputPath,
    runtimeManifestDigest: sha256(manifestBytes),
    sbomDigest: sha256(sbomBytes),
    schemaVersion: 1,
    status: 'Verified'
  }
  const handle = fs.openSync(outputPath, 'wx', 0o600)
  try {
    fs.writeFileSync(handle, `${JSON.stringify(receipt, null, 2)}\n`)
    fs.fsyncSync(handle)
  } finally {
    fs.closeSync(handle)
  }
  const directoryHandle = fs.openSync(runtimeRoot, 'r')
  try {
    fs.fsyncSync(directoryHandle)
  } finally {
    fs.closeSync(directoryHandle)
  }
  return Object.freeze(receipt)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stderr.write(`${JSON.stringify({ code: 'LICENSE_ARGUMENT_INVALID', status: 'Fail' })}\n`)
  process.exitCode = 1
}
