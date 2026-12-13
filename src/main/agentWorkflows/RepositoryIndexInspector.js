import fs from 'node:fs'
import path from 'node:path'

const MISSING = Object.freeze({
  status: 'missing',
  hasDatabase: false,
  hasVectors: false,
  indexing: false,
  moduleAnalyzing: false,
  hasFullIndex: false
})

function stat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false })
}

function nonemptyFile(file) {
  const entry = stat(file)
  return entry?.isFile() === true && entry.size > 0
}

// The Main snapshot is synchronous. Bound the total work even for an untrusted checkout.
function hasZvecFunctions(indexRoot) {
  const root = path.join(indexRoot, 'zvec_collections')
  const functions = path.join(root, 'functions')
  if (!stat(root)?.isDirectory() || !stat(functions)?.isDirectory()) return false

  let remaining = 512
  function scan(directory, visit) {
    const handle = fs.opendirSync(directory)
    try {
      while (remaining > 0) {
        const entry = handle.readSync()
        if (!entry) break
        remaining--
        if (visit(entry)) return true
      }
      return false
    } finally {
      handle.closeSync()
    }
  }

  // Opening even an empty collection creates manifest.* and LOCK. Require a populated segment.
  let manifest = false
  let segment = false
  return scan(functions, (entry) => {
    const file = path.join(functions, entry.name)
    if (entry.isFile() && /^manifest\.\d+$/.test(entry.name)) {
      manifest ||= nonemptyFile(file)
    } else if (!segment && entry.isDirectory() && /^\d+$/.test(entry.name)) {
      let rows = false
      let vectors = false
      segment = scan(file, (part) => {
        if (!part.isFile()) return false
        if (/^scalar\.\d+\.ipc$/.test(part.name)) rows ||= nonemptyFile(path.join(file, part.name))
        if (/^dense_embedding\.index\.\d+\.proxima$/.test(part.name)) {
          vectors ||= nonemptyFile(path.join(file, part.name))
        }
        return rows && vectors
      })
    }
    return manifest && segment
  })
}

export function inspectRepositoryIndexDetails(repositoryRoot) {
  if (
    typeof repositoryRoot !== 'string' ||
    !path.isAbsolute(repositoryRoot) ||
    path.resolve(repositoryRoot) === path.parse(repositoryRoot).root
  ) {
    throw new TypeError('Repository root must be a non-root absolute path')
  }
  const indexRoot = path.join(repositoryRoot, '.gitgo')
  try {
    if (!stat(repositoryRoot)?.isDirectory() || !stat(indexRoot)?.isDirectory()) return MISSING
    const hasDatabase = nonemptyFile(path.join(indexRoot, 'code_index.db'))
    const hasVectors =
      nonemptyFile(path.join(indexRoot, 'code_index.faiss')) || hasZvecFunctions(indexRoot)
    // FlashMemory writes full_index.temp on success. Only the two worker locks mean busy.
    const full = stat(path.join(indexRoot, 'full_index.temp'))?.isFile() === true
    const indexing = Boolean(stat(path.join(indexRoot, 'indexing.temp')))
    const moduleAnalyzing = Boolean(stat(path.join(indexRoot, 'module_analyzer.temp')))
    let status = 'missing'
    if (indexing || moduleAnalyzing) status = 'indexing'
    else if (hasDatabase && hasVectors) status = 'ready'
    else if (hasDatabase || hasVectors) status = 'partial'
    return Object.freeze({
      status,
      hasDatabase,
      hasVectors,
      indexing,
      moduleAnalyzing,
      hasFullIndex: full && status === 'ready'
    })
  } catch (error) {
    // A concurrent refresh may remove or replace the collection while we inspect it.
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) {
      console.warn('[RepositoryIndex] Inspection failed', error.code)
    }
    return MISSING
  }
}

export function inspectRepositoryIndex(repositoryRoot) {
  const { status, hasDatabase, hasVectors, indexing, moduleAnalyzing } =
    inspectRepositoryIndexDetails(repositoryRoot)
  return Object.freeze({ status, hasDatabase, hasVectors, indexing, moduleAnalyzing })
}
