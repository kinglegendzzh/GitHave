import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const CURRENT_SCHEMA_VERSION = 2
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024
const MAX_BINDINGS = 10_000
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/
const DOCUMENT_KEYS = Object.freeze(['schemaVersion', 'defaultCompanyId', 'bindings'])
const V1_DOCUMENT_KEYS = Object.freeze(['schemaVersion', 'defaultCompanyId', 'projects'])
const BINDING_KEYS = Object.freeze([
  'repoId',
  'companyId',
  'projectId',
  'remoteFingerprint',
  'lastConfirmedRoot'
])
const V1_BINDING_KEYS = Object.freeze([
  'repoId',
  'companyId',
  'projectId',
  'remoteFingerprint',
  'root'
])

export class RepoProjectBindingError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RepoProjectBindingError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RepoProjectBindingError(code, message)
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

function assertExactKeys(value, expected, code = 'BINDING_DOCUMENT_INVALID') {
  if (!isPlainObject(value)) fail(code, 'Binding data must be a closed object')
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, 'Binding data has unknown or missing fields')
  }
}

function assertIdentifier(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail('BINDING_INPUT_INVALID', `${label} is invalid`)
  }
  return value
}

function assertRemoteFingerprint(value) {
  if (typeof value !== 'string' || !FINGERPRINT_PATTERN.test(value)) {
    fail('BINDING_INPUT_INVALID', 'remoteFingerprint is invalid')
  }
  return value
}

function assertRoot(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 4096 ||
    value.includes('\0') ||
    (!path.posix.isAbsolute(value) && !path.win32.isAbsolute(value))
  ) {
    fail('BINDING_INPUT_INVALID', 'lastConfirmedRoot is invalid')
  }
  return value
}

function freezeBinding(value) {
  return Object.freeze({
    repoId: value.repoId,
    companyId: value.companyId,
    projectId: value.projectId,
    remoteFingerprint: value.remoteFingerprint,
    lastConfirmedRoot: value.lastConfirmedRoot
  })
}

function validateBinding(value, keys = BINDING_KEYS) {
  assertExactKeys(value, keys, 'BINDING_DOCUMENT_INVALID')
  const rootKey = keys === V1_BINDING_KEYS ? 'root' : 'lastConfirmedRoot'
  return freezeBinding({
    repoId: assertIdentifier(value.repoId, 'repoId'),
    companyId: assertIdentifier(value.companyId, 'companyId'),
    projectId: assertIdentifier(value.projectId, 'projectId'),
    remoteFingerprint: assertRemoteFingerprint(value.remoteFingerprint),
    lastConfirmedRoot: assertRoot(value[rootKey])
  })
}

function validateMutationBinding(value) {
  try {
    assertExactKeys(value, BINDING_KEYS, 'BINDING_INPUT_INVALID')
    return validateBinding(value)
  } catch (error) {
    if (error instanceof RepoProjectBindingError && error.code === 'BINDING_DOCUMENT_INVALID') {
      fail('BINDING_INPUT_INVALID', 'Binding mutation is invalid')
    }
    throw error
  }
}

function normalizedDocument(defaultCompanyId, bindings) {
  const ordered = [...bindings]
    .map((entry) => freezeBinding(entry))
    .sort((left, right) => compareCodePoints(left.repoId, right.repoId))
  return Object.freeze({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    defaultCompanyId,
    bindings: Object.freeze(ordered)
  })
}

function validateUniqueBindings(bindings) {
  if (!Array.isArray(bindings) || bindings.length > MAX_BINDINGS) {
    fail('BINDING_DOCUMENT_INVALID', 'Binding list is invalid')
  }
  const repoIds = new Set()
  const validated = bindings.map((entry) => {
    const binding = validateBinding(entry)
    if (repoIds.has(binding.repoId)) {
      fail('BINDING_DOCUMENT_INVALID', 'Binding repoId is duplicated')
    }
    repoIds.add(binding.repoId)
    return binding
  })
  return validated
}

