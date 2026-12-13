import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createAgentGraphStore } from '../../../src/main/agentGraphs/AgentGraphStore.js'

async function openStores(t) {
  const rootDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'githave-plans-'))
  t.after(() => fs.rm(rootDirectory, { recursive: true, force: true }))
  const stores = Array.from({ length: 2 }, () => createAgentGraphStore({ rootDirectory }))
  const initial = await stores[0].getOrCreate('atlas')
  const file = path.join(rootDirectory, initial.graphId + '.json')
  return { stores, initial, rootDirectory, file }
}

test('two windows have a single winner per revision and a queued read sees that winner', async (t) => {
  const { stores, initial } = await openStores(t)
  let base = initial
  for (const revision of [0, 1]) {
    const writes = Array.from({ length: 8 }, (_, index) =>
      stores[index % 2].write({ ...base, viewport: { ...base.viewport, x: index } }, revision)
    )
    const read = stores[1].read(initial.graphId)
    const results = await Promise.allSettled(writes)
    const winners = results.filter((item) => item.status === 'fulfilled')
    assert.equal(winners.length, 1)
    for (const item of results.filter((entry) => entry.status === 'rejected')) {
      assert.equal(item.reason.code, 'AGENT_GRAPH_REVISION_CONFLICT')
    }
    base = await read
    assert.equal(base.revision, revision + 1)
    assert.deepEqual(base, winners[0].value)
  }
  await assert.rejects(stores[0].write(initial, base.revision), {
    code: 'AGENT_GRAPH_REVISION_CONFLICT'
  })
  assert.deepEqual(await stores[0].getOrCreate('atlas'), base)
})

test('failed atomic replacement leaves the old revision readable and releases other writers', async (t) => {
  const {
    stores: [a, b],
    initial,
    rootDirectory,
    file
  } = await openStores(t)
  const first = await a.write(initial, 0)
  const other = await b.getOrCreate('other')
  const blocked = Promise.withResolvers()
  const release = Promise.withResolvers()
  const rename = fs.rename
  let once = true
  t.mock.method(fs, 'rename', async (from, to) => {
    if (to === file && once) {
      once = false
      blocked.resolve()
      await release.promise
      throw Object.assign(new Error('simulated write error'), { code: 'EIO' })
    }
    return rename(from, to)
  })
  const pending = assert.rejects(a.write(first, 1), { code: 'EIO' })
  await blocked.promise
  try {
    assert.equal((await b.write(other, 0)).revision, 1)
  } finally {
    release.resolve()
  }
  await pending
  assert.deepEqual(await b.getOrCreate('atlas'), first)
  assert.equal((await fs.readdir(rootDirectory)).filter((name) => name.endsWith('.tmp')).length, 0)
  assert.equal((await b.write(first, 1)).revision, 2)
})

test('graph identity is bound to both the repository and the stored filename', async (t) => {
  const {
    stores: [store],
    initial,
    file,
    rootDirectory
  } = await openStores(t)
  const mismatch = { code: 'AGENT_GRAPH_REPOSITORY_MISMATCH' }
  await assert.rejects(store.write({ ...initial, repoId: 'other' }, 0), mismatch)
  const saved = await store.write(initial, 0)
  for (const bad of [
    { ...saved, repoId: 'other' },
    { ...saved, graphId: 'other' }
  ]) {
    await fs.writeFile(file, JSON.stringify(bad))
    await assert.rejects(store.read(initial.graphId), mismatch)
    await assert.rejects(store.write(saved, 1), mismatch)
  }
  await fs.writeFile(file, 'broken')
  await assert.rejects(store.getOrCreate('atlas'), { code: 'AGENT_GRAPH_STORE_CORRUPT' })
  await fs.rename(file, path.join(rootDirectory, 'original'))
  await fs.symlink(path.join(rootDirectory, 'original'), file)
  await assert.rejects(store.write(initial, 0), { code: 'AGENT_GRAPH_STORE_UNSAFE' })
  assert.equal(await fs.readFile(path.join(rootDirectory, 'original'), 'utf8'), 'broken')
})
