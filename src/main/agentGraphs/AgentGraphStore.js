import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { createEmptyAgentGraph, validateAgentGraph } from './AgentGraphSchema.js'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

// App windows share a Main process. Keep the read/compare/rename sequence indivisible per file.
const pendingAccess = new Map()

function inOrder(file, action) {
  const previous = pendingAccess.get(file) ?? Promise.resolve()
  const next = previous.then(action, action)
  pendingAccess.set(file, next)
  return next.finally(() => {
    if (pendingAccess.get(file) === next) pendingAccess.delete(file)
  })
}

export class AgentGraphStoreError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentGraphStoreError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentGraphStoreError(code, message)
}

function graphIdForRepo(repoId) {
  if (typeof repoId !== 'string' || !ID_PATTERN.test(repoId)) {
    fail('AGENT_GRAPH_REPOSITORY_INVALID', 'Repository id is invalid')
  }
  return `repo-${crypto.createHash('sha256').update(repoId, 'utf8').digest('hex').slice(0, 24)}`
}

async function assertSafeDirectory(rootDirectory) {
  try {
    const stats = await fs.lstat(rootDirectory)
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      fail('AGENT_GRAPH_STORE_UNSAFE', 'Agent graph store root is unsafe')
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await fs.mkdir(rootDirectory, { recursive: true, mode: 0o700 })
    const stats = await fs.lstat(rootDirectory)
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      fail('AGENT_GRAPH_STORE_UNSAFE', 'Agent graph store root is unsafe')
    }
  }
}

async function assertSafeFile(filePath, { optional = false } = {}) {
  try {
    const stats = await fs.lstat(filePath)
    if (stats.isSymbolicLink() || !stats.isFile()) {
      fail('AGENT_GRAPH_STORE_UNSAFE', 'Agent graph file is unsafe')
    }
    return true
  } catch (error) {
    if (optional && error?.code === 'ENOENT') return false
    throw error
  }
}

async function syncDirectory(rootDirectory) {
  try {
    const handle = await fs.open(rootDirectory, 'r')
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (process.platform !== 'win32') throw error
  }
}

export function createAgentGraphStore({ rootDirectory } = {}) {
  if (typeof rootDirectory !== 'string' || !path.isAbsolute(rootDirectory)) {
    fail('AGENT_GRAPH_STORE_INVALID', 'Agent graph store root must be absolute')
  }

  function filePath(graphId) {
    if (typeof graphId !== 'string' || !ID_PATTERN.test(graphId)) {
      fail('AGENT_GRAPH_ID_INVALID', 'Agent graph id is invalid')
    }
    return path.join(rootDirectory, `${graphId}.json`)
  }

  async function read(graphId, options) {
    return inOrder(filePath(graphId), () => readFile(graphId, options))
  }

  async function readFile(graphId, { optional = false } = {}) {
    await assertSafeDirectory(rootDirectory)
    const target = filePath(graphId)
    if (!(await assertSafeFile(target, { optional }))) return null
    let decoded
    try {
      decoded = JSON.parse(await fs.readFile(target, 'utf8'))
    } catch (error) {
      fail('AGENT_GRAPH_STORE_CORRUPT', `Agent graph cannot be decoded: ${error.message}`)
    }
    const stored = validateAgentGraph(decoded)
    if (stored.graphId !== graphId || graphIdForRepo(stored.repoId) !== graphId) {
      fail('AGENT_GRAPH_REPOSITORY_MISMATCH', 'Stored graph identity does not match its repository')
    }
    return stored
  }

  async function write(graph, expectedRevision) {
    const validated = validateAgentGraph(graph)
    if (validated.graphId !== graphIdForRepo(validated.repoId)) {
      fail('AGENT_GRAPH_REPOSITORY_MISMATCH', 'Graph identity does not match its repository')
    }
    const target = filePath(validated.graphId)
    return inOrder(target, () => persist(target, validated, expectedRevision))
  }

  async function persist(target, validated, expectedRevision) {
    const existing = await readFile(validated.graphId, { optional: true })
    const actualRevision = existing?.revision ?? 0
    if (validated.revision !== expectedRevision || expectedRevision !== actualRevision) {
      fail('AGENT_GRAPH_REVISION_CONFLICT', 'Agent graph changed in another window')
    }
    if (existing && existing.repoId !== validated.repoId) {
      fail('AGENT_GRAPH_REPOSITORY_MISMATCH', 'Agent graph repository cannot be changed')
    }
    const next = validateAgentGraph({ ...validated, revision: actualRevision + 1 })
    const temporary = path.join(
      rootDirectory,
      `.${validated.graphId}.${process.pid}.${crypto.randomUUID()}.tmp`
    )
    const handle = await fs.open(temporary, 'wx', 0o600)
    try {
      try {
        await handle.writeFile(`${JSON.stringify(next, null, 2)}\n`, 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      await assertSafeFile(target, { optional: true })
      await fs.rename(temporary, target)
      await syncDirectory(rootDirectory)
    } catch (error) {
      await fs.unlink(temporary).catch(() => undefined)
      throw error
    }
    return next
  }

  async function getOrCreate(repoId) {
    const graphId = graphIdForRepo(repoId)
    const existing = await read(graphId, { optional: true })
    if (existing) {
      if (existing.repoId !== repoId) {
        fail('AGENT_GRAPH_REPOSITORY_MISMATCH', 'Agent graph repository does not match')
      }
      return existing
    }
    return createEmptyAgentGraph({ graphId, repoId })
  }

  return Object.freeze({ getOrCreate, read, write })
}