function parseDocument(bytes) {
  let value
  try {
    value = JSON.parse(bytes)
  } catch {
    fail('BINDING_DOCUMENT_INVALID', 'Binding document is not valid JSON')
  }
  if (!isPlainObject(value) || !Number.isSafeInteger(value.schemaVersion)) {
    fail('BINDING_DOCUMENT_INVALID', 'Binding document version is invalid')
  }
  if (value.schemaVersion !== 1 && value.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    fail('BINDING_SCHEMA_UNSUPPORTED', 'Binding document schema is unsupported')
  }

  if (value.schemaVersion === 1) {
    assertExactKeys(value, V1_DOCUMENT_KEYS)
    if (!Array.isArray(value.projects) || value.projects.length > MAX_BINDINGS) {
      fail('BINDING_DOCUMENT_INVALID', 'Legacy binding list is invalid')
    }
    const repoIds = new Set()
    const bindings = value.projects.map((entry) => {
      const binding = validateBinding(entry, V1_BINDING_KEYS)
      if (repoIds.has(binding.repoId)) {
        fail('BINDING_DOCUMENT_INVALID', 'Legacy binding repoId is duplicated')
      }
      repoIds.add(binding.repoId)
      return binding
    })
    const defaultCompanyId = value.defaultCompanyId === null
      ? null
      : assertIdentifier(value.defaultCompanyId, 'defaultCompanyId')
    return { document: normalizedDocument(defaultCompanyId, bindings), migrated: true }
  }

  assertExactKeys(value, DOCUMENT_KEYS)
  const defaultCompanyId = value.defaultCompanyId === null
    ? null
    : assertIdentifier(value.defaultCompanyId, 'defaultCompanyId')
  return {
    document: normalizedDocument(defaultCompanyId, validateUniqueBindings(value.bindings)),
    migrated: false
  }
}

function freezeResult(value) {
  if (Array.isArray(value)) return Object.freeze(value.map((entry) => freezeResult(entry)))
  if (!isPlainObject(value)) return value
  const result = {}
  for (const [key, entry] of Object.entries(value)) result[key] = freezeResult(entry)
  return Object.freeze(result)
}

function assertStoreFile(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    fail('BINDING_STORE_INVALID', 'Binding store file is invalid')
  }
  const directory = path.dirname(filePath)
  let directoryStats
  try {
    directoryStats = fs.lstatSync(directory)
  } catch {
    fail('BINDING_STORE_INVALID', 'Binding store directory is unavailable')
  }
  if (!directoryStats.isDirectory() || directoryStats.isSymbolicLink()) {
    fail('BINDING_STORE_INVALID', 'Binding store directory is unavailable')
  }
  return { directory, filePath: path.resolve(filePath) }
}

function readExistingDocument(filePath) {
  let stats
  try {
    stats = fs.lstatSync(filePath)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {
        document: normalizedDocument(null, []),
        migrated: false,
        exists: false
      }
    }
    fail('BINDING_DOCUMENT_INVALID', 'Binding document is unavailable')
  }
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size > MAX_DOCUMENT_BYTES) {
    fail('BINDING_DOCUMENT_INVALID', 'Binding document file is invalid')
  }
  let bytes
  try {
    bytes = fs.readFileSync(filePath, 'utf8')
  } catch {
    fail('BINDING_DOCUMENT_INVALID', 'Binding document is unreadable')
  }
  return { ...parseDocument(bytes), exists: true }
}

function notify(observe, operation) {
  if (observe) observe(operation)
}

export class RepoProjectBindingStore {
  #directory
  #document
  #filePath
  #observe

  static open({ filePath, observe } = {}) {
    if (observe !== undefined && typeof observe !== 'function') {
      fail('BINDING_STORE_INVALID', 'Binding store observer is invalid')
    }
    return new RepoProjectBindingStore(filePath, observe)
  }

