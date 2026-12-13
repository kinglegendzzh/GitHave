import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'
import { TextDecoder } from 'node:util'

const MAX_BYTES = 4 * 1024 * 1024
const MAX_RECORDS = 4096
const STATES = new Set([
  'private_hint',
  'local_hypothesis',
  'contested',
  'provisional_consensus',
  'canonical'
])
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const VERSIONS = new Set(['dm.core.memory-unit.v0.1', 'dm.core.memory-unit.v0.2'])
const CHANNEL = 'githave-project-memory:preview'

function invalid() {
  throw new Error('Invalid project memory')
}

function allowedFile(file) {
  return (
    typeof file === 'string' &&
    path.isAbsolute(file) &&
    !/^[\\/]{2}/u.test(file) &&
    !file.includes('\0') &&
    !file
      .split(/[\\/]/u)
      .some((part) => /^(?:\.env(?:\.|$)|secrets$|\.ssh$|\.aws$|\.\.$)/iu.test(part)) &&
    !path.basename(file).includes(':') &&
    /\.(?:json|jsonl)$/iu.test(file)
  )
}

function sameFile(before, after) {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.size === after.size &&
    before.mtimeMs === after.mtimeMs &&
    before.ctimeMs === after.ctimeMs &&
    after.isFile() &&
    after.nlink === 1
  )
}

async function readSnapshot(file) {
  if (!allowedFile(file)) invalid()
  const before = await lstat(file)
  if (!before.isFile() || before.size > MAX_BYTES || before.nlink !== 1) invalid()
  const canonical = await realpath(file)
  if (!allowedFile(canonical)) invalid()
  const handle = await open(
    canonical,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  try {
    if (!sameFile(before, await handle.stat())) invalid()
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) invalid()
      offset += bytesRead
    }
    if (!sameFile(before, await handle.stat()) || !sameFile(before, await lstat(file))) invalid()
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } finally {
    await handle.close()
  }
}

function isSensitive(text) {
  return /(?:\b(?:bearer|basic)\s+[\w./+=-]{8,}|(?:api[-_ ]?key|access[-_ ]?token|authorization|password|private[-_ ]?key|secret|密码|密钥|令牌)["']?\s*[:=：]|-----BEGIN [\w ]*PRIVATE KEY|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{12,}|(?:https?|ssh):\/\/[^/\s]+@|[A-Za-z]:[\\/]|\/(?:Users|home|private|root|var|etc|Volumes)\/|[\p{Cf}\p{Cs}])/iu.test(
    text
  )
}

function projectRecords(raw, objectId) {
  const source = raw.trim()
  const rows = source.startsWith('[') ? JSON.parse(source) : source.split(/\r?\n/u, MAX_RECORDS + 1)
  if (!Array.isArray(rows) || rows.length > MAX_RECORDS) invalid()
  const latest = new Map()
  for (const row of rows) {
    if (typeof row === 'string' && !row.trim() && !source.startsWith('[')) continue
    const value = source.startsWith('[') ? row : JSON.parse(row)
    const id = value?.memory_id
    if (typeof id !== 'string' || !ID.test(id)) invalid()
    if (value._op === 'delete') {
      latest.delete(id)
      continue
    }
    if (
      (value._op !== undefined && value._op !== 'upsert') ||
      !VERSIONS.has(value.schema_version) ||
      typeof value.object_ref?.object_id !== 'string'
    )
      invalid()
    // Fold the entire log before filtering to prevent a moved record from resurfacing.
    latest.set(id, value)
  }

  const records = []
  for (const [id, value] of latest) {
    if (value.object_ref.object_id !== objectId) continue
    const text = value.interpretant?.operational_claim
    const confidence = value.interpretant?.confidence ?? value.confidence ?? null
    const state = value.social_status
    if (
      typeof text !== 'string' ||
      !text.trim() ||
      !STATES.has(state) ||
      (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1))
    )
      invalid()
    const claim = text.replace(/\s+/gu, ' ').trim()
    if (claim.length > 1200 || /\p{Cc}/u.test(claim) || isSensitive(claim) || isSensitive(id))
      continue
    records.push({ id, claim, confidence, state })
  }
  records.sort((a, b) => (b.confidence ?? -1) - (a.confidence ?? -1))
  return records.length
    ? { status: 'ok', records: records.slice(0, 20), objectId }
    : { status: 'empty', objectId }
}

function validInput(input) {
  return (
    input !== null &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    Reflect.ownKeys(input).length === 1 &&
    Object.hasOwn(input, 'repoId') &&
    typeof input.repoId === 'string' &&
    ID.test(input.repoId)
  )
}

export function registerProjectMemoryIpc({ ipcMain, authorizeSender, lookup, chooseFile }) {
  let pending = false
  let disposed = false
  const unavailable = Object.freeze({ status: 'unavailable' })
  ipcMain.handle(CHANNEL, async (event, input, ...extra) => {
    const authorized = () => !disposed && authorizeSender(event) === true
    if (!authorized() || pending) return unavailable
    if (extra.length || !validInput(input)) return { status: 'invalid' }
    pending = true
    try {
      const { repoId } = input
      const repo = await lookup(repoId)
      if (!authorized() || repo?.repoId !== repoId || !repo.root || !repo.remoteFingerprint)
        return unavailable
      const file = await chooseFile()
      if (!authorized()) return unavailable
      if (!file) return { status: 'cancelled' }
      const result = await readSnapshot(file)
        .then((raw) => projectRecords(raw, 'githave:repo:' + repoId))
        .catch(() => ({ status: 'invalid' }))
      const current = await lookup(repoId)
      if (
        !authorized() ||
        current?.repoId !== repoId ||
        current.root !== repo.root ||
        current.remoteFingerprint !== repo.remoteFingerprint
      )
        return unavailable
      return result
    } catch {
      // Neither dialog/file errors nor repository paths may cross the bridge.
      return unavailable
    } finally {
      pending = false
    }
  })
  return () => {
    if (disposed) return
    disposed = true
    ipcMain.removeHandler(CHANNEL)
  }
}
