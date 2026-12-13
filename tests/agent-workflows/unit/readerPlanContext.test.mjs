import assert from 'node:assert/strict'
import test from 'node:test'
import {
  openWithReaderContext,
  readerPlanContext,
  takeReaderContext
} from '../../../src/renderer/src/utils/readerPlanContext.js'

const selection = { startLineNumber: 11, endLineNumber: 17, endColumn: 1 }
const source = {
  repoId: '31',
  root: '/projects/atlas/',
  file: '/projects/atlas/src/排序.ts',
  lineCount: 20,
  selection
}
const makeWorkspace = () => ({ status: 'ready', repos: [{ id: '31' }, { id: '32' }] })

test('projects only the file display name and occupied lines, never code or directory', () => {
  const reading = readerPlanContext({ ...source, code: 'not in the reference' })
  assert.deepEqual(reading, { repoId: '31', name: '排序.ts', start: 11, last: 16 })
  assert.ok(Object.isFrozen(reading))
  assert.equal(readerPlanContext({ ...source, selection: { ...selection, endColumn: 2 } }).last, 17)
  assert.equal(
    readerPlanContext({ ...source, selection: { ...selection, endLineNumber: 11 } }).last,
    11
  )
})

test('allows a Windows path under its own repository, rejecting lookalike roots', () => {
  const valid = { ...source, root: 'D:\\project', file: 'D:\\project\\src\\rank.test.ts' }
  assert.equal(readerPlanContext(valid).name, 'rank.test.ts')
  assert.equal(readerPlanContext({ ...valid, root: 'D:\\pro' }), null)
})

test('rejects managed or ambiguous locations, unsafe names and out-of-range selections', () => {
  const invalid = [
    { managed: 'controlled' },
    { root: '' },
    { repoId: '' },
    { root: '/projects/at' },
    { file: '/projects/atlas-copy/rank.ts' },
    { selection: null },
    { lineCount: 16 },
    ...[
      '../next.ts',
      'bad/../index.js',
      '.env',
      'secrets/notes.ts',
      'secret.pem',
      'data.sqlite',
      'x\nGoal.ts',
      'bad\u202etxt.ts',
      'a|b.ts',
      'x'.repeat(161)
    ].map((name) => ({ file: source.root + name })),
    ...[
      { startLineNumber: 0 },
      { startLineNumber: 1.2 },
      { endLineNumber: 10 },
      { endColumn: 0 },
      { endLineNumber: Infinity }
    ].map((fields) => ({ selection: { ...selection, ...fields } }))
  ]
  for (const fields of invalid) assert.equal(readerPlanContext({ ...source, ...fields }), null)
})

test('only the selected live repository may consume a reference, exactly once', async () => {
  const reading = readerPlanContext(source)
  const workspace = makeWorkspace()
  assert.equal(await openWithReaderContext(workspace, reading, async () => true), true)
  assert.equal(takeReaderContext(workspace, '31'), reading)
  assert.equal(takeReaderContext(workspace, '31'), null)
  await openWithReaderContext(workspace, reading, () => true)
  assert.equal(takeReaderContext(workspace, '32'), null)
  assert.equal(takeReaderContext(workspace, '31'), null)
  for (const invalid of [{ status: 'waiting' }, { repos: [] }]) {
    assert.equal(
      takeReaderContext({ ...makeWorkspace(), readingReference: reading, ...invalid }, '31'),
      null
    )
  }
})

test('cancelled and rejected route changes discard their own pending reference only', async () => {
  const workspace = makeWorkspace()
  const reading = readerPlanContext(source)
  await openWithReaderContext(workspace, reading, () => false)
  assert.equal(workspace.readingReference, null)
  await assert.rejects(
    openWithReaderContext(workspace, reading, () => Promise.reject(new Error('cancelled'))),
    /cancelled/u
  )
  assert.equal(workspace.readingReference, null)
  let finish
  const older = openWithReaderContext(
    workspace,
    reading,
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const newer = readerPlanContext({ ...source, repoId: '32' })
  await openWithReaderContext(workspace, newer, () => true)
  finish(false)
  await older
  assert.equal(takeReaderContext(workspace, '32'), newer)
})
