import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, writeFile, rm, link, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { registerProjectMemoryIpc } from '../../../src/main/agentWorkflows/ProjectMemory.js'

const { createProjectMemoryApi } = createRequire(import.meta.url)(
  '../../../src/preload/projectMemory.js'
)
const target = { repoId: 'demo' }
const objectId = 'githave:repo:demo'

function record(id, claim, score = 0.75) {
  return {
    memory_id: id,
    schema_version: 'dm.core.memory-unit.v0.2',
    object_ref: { object_id: objectId, anchor_locator: 'private-anchor' },
    interpretant: { confidence: score, operational_claim: claim },
    social_status: 'local_hypothesis',
    context: { internal: 'never-project-context' },
    provenance: { source_ref: 'internal-source' }
  }
}

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'githave-memory-'))
  const channels = new Map()
  const sender = {}
  const f = {
    root,
    sender,
    file: path.join(root, 'items.jsonl'),
    opens: 0,
    identity: { ...target, root, remoteFingerprint: 'demo-id' },
    choose: async () => f.file,
    write: async (value) => writeFile(f.file, value),
    call: (event, ...args) => channels.get('githave-project-memory:preview')(event, ...args)
  }
  f.dispose = registerProjectMemoryIpc({
    ipcMain: {
      handle: (key, handler) => channels.set(key, handler),
      removeHandler: (key) => channels.delete(key)
    },
    authorizeSender: (event) => event === f.sender,
    lookup: async () => ({ ...f.identity }),
    chooseFile: () => {
      f.opens++
      return f.choose()
    }
  })
  f.api = createProjectMemoryApi({ invoke: (key, input) => channels.get(key)(sender, input) })
  f.preview = () => f.api.preview(target)
  t.after(async () => {
    f.dispose()
    await rm(root, { recursive: true, force: true })
    assert.equal(channels.size, 0)
  })
  return f
}

test('project preview only accepts a bounded repository ID from the active sender', async (t) => {
  const f = await fixture(t)
  assert.deepEqual(Object.keys(f.api), ['preview'])
  assert(Object.isFrozen(f.api))
  assert.equal((await f.call({}, target)).status, 'unavailable')
  for (const input of [
    null,
    1,
    [target],
    { repoId: '../repo' },
    { repoId: 'x'.repeat(129) },
    { ...target, path: 'x.json' },
    { ...target, command: 'invalid' },
    { ...target, objectId }
  ]) {
    assert.equal((await f.api.preview(input)).status, 'invalid')
    assert.equal((await f.call(f.sender, input)).status, 'invalid')
  }
  assert.equal((await f.call(f.sender, target, {})).status, 'invalid')
  f.identity.repoId = 'other'
  assert.equal((await f.preview()).status, 'unavailable')
  assert.equal(f.opens, 0)
})

test('folds moves, deletes and updates before exact object filtering, with no write or provenance leak', async (t) => {
  const f = await fixture(t)
  const latest = record('mu_1', 'Current\n decision')
  const rows = [
    record('mu_1', 'old'),
    record('mu_2', 'removed'),
    record('mu_3', 'moved'),
    { ...latest, _op: 'upsert' },
    { memory_id: 'mu_2', _op: 'delete' },
    { ...record('mu_3', 'moved elsewhere'), object_ref: { object_id: objectId + '1' } }
  ]
  const source = rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
  await f.write(source)
  const result = await f.preview()
  assert.deepEqual(result, {
    status: 'ok',
    objectId,
    records: [
      {
        id: 'mu_1',
        claim: 'Current decision',
        confidence: 0.75,
        state: 'local_hypothesis'
      }
    ]
  })
  assert.equal(await readFile(f.file, 'utf8'), source)
  f.file = path.join(f.root, 'recall.json')
  await f.write(JSON.stringify([latest]))
  assert.deepEqual(await f.preview(), result)
  await f.write('[]')
  assert.deepEqual(await f.preview(), { status: 'empty', objectId })
})

test('bounds results by confidence, projects legacy scores and preserves governance status', async (t) => {
  const f = await fixture(t)
  const records = Array.from({ length: 32 }, (_, i) => record('mu_' + i, 'check ' + i, i / 100))
  records.push({
    ...record('legacy', 'old'),
    schema_version: 'dm.core.memory-unit.v0.1',
    confidence: 0.82,
    interpretant: { operational_claim: 'prior' },
    social_status: 'private_hint'
  })
  records.push({ ...record('review', 'verify', 0.76), social_status: 'contested' })
  await f.write(JSON.stringify(records))
  const { records: output } = await f.preview()
  assert.equal(output.length, 20)
  assert.deepEqual(
    output.slice(0, 3).map((r) => [r.state, r.confidence]),
    [
      ['private_hint', 0.82],
      ['contested', 0.76],
      ['local_hypothesis', 0.31]
    ]
  )
})

test('excludes sensitive or oversized claims and rejects malformed, oversized or linked files', async (t) => {
  const f = await fixture(t)
  await f.write(
    JSON.stringify(
      ['password=example', '/Users/demo/test', 'a\u202eb', 'x'.repeat(1201)].map((claim, i) =>
        record('mu_' + i, claim)
      )
    )
  )
  assert.equal((await f.preview()).status, 'empty')
  for (const raw of [
    '{',
    '[null]',
    Buffer.from([255, 254]),
    Buffer.alloc(4 * 1024 * 1024 + 1),
    JSON.stringify(record('a', 'bad', 1.01)),
    JSON.stringify({ ...record('a', 'bad'), _op: 'unknown' }),
    JSON.stringify({ ...record('a', 'bad'), schema_version: 'unsupported' }),
    JSON.stringify({ ...record('a', 'bad'), social_status: 'unsupported' }),
    JSON.stringify(Array.from({ length: 4097 }, () => record('a', 'x')))
  ]) {
    await f.write(raw)
    assert.deepEqual(await f.preview(), { status: 'invalid' })
  }
  await f.write('[]')
  await link(f.file, path.join(f.root, 'copy.jsonl'))
  assert.equal((await f.preview()).status, 'invalid')
  f.file = path.join(f.root, 'incorrect.txt')
  await f.write('[]')
  assert.equal((await f.preview()).status, 'invalid')
})

test('cancellation, concurrent dialogs, repository drift and destroyed windows never yield stale records', async (t) => {
  const f = await fixture(t)
  await f.write(JSON.stringify([record('mu_1', 'review')]))
  f.choose = async () => null
  assert.deepEqual(await f.preview(), { status: 'cancelled' })
  f.choose = async () => {
    throw new Error(f.root)
  }
  assert.deepEqual(await f.preview(), { status: 'unavailable' })
  let finish
  f.choose = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  const request = f.preview()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal((await f.preview()).status, 'unavailable')
  assert.equal(f.opens, 3)
  f.identity.remoteFingerprint = 'changed'
  finish(f.file)
  assert.deepEqual(await request, { status: 'unavailable' })
  f.choose = async () => {
    f.sender = null
    return f.file
  }
  assert.deepEqual(await f.preview(), { status: 'unavailable' })
  f.dispose()
  f.dispose()
})
