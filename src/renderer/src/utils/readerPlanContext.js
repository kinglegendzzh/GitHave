// An editor position is a reading hint only. Never use it to open a file or resolve a root.
const safeName = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,159}$/u
const privateName =
  /(?:^|[._-])(?:env|secrets?|credentials?|passwords?|tokens?|api[_-]?keys?|private|id_rsa|id_ed25519|pem|pfx|p12|key|keystore|sqlite3?|db)(?:[._-]|$)/iu

export function readerPlanContext({ repoId, root, file, selection, lineCount, managed }) {
  if (
    managed ||
    typeof repoId !== 'string' ||
    !/^[\w.-]{1,128}$/u.test(repoId) ||
    typeof root !== 'string' ||
    typeof file !== 'string' ||
    !selection ||
    !Number.isSafeInteger(lineCount)
  )
    return null

  const base = root.replaceAll('\\', '/').replace(/\/+$/u, '')
  const normalized = file.replaceAll('\\', '/')
  if (!/^(?:[A-Za-z]:)?\/[^/]/u.test(base) || !normalized.startsWith(base + '/')) return null
  const parts = normalized.slice(base.length + 1).split('/')
  if (parts.some((part) => !part || part.startsWith('.') || privateName.test(part))) return null
  const name = parts.at(-1)
  if (!safeName.test(name) || name.includes('..')) return null

  const { startLineNumber: start, endLineNumber: end, endColumn } = selection
  if (
    ![start, end, endColumn].every(Number.isSafeInteger) ||
    start < 1 ||
    end < start ||
    end > lineCount ||
    endColumn < 1
  )
    return null
  // Monaco's final column is exclusive. A selection ending at column 1 skips that line.
  const last = end > start && endColumn === 1 ? end - 1 : end
  return Object.freeze({ repoId, name, start, last })
}

export async function openWithReaderContext(workspace, reference, open) {
  workspace.readingReference = reference
  let opened = false
  try {
    opened = await open()
    return opened
  } finally {
    if (!opened && workspace.readingReference === reference) workspace.readingReference = null
  }
}

export function takeReaderContext(workspace, repoId) {
  const reference = workspace?.readingReference
  if (!reference) return null
  workspace.readingReference = null
  if (
    reference.repoId !== repoId ||
    workspace.status !== 'ready' ||
    !workspace.repos.some((repo) => repo.id === repoId)
  )
    return null
  return reference
}
