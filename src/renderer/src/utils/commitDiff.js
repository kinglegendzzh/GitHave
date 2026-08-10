/**
 * Build a review-friendly line model while preserving the legacy hunk semantics:
 * FullContent is the original file and Hunk.Diff contains inserted lines.
 */
export function buildDiffLines(fullContent = '', hunks = []) {
  const source = typeof fullContent === 'string' ? fullContent : String(fullContent || '')
  const originalLines = source === '' ? [] : source.split('\n')

  if (!Array.isArray(hunks) || hunks.length === 0) {
    return originalLines.map((text, index) => ({
      oldLineNumber: index + 1,
      newLineNumber: index + 1,
      text,
      type: 'normal'
    }))
  }

  const sortedHunks = [...hunks]
    .filter((hunk) => hunk && Number.isFinite(Number(hunk.OldStart)))
    .sort((a, b) => Number(a.OldStart) - Number(b.OldStart))

  const result = []
  let sourceIndex = 0
  let oldLineNumber = 1
  let newLineNumber = 1

  for (const hunk of sortedHunks) {
    const hunkStartIndex = Math.max(0, Number(hunk.OldStart || 1) - 1)

    while (sourceIndex < hunkStartIndex && sourceIndex < originalLines.length) {
      result.push({
        oldLineNumber: oldLineNumber++,
        newLineNumber: newLineNumber++,
        text: originalLines[sourceIndex++],
        type: 'normal'
      })
    }

    const deletedCount = Math.max(0, Number(hunk.OldLines || 0))
    for (let offset = 0; offset < deletedCount && sourceIndex < originalLines.length; offset += 1) {
      result.push({
        oldLineNumber: oldLineNumber++,
        newLineNumber: null,
        text: originalLines[sourceIndex++],
        type: 'del'
      })
    }

    if (typeof hunk.Diff === 'string' && hunk.Diff.trim() !== '') {
      for (const text of hunk.Diff.split('\n')) {
        result.push({
          oldLineNumber: null,
          newLineNumber: newLineNumber++,
          text,
          type: 'add'
        })
      }
    }
  }

  while (sourceIndex < originalLines.length) {
    result.push({
      oldLineNumber: oldLineNumber++,
      newLineNumber: newLineNumber++,
      text: originalLines[sourceIndex++],
      type: 'normal'
    })
  }

  return result
}

export function splitFilePath(filename = '') {
  const normalized = String(filename || '').replaceAll('\\', '/')
  const separator = normalized.lastIndexOf('/')

  if (separator < 0) {
    return { basename: normalized || 'Unknown file', directory: '' }
  }

  return {
    basename: normalized.slice(separator + 1) || normalized,
    directory: normalized.slice(0, separator)
  }
}

export function sumDiffStats(files = []) {
  return (Array.isArray(files) ? files : []).reduce(
    (totals, file) => ({
      files: totals.files + 1,
      additions: totals.additions + Math.max(0, Number(file?.Additions || 0)),
      deletions: totals.deletions + Math.max(0, Number(file?.Deletions || 0))
    }),
    { files: 0, additions: 0, deletions: 0 }
  )
}
