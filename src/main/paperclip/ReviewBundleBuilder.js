'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {
  evaluateVerificationPolicy,
  validateReviewDocument,
  validateSnapshotRecord,
  validateVerificationEvidence,
  validateVerificationPolicy
} = require('./reviewSnapshotContract')

const BUILD_KEYS = Object.freeze([
  'evidence',
  'snapshotRequest',
  'verificationPolicy',
  'workspaceRevision'
].sort())
const CHANGE_KIND = Object.freeze({
  A: 'added',
  C: 'copied',
  D: 'deleted',
  M: 'modified',
  R: 'renamed',
  T: 'modified',
  U: 'modified'
})

function builderError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, keys) {
  if (!isRecord(value)) return false
  const actual = Reflect.ownKeys(value)
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string') &&
    actual.slice().sort().every((key, index) => key === keys[index])
}

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function safeDisplayName(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048 || value.includes('\0')) {
    throw builderError('REVIEW_GIT_OUTPUT_INVALID', 'Git returned an invalid display name')
  }
  return value.replaceAll('\\', '/')
}

function parseNameStatus(output) {
  const tokens = output.split('\0')
  if (tokens.at(-1) === '') tokens.pop()
  const entries = []
  for (let index = 0; index < tokens.length;) {
    const statusToken = tokens[index++]
    const code = statusToken?.[0]
    if (!CHANGE_KIND[code]) {
      throw builderError('REVIEW_GIT_OUTPUT_INVALID', 'Git returned an invalid change status')
    }
    if (code === 'R' || code === 'C') {
      const oldName = safeDisplayName(tokens[index++])
      const newName = safeDisplayName(tokens[index++])
      entries.push({ changeKind: CHANGE_KIND[code], oldName, newName })
    } else {
      const name = safeDisplayName(tokens[index++])
      entries.push({
        changeKind: CHANGE_KIND[code],
        oldName: code === 'A' ? null : name,
        newName: code === 'D' ? null : name
      })
    }
  }
  return entries
}

function parseBinaryNames(output) {
  const names = new Set()
  for (const record of output.split('\0')) {
    const match = record.match(/^-\t-\t(.+)$/s)
    if (match) names.add(safeDisplayName(match[1]))
  }
  return names
}

function parseHunks(output) {
  const hunksByName = new Map()
  let name = null
  let hunk = null
  let oldLine = 0
  let newLine = 0
  for (const rawLine of output.split(/\r?\n/)) {
    const diffMatch = rawLine.match(/^diff --git a\/(.+) b\/(.+)$/)
    if (diffMatch) {
      name = safeDisplayName(diffMatch[2])
      if (!hunksByName.has(name)) hunksByName.set(name, [])
      hunk = null
      continue
    }
    if (name === null) continue
    const headerMatch = rawLine.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (headerMatch) {
      oldLine = Number(headerMatch[1])
      newLine = Number(headerMatch[2])
      hunk = { header: rawLine.slice(0, 2048), lines: [] }
      hunksByName.get(name).push(hunk)
      continue
    }
    if (!hunk || rawLine === '\\ No newline at end of file') continue
    const prefix = rawLine[0]
    const content = rawLine.slice(1, 65537)
    if (prefix === '+') {
      hunk.lines.push({ kind: 'added', content, oldLine: null, newLine })
      newLine += 1
    } else if (prefix === '-') {
      hunk.lines.push({ kind: 'deleted', content, oldLine, newLine: null })
      oldLine += 1
    } else if (prefix === ' ') {
      hunk.lines.push({ kind: 'context', content, oldLine, newLine })
      oldLine += 1
      newLine += 1
    }
  }
  return hunksByName
}

function safeWorkspaceFile(root, relativeName) {
  const absolute = path.resolve(root, relativeName)
  const relative = path.relative(root, absolute)
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw builderError('REVIEW_GIT_OUTPUT_INVALID', 'Git returned an invalid workspace entry')
  }
  return absolute
}

function untrackedHunks(root, relativeName) {
  const bytes = fs.readFileSync(safeWorkspaceFile(root, relativeName))
  if (bytes.includes(0)) return { binary: true, hunks: [] }
  const lines = bytes.toString('utf8').split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  return {
    binary: false,
    hunks: [{
      header: `@@ -0,0 +1,${lines.length} @@`,
      lines: lines.map((content, index) => ({
        kind: 'added',
        content: content.slice(0, 65536),
        oldLine: null,
        newLine: index + 1
      }))
    }]
  }
}

class ReviewBundleBuilder {
  #commandRunner
  #gitExecutable
  #idFactory
  #now
  #trustedProducerCatalog
  #workspaceSnapshotLease

