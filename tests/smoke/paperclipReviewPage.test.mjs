import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const componentPath = path.join(repositoryRoot, 'src/renderer/src/views3/PaperclipReview.vue')

assert.equal(
  fs.existsSync(componentPath),
  true,
  'P6-13 RED: PaperclipReview.vue must implement the adjacent GREEN'
)

const source = fs.readFileSync(componentPath, 'utf8')

test('loads and closes one opaque review resource session', () => {
  assert.match(source, /resourceSessionId\s*:\s*\{[\s\S]*?type\s*:\s*String[\s\S]*?required\s*:\s*true/)
  assert.match(source, /githavePaperclipResources\.getReviewDocument\s*\(\s*\{\s*resourceSessionId\s*:\s*props\.resourceSessionId/)
  assert.match(source, /githavePaperclipResources\.closeSession\s*\(\s*\{\s*resourceSessionId\s*:\s*props\.resourceSessionId/)
  const resourceMethods = [...source.matchAll(/githavePaperclipResources\.([A-Za-z]+)/g)]
    .map((match) => match[1])
  assert.deepEqual([...new Set(resourceMethods)].sort(), ['closeSession', 'getReviewDocument'])
  assert.doesNotMatch(source, /\bpath\b|\bcwd\b|\bshell\b|\bcommand\b|\btoken\b|window\.electron/i)
})

test('passes sanitized diffDocument directly to the real DiffViewer', () => {
  assert.match(source, /import\s+DiffViewer\s+from\s+['"]\.\/DiffViewer\.vue['"]/)
  assert.match(source, /<DiffViewer[\s\S]*?:diff-document=['"]reviewDocument\.diffDocument['"][\s\S]*?embedded/)
  assert.doesNotMatch(source, /commitRecord|CommitRecord|AuthorName|AuthorEmail|Hash\s*:/)
})

test('shows verified only for the closed Main result and exact trusted evidence invariant', () => {
  assert.match(source, /reviewDocument\.value\.verificationStatus\s*!==\s*['"]verified_snapshot['"]/)
  assert.match(source, /reviewDocument\.value\.consistency\s*!==\s*['"]managed_snapshot['"]/)
  assert.match(source, /snapshot\?\.verificationResult\s*!==\s*['"]verified_atomic['"]/)
  assert.match(source, /requirements\.length\s*===\s*0/)
  assert.match(source, /matches\.length\s*!==\s*1/)
  assert.match(source, /evidence\.binding\s*===\s*['"]bound['"]/)
  assert.match(source, /evidence\.result\s*===\s*['"]passed['"]/)
  assert.match(source, /data-review-status=['"]verified_snapshot['"]/)
})

test('renders deterministic live, stale, unbound, failed, missing, duplicate, and conflict states', () => {
  for (const marker of [
    'live_unstable',
    'unverified',
    'bound',
    'stale',
    'unbound',
    'failed',
    'unknown',
    'missing',
    'duplicate',
    'conflict'
  ]) {
    assert.equal(source.includes(marker), true, `missing ${marker} review state`)
  }
  assert.match(source, /retryReview\s*\(/)
  assert.doesNotMatch(source, /approve|approval|commit\s*\(|merge\s*\(|push\s*\(|writeFile|saveDocument/i)
})
