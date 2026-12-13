import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const componentPath = path.join(repositoryRoot, 'src/renderer/src/views3/DiffViewer.vue')
const source = fs.readFileSync(componentPath, 'utf8')

assert.equal(
  /diffDocument\s*:\s*\{/.test(source),
  true,
  'P6-12A RED: DiffViewer must accept neutral diffDocument input'
)

test('accepts neutral document or file arrays while preserving commitRecord', () => {
  assert.match(source, /commitRecord\s*:\s*\{\s*type\s*:\s*Object\s*,\s*default\s*:\s*null/)
  assert.match(source, /diffDocument\s*:\s*\{\s*type\s*:\s*Object\s*,\s*default\s*:\s*null/)
  assert.match(source, /fileDiffs\s*:\s*\{\s*type\s*:\s*Array\s*,\s*default\s*:\s*\(\)\s*=>\s*\[\]/)
  assert.match(source, /props\.commitRecord\?\.FileDiffs/)
  assert.match(source, /props\.diffDocument\?\.files/)
  assert.match(source, /props\.fileDiffs/)
})

test('normalizes display-only files and renders rename and binary metadata', () => {
  for (const field of [
    'displayOldName',
    'displayNewName',
    'changeKind',
    'isBinary',
    'hunks'
  ]) {
    assert.match(source, new RegExp(`file\\.${field}`))
  }
  assert.match(source, /function\s+buildNeutralDiffLines\s*\(/)
  assert.match(source, /line\.kind\s*===\s*['"]added['"]/)
  assert.match(source, /line\.oldLine/)
  assert.match(source, /line\.newLine/)
  assert.match(source, /activeFile\?\.IsBinary/)
  assert.match(source, /activeFile\?\.ChangeKind\s*===\s*['"]renamed['"]/)
  assert.doesNotMatch(source, /as\s+CommitRecord|Hash\s*:\s*['"]|AuthorName\s*:/)
})

test('fails closed on simultaneous legacy and neutral inputs', () => {
  assert.match(source, /const\s+inputConflict\s*=\s*computed/)
  assert.match(source, /props\.commitRecord[\s\S]*?hasNeutralInput/)
  assert.match(source, /if\s*\(inputConflict\.value\)\s*\{[\s\S]*?return\s+\[\]/)
  assert.match(source, /console\.error\s*\([\s\S]*?DiffViewer[\s\S]*?input conflict/)
  assert.match(source, /<CrFileNav\s+:files=['"]viewFiles['"]/)
})

test('keeps existing title, navigation, and child diff components', () => {
  assert.match(source, /CrDiffPane/)
  assert.match(source, /CrFileNav/)
  assert.match(source, /CrInsightPanel/)
  assert.match(source, /props\.commitRecord\?\.Message/)
  assert.match(source, /emit\(['"]previous['"]\)/)
  assert.match(source, /emit\(['"]next['"]\)/)
})