  constructor(filePath, observe) {
    const target = assertStoreFile(filePath)
    this.#directory = target.directory
    this.#filePath = target.filePath
    this.#observe = observe
    const loaded = readExistingDocument(this.#filePath)
    this.#document = loaded.document
    if (loaded.migrated) this.#writeDocument(this.#document)
  }

  snapshot() {
    return freezeResult(this.#document)
  }

  getBinding(repoId) {
    assertIdentifier(repoId, 'repoId')
    const binding = this.#document.bindings.find((entry) => entry.repoId === repoId)
    return binding ? freezeBinding(binding) : null
  }

  bindingsForFingerprint(remoteFingerprint) {
    assertRemoteFingerprint(remoteFingerprint)
    return Object.freeze(
      this.#document.bindings
        .filter((entry) => entry.remoteFingerprint === remoteFingerprint)
        .map((entry) => freezeBinding(entry))
    )
  }

  ensureDefaultCompany(companyId) {
    assertIdentifier(companyId, 'companyId')
    if (this.#document.defaultCompanyId === companyId) {
      return freezeResult({ status: 'existing', companyId })
    }
    if (this.#document.defaultCompanyId !== null) {
      return freezeResult({
        status: 'needs_confirmation',
        companyId: this.#document.defaultCompanyId,
        proposedCompanyId: companyId
      })
    }
    const next = normalizedDocument(companyId, this.#document.bindings)
    this.#commit(next)
    return freezeResult({ status: 'created', companyId })
  }

  bindProject(input) {
    const candidate = validateMutationBinding(input)
    const existing = this.#document.bindings.find((entry) => entry.repoId === candidate.repoId)
    if (existing) {
      if (
        existing.companyId !== candidate.companyId ||
        existing.projectId !== candidate.projectId
      ) {
        return freezeResult({
          status: 'needs_confirmation',
          reason: 'project_identity_mismatch',
          binding: freezeBinding(existing)
        })
      }
      if (existing.remoteFingerprint !== candidate.remoteFingerprint) {
        return freezeResult({
          status: 'needs_confirmation',
          reason: 'remote_fingerprint_mismatch',
          binding: freezeBinding(existing)
        })
      }
      if (existing.lastConfirmedRoot === candidate.lastConfirmedRoot) {
        return freezeResult({ status: 'existing', binding: freezeBinding(existing) })
      }
      const next = normalizedDocument(
        this.#document.defaultCompanyId,
        this.#document.bindings.map((entry) =>
          entry.repoId === candidate.repoId ? candidate : entry
        )
      )
      this.#commit(next)
      return freezeResult({ status: 'moved', binding: freezeBinding(candidate) })
    }

    const candidates = this.#document.bindings
      .filter((entry) => entry.remoteFingerprint === candidate.remoteFingerprint)
      .map((entry) => entry.repoId)
      .sort(compareCodePoints)
    if (candidates.length > 0) {
      return freezeResult({
        status: 'needs_confirmation',
        reason: 'remote_fingerprint_ambiguous',
        candidateRepoIds: candidates
      })
    }
    const next = normalizedDocument(this.#document.defaultCompanyId, [
      ...this.#document.bindings,
      candidate
    ])
    this.#commit(next)
    return freezeResult({ status: 'bound', binding: freezeBinding(candidate) })
  }

  confirmProjectBinding(input) {
    const candidate = validateMutationBinding(input)
    if (
      this.#document.defaultCompanyId !== null &&
      this.#document.defaultCompanyId !== candidate.companyId
    ) {
      fail('BINDING_COMPANY_MISMATCH', 'Binding company does not match the default Company')
    }
    const retained = this.#document.bindings.filter((entry) => entry.repoId !== candidate.repoId)
    const next = normalizedDocument(this.#document.defaultCompanyId, [...retained, candidate])
    this.#commit(next)
    return freezeResult({ status: 'confirmed', binding: freezeBinding(candidate) })
  }

  #commit(document) {
    this.#writeDocument(document)
    this.#document = document
  }

  #writeDocument(document) {
    const bytes = Buffer.from(`${JSON.stringify(document)}\n`)
    const temporary = path.join(
      this.#directory,
      `.repo-project-bindings-${process.pid}-${crypto.randomBytes(12).toString('hex')}.tmp`
    )
    let descriptor
    let directoryDescriptor
    try {
      notify(this.#observe, 'open-temp-exclusive')
      descriptor = fs.openSync(temporary, 'wx', 0o600)
      notify(this.#observe, 'write-file')
      fs.writeFileSync(descriptor, bytes)
      notify(this.#observe, 'fsync-file')
      fs.fsyncSync(descriptor)
      notify(this.#observe, 'close-file')
      fs.closeSync(descriptor)
      descriptor = undefined
      notify(this.#observe, 'rename')
      fs.renameSync(temporary, this.#filePath)
      notify(this.#observe, 'open-directory')
      directoryDescriptor = fs.openSync(this.#directory, 'r')
      notify(this.#observe, 'fsync-directory')
      fs.fsyncSync(directoryDescriptor)
      notify(this.#observe, 'close-directory')
      fs.closeSync(directoryDescriptor)
      directoryDescriptor = undefined
    } catch {
      fail('BINDING_WRITE_FAILED', 'Binding document did not become durable')
    } finally {
      if (descriptor !== undefined) fs.closeSync(descriptor)
      if (directoryDescriptor !== undefined) fs.closeSync(directoryDescriptor)
      fs.rmSync(temporary, { force: true })
    }
  }
}

export const REPO_PROJECT_BINDING_SCHEMA_VERSION = CURRENT_SCHEMA_VERSION
