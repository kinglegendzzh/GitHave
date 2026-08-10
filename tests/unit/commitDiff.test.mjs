import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildDiffLines,
  splitFilePath,
  sumDiffStats
} from '../../src/renderer/src/utils/commitDiff.js'

test('buildDiffLines keeps original and new line numbers distinct', () => {
  const lines = buildDiffLines('one\ntwo\nthree\nfour', [
    {
      OldStart: 2,
      OldLines: 1,
      NewStart: 2,
      NewLines: 2,
      Diff: 'two updated\ntwo extra'
    }
  ])

  assert.deepEqual(lines, [
    { oldLineNumber: 1, newLineNumber: 1, text: 'one', type: 'normal' },
    { oldLineNumber: 2, newLineNumber: null, text: 'two', type: 'del' },
    { oldLineNumber: null, newLineNumber: 2, text: 'two updated', type: 'add' },
    { oldLineNumber: null, newLineNumber: 3, text: 'two extra', type: 'add' },
    { oldLineNumber: 3, newLineNumber: 4, text: 'three', type: 'normal' },
    { oldLineNumber: 4, newLineNumber: 5, text: 'four', type: 'normal' }
  ])
})

test('buildDiffLines orders hunks by original-file position without mutating input', () => {
  const hunks = [
    { OldStart: 3, OldLines: 1, NewStart: 3, NewLines: 1, Diff: 'THREE' },
    { OldStart: 1, OldLines: 1, NewStart: 1, NewLines: 1, Diff: 'ONE' }
  ]
  const snapshot = structuredClone(hunks)

  const lines = buildDiffLines('one\ntwo\nthree', hunks)

  assert.equal(lines[0].text, 'one')
  assert.equal(lines[0].type, 'del')
  assert.equal(lines.at(-1).text, 'THREE')
  assert.deepEqual(hunks, snapshot)
})

test('path and aggregate helpers normalize review metadata', () => {
  assert.deepEqual(splitFilePath('src\\review\\DiffPane.vue'), {
    basename: 'DiffPane.vue',
    directory: 'src/review'
  })
  assert.deepEqual(
    sumDiffStats([
      { Additions: 7, Deletions: 2 },
      { Additions: '3', Deletions: -5 }
    ]),
    { files: 2, additions: 10, deletions: 2 }
  )
})
