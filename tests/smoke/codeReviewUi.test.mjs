import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SFC_FILES = [
  'src/renderer/src/views3/CommitHistory.vue',
  'src/renderer/src/views3/DiffViewer.vue',
  'src/renderer/src/views/DiffViewerDemo.vue',
  'src/renderer/src/components/CodeReview/CrFileNav.vue',
  'src/renderer/src/components/CodeReview/CrDiffPane.vue',
  'src/renderer/src/components/CodeReview/CrInsightPanel.vue'
]

for (const relativePath of SFC_FILES) {
  test(`code review SFC compiles: ${relativePath}`, () => {
    const source = readFileSync(resolve(ROOT, relativePath), 'utf8')
    const { descriptor, errors } = parse(source, { filename: relativePath })
    assert.deepEqual(errors, [], `${relativePath}: SFC parse should succeed`)

    const template = compileTemplate({
      source: descriptor.template?.content || '',
      filename: relativePath,
      id: relativePath
    })
    assert.deepEqual(
      template.errors.map((error) => error.message || String(error)),
      [],
      `${relativePath}: template compile should succeed`
    )

    const script = compileScript(descriptor, { id: relativePath, sourceMap: false })
    assert.ok(script.content, `${relativePath}: script compile should produce output`)
  })
}

test('commit history wires explicit server pagination and a single weekly dialog', () => {
  const source = readFileSync(resolve(ROOT, 'src/renderer/src/views3/CommitHistory.vue'), 'utf8')
  assert.match(source, /page:\s*requestedPage/)
  assert.match(source, /size:\s*requestedPageSize/)
  assert.match(source, /@click="changePage\(filter\.page \+ 1\)"/)
  assert.match(source, /@change="changePageSize"/)
  assert.equal((source.match(/v-model="showWeeklyReportDialog"/g) || []).length, 1)
  assert.doesNotMatch(source, /<v-data-table/)

  const changePageBlock = source.slice(
    source.indexOf('async function changePage('),
    source.indexOf('async function changePageSize(')
  )
  assert.doesNotMatch(changePageBlock, /filter\.page\s*=/)
  assert.match(changePageBlock, /await fetchCommits/)
})

test('commit history ignores stale branch and commit responses', () => {
  const source = readFileSync(resolve(ROOT, 'src/renderer/src/views3/CommitHistory.vue'), 'utf8')
  const ensureBranchBlock = source.slice(
    source.indexOf('async function ensureBranch('),
    source.indexOf('function formatAuthor(')
  )
  const fetchCommitsBlock = source.slice(
    source.indexOf('async function fetchCommits('),
    source.indexOf('async function changePage(')
  )

  assert.match(ensureBranchBlock, /requestSequence !== branchRequestSequence/)
  assert.match(ensureBranchBlock, /filter\.repoID !== repoID/)
  assert.match(fetchCommitsBlock, /requestSequence !== commitRequestSequence/)
  assert.match(fetchCommitsBlock, /filter\.repoID !== repoID/)
  assert.match(fetchCommitsBlock, /filter\.branch !== branch/)
  assert.ok(
    fetchCommitsBlock.indexOf('const res = await filterCommits(params)') <
      fetchCommitsBlock.indexOf('filter.page = requestedPage')
  )
})

test('review workspace is token-driven, embedded, keyboard accessible, and has no fake actions', () => {
  const source = readFileSync(resolve(ROOT, 'src/renderer/src/views3/DiffViewer.vue'), 'utf8')
  const diffPane = readFileSync(
    resolve(ROOT, 'src/renderer/src/components/CodeReview/CrDiffPane.vue'),
    'utf8'
  )
  assert.match(source, /<Teleport to="body" :disabled="embedded">/)
  assert.match(source, /@keydown="trapFocus"/)
  assert.match(source, /prefers-reduced-motion/)
  assert.match(source, /var\(--gh-bg-0\)/)
  assert.match(diffPane, /\['ArrowLeft', 'ArrowRight', 'Home', 'End'\]/)
  assert.match(diffPane, /pages\.diffViewer\.addedLine/)
  assert.match(diffPane, /pages\.diffViewer\.deletedLine/)
  assert.doesNotMatch(source, /生成 AI 评价|Generate AI review|👍/)
  assert.doesNotMatch(source, /<v-dialog/)
})

test('orphan code-review routes return to the canonical commit history', () => {
  const source = readFileSync(resolve(ROOT, 'src/renderer/src/router/index.js'), 'utf8')
  const routeBlock = source.slice(
    source.indexOf("path: '/diff/viewer'"),
    source.indexOf("path: '/sender'")
  )
  assert.equal((routeBlock.match(/redirect: \{ name: 'commitsHistory' \}/g) || []).length, 2)
  assert.match(routeBlock, /import\.meta\.env\.DEV/)
  assert.doesNotMatch(routeBlock, /views3\/DiffViewer/)
})