  constructor(input) {
    if (!hasExactKeys(input, [
      'commandRunner',
      'gitExecutable',
      'idFactory',
      'now',
      'trustedProducerCatalog',
      'workspaceSnapshotLease'
    ]) ||
      typeof input.commandRunner !== 'function' ||
      typeof input.gitExecutable !== 'string' || !path.isAbsolute(input.gitExecutable) ||
      typeof input.idFactory !== 'function' ||
      typeof input.now !== 'function' ||
      !Array.isArray(input.trustedProducerCatalog) ||
      !input.workspaceSnapshotLease || typeof input.workspaceSnapshotLease.acquire !== 'function') {
      throw builderError('REVIEW_BUILDER_CONTRACT_INVALID', 'Review builder dependencies are invalid')
    }
    const trusted = new Map()
    for (const producer of input.trustedProducerCatalog) {
      if (!hasExactKeys(producer, ['executableDigest', 'producerId']) ||
          typeof producer.producerId !== 'string' ||
          !/^[a-f0-9]{64}$/.test(producer.executableDigest) ||
          trusted.has(producer.producerId)) {
        throw builderError('REVIEW_BUILDER_CONTRACT_INVALID', 'Trusted producer catalog is invalid')
      }
      trusted.set(producer.producerId, producer.executableDigest)
    }
    this.#commandRunner = input.commandRunner
    this.#gitExecutable = input.gitExecutable
    this.#idFactory = input.idFactory
    this.#now = input.now
    this.#trustedProducerCatalog = trusted
    this.#workspaceSnapshotLease = input.workspaceSnapshotLease
  }

  async build(input) {
    if (!hasExactKeys(input, BUILD_KEYS) ||
        !Number.isSafeInteger(input.workspaceRevision) || input.workspaceRevision < 0 ||
        !validateVerificationPolicy(input.verificationPolicy) ||
        !Array.isArray(input.evidence) ||
        input.evidence.some((entry) => !validateVerificationEvidence(entry))) {
      throw builderError('REVIEW_BUILD_INPUT_INVALID', 'Review build input is invalid')
    }

    const lease = await this.#workspaceSnapshotLease.acquire(input.snapshotRequest)
    const managed = isRecord(lease) && lease.consistency === 'managed_snapshot'
    const sourceRoot = managed ? lease.immutableRoot : input.snapshotRequest?.workspaceRoot
    if (typeof sourceRoot !== 'string' || sourceRoot.length === 0) {
      throw builderError('REVIEW_SOURCE_UNAVAILABLE', 'Review source is unavailable')
    }

    try {
      const initiallyHealthy = !managed || this.#leaseHealthy(lease)
      const diffDocument = this.#buildDiffDocument(sourceRoot)
      const finallyHealthy = !managed || this.#leaseHealthy(lease)
      const stable = managed && initiallyHealthy && finallyHealthy &&
        lease.verificationResult === 'verified_atomic'
      const snapshot = stable
        ? this.#snapshotRecord(lease, diffDocument.contentDigest, input.workspaceRevision)
        : null
      const normalizedEvidence = input.evidence.map((entry) =>
        this.#bindEvidence(entry, snapshot))
      const verificationStatus = stable
        ? evaluateVerificationPolicy(input.verificationPolicy, normalizedEvidence)
        : 'unverified'
      const document = {
        schemaVersion: 1,
        reviewId: this.#idFactory('review'),
        consistency: stable ? 'managed_snapshot' : 'live_unstable',
        workspaceRevision: input.workspaceRevision,
        snapshot,
        diffDocument,
        verificationPolicy: structuredClone(input.verificationPolicy),
        evidence: normalizedEvidence,
        verificationStatus,
        observedAt: this.#now()
      }
      if (!validateReviewDocument(document)) {
        throw builderError('REVIEW_DOCUMENT_INVALID', 'Review document failed the machine contract')
      }
      return Object.freeze(document)
    } finally {
      if (managed && typeof lease.release === 'function') await lease.release()
    }
  }

  #leaseHealthy(lease) {
    if (typeof lease.inspect !== 'function') return false
    const state = lease.inspect()
    return isRecord(state) && state.active === true && state.unmanagedMutation === false
  }

  #snapshotRecord(lease, contentDigest, workspaceRevision) {
    const snapshot = {
      snapshotId: lease.handleId,
      contentDigest,
      workspaceRevision,
      backendId: lease.backendId,
      backendVersion: lease.backendVersion,
      sourceIdentity: lease.sourceIdentity,
      snapshotIdentity: lease.snapshotIdentity,
      captureBoundary: lease.captureBoundary,
      verificationResult: lease.verificationResult
    }
    if (!validateSnapshotRecord(snapshot)) {
      throw builderError('REVIEW_SNAPSHOT_INVALID', 'Snapshot record failed the machine contract')
    }
    return snapshot
  }

  #bindEvidence(entry, snapshot) {
    const output = structuredClone(entry)
    const trustedDigest = this.#trustedProducerCatalog.get(output.producer.producerId)
    const trusted = trustedDigest !== undefined && trustedDigest === output.producer.executableDigest
    const completeSubject = output.subjectSnapshotId !== null &&
      output.subjectContentDigest !== null &&
      output.subjectWorkspaceRevision !== null
    if (!trusted || snapshot === null || !completeSubject) {
      output.binding = 'unbound'
    } else if (
      output.subjectSnapshotId === snapshot.snapshotId &&
      output.subjectContentDigest === snapshot.contentDigest &&
      output.subjectWorkspaceRevision === snapshot.workspaceRevision
    ) {
      output.binding = 'bound'
    } else {
      output.binding = 'stale'
    }
    if (!validateVerificationEvidence(output)) {
      throw builderError('REVIEW_EVIDENCE_INVALID', 'Review evidence failed the machine contract')
    }
    return Object.freeze(output)
  }

  #runGit(cwd, argv, allowFailure = false) {
    const invocation = Object.freeze({
      argv: Object.freeze(['-c', 'core.fsmonitor=false', ...argv]),
      cwd,
      encoding: 'utf8',
      executable: this.#gitExecutable,
      maxBuffer: 8 * 1024 * 1024,
      shell: false
    })
    const result = this.#commandRunner(invocation)
    if (!isRecord(result) || !Number.isInteger(result.status) ||
        typeof result.stdout !== 'string' || typeof result.stderr !== 'string') {
      throw builderError('REVIEW_GIT_EXECUTION_INVALID', 'Git runner result is invalid')
    }
    if (result.status !== 0 && !allowFailure) {
      throw builderError('REVIEW_GIT_READ_FAILED', 'Read-only Git inspection failed')
    }
    return result.status === 0 ? result.stdout : null
  }

  #buildDiffDocument(cwd) {
    const head = this.#runGit(cwd, ['rev-parse', '--verify', 'HEAD']).trim()
    const baseOutput = this.#runGit(cwd, ['rev-parse', '--verify', 'HEAD^'], true)
    const base = baseOutput === null ? null : baseOutput.trim()
    const phases = [
      base === null ? null : { argv: [base, head], label: 'committed' },
      { argv: ['--cached', head], label: 'staged' },
      { argv: [], label: 'unstaged' }
    ].filter(Boolean)
    const merged = new Map()
    for (const phase of phases) {
      const prefix = ['diff', '--no-ext-diff', '--no-color', '--find-renames']
      const names = parseNameStatus(this.#runGit(cwd, [...prefix, '--name-status', '-z', ...phase.argv]))
      const binaryNames = parseBinaryNames(
        this.#runGit(cwd, [...prefix, '--numstat', '-z', ...phase.argv])
      )
      const hunks = parseHunks(
        this.#runGit(cwd, [...prefix, '--patch', '--binary', '--unified=3', ...phase.argv])
      )
      for (const entry of names) {
        const key = `${entry.oldName || ''}\0${entry.newName || ''}`
        const displayName = entry.newName || entry.oldName
        const previous = merged.get(key)
        merged.set(key, {
          changeKind: entry.changeKind,
          oldName: entry.oldName,
          newName: entry.newName,
          binary: Boolean(previous?.binary || binaryNames.has(displayName)),
          hunks: [...(previous?.hunks || []), ...(hunks.get(displayName) || [])]
        })
      }
    }

    const untracked = this.#runGit(cwd, [
      'ls-files', '--others', '--exclude-standard', '-z'
    ]).split('\0').filter(Boolean)
    for (const rawName of untracked) {
      const name = safeDisplayName(rawName)
      const content = untrackedHunks(cwd, name)
      merged.set(`\0${name}`, {
        changeKind: 'untracked',
        oldName: null,
        newName: name,
        binary: content.binary,
        hunks: content.hunks
      })
    }

    const files = [...merged.values()]
      .sort((left, right) => (left.newName || left.oldName).localeCompare(right.newName || right.oldName, 'en'))
      .map((entry, index) => ({
        fileDiffId: this.#idFactory(`file-diff-${index}`),
        displayOldName: entry.oldName,
        displayNewName: entry.newName,
        changeKind: entry.changeKind,
        isBinary: entry.binary,
        hunks: entry.hunks
      }))
    const contentDigest = digest({
      provenance: { baseObjectId: base, headObjectId: head },
      files
    })
    return Object.freeze({
      schemaVersion: 1,
      contentDigest,
      provenance: Object.freeze({ baseObjectId: base, headObjectId: head }),
      files: Object.freeze(files)
    })
  }
}

module.exports = { ReviewBundleBuilder }
