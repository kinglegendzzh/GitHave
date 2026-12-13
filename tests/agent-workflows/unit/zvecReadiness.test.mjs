import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createAgentWorkflowService } from '../../../src/main/agentWorkflows/AgentWorkflowService.js'
import {
  inspectRepositoryIndex,
  inspectRepositoryIndexDetails
} from '../../../src/main/agentWorkflows/RepositoryIndexInspector.js'
import { reviewAgentPlan } from '../../../src/renderer/src/utils/agentPlanReview.js'

function fixture(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-zvec-'))
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }))
  const root = path.join(repo, '.gitgo')
  const functions = path.join(root, 'zvec_collections', 'functions')
  const row = path.join(functions, '0', 'scalar.0.ipc')
  const dense = path.join(functions, '0', 'dense_embedding.index.5.proxima')
  const manifest = path.join(functions, 'manifest.3')
  const db = path.join(root, 'code_index.db')
  const marker = path.join(root, 'full_index.temp')
  fs.mkdirSync(path.dirname(row), { recursive: true })
  for (const file of [db, manifest, row, dense]) fs.writeFileSync(file, 'fixture')
  for (const file of [marker, path.join(functions, 'LOCK')]) fs.writeFileSync(file, '')
  const read = () => inspectRepositoryIndexDetails(repo)
  return { repo, root, functions, row, dense, manifest, db, marker, read }
}

test('a persisted Zvec segment does not need an FAISS file or a second set of vectors', (t) => {
  const { repo, read, marker } = fixture(t)
  const expected = {
    status: 'ready',
    hasDatabase: true,
    hasVectors: true,
    indexing: false,
    moduleAnalyzing: false
  }
  assert.deepEqual(inspectRepositoryIndex(repo), expected)
  assert.deepEqual(read(), { ...expected, hasFullIndex: true })
  assert.ok(Object.isFrozen(read()))
  fs.unlinkSync(marker)
  assert.deepEqual(read(), { ...expected, hasFullIndex: false })
})

test('the completion marker never overrides active work or a missing database', (t) => {
  const { root, db, read } = fixture(t)
  for (const [name, flag] of [
    ['indexing.temp', 'indexing'],
    ['module_analyzer.temp', 'moduleAnalyzing']
  ]) {
    const file = path.join(root, name)
    fs.writeFileSync(file, '')
    assert.equal(read()[flag], true)
    assert.equal(read().status, 'indexing')
    assert.equal(read().hasFullIndex, false)
    fs.unlinkSync(file)
  }
  fs.unlinkSync(db)
  assert.equal(read().status, 'partial')
  assert.equal(read().hasFullIndex, false)
})

test('an empty collection with LOCK and manifest or just module vectors stays incomplete', (t) => {
  const { root, functions, read } = fixture(t)
  const modules = path.join(root, 'zvec_collections', 'modules')
  fs.renameSync(functions, modules)
  fs.mkdirSync(path.join(functions, '0'), { recursive: true })
  fs.writeFileSync(path.join(functions, 'LOCK'), '')
  fs.writeFileSync(path.join(functions, 'manifest.0'), 'empty')
  assert.equal(read().status, 'partial')
  assert.equal(read().hasVectors, false)
  assert.equal(read().hasFullIndex, false)
})

test('rejects truncated files, unrelated vector files and rows in a different segment', (t) => {
  const { functions, row, dense, manifest, db, read } = fixture(t)
  for (const file of [row, dense, manifest, db]) {
    fs.truncateSync(file)
    assert.equal(read().status, 'partial')
    fs.writeFileSync(file, 'restored')
  }
  fs.mkdirSync(path.join(functions, '1'))
  fs.renameSync(dense, path.join(functions, '1', path.basename(dense)))
  fs.writeFileSync(path.join(functions, '0', 'sparse_embedding.index.3.proxima'), 'sparse')
  assert.equal(read().status, 'partial')
})

test('directory links cannot stand in for the index root, collection or segment', (t) => {
  const { repo, root, functions, row, read } = fixture(t)
  for (const entry of [root, path.dirname(functions), functions, path.dirname(row)]) {
    const moved = path.join(repo, 'moved')
    fs.renameSync(entry, moved)
    fs.symlinkSync(moved, entry, 'junction')
    assert.notEqual(read().status, 'ready')
    fs.unlinkSync(entry)
    fs.renameSync(moved, entry)
    assert.equal(read().status, 'ready')
  }
})

test('legacy FAISS indexes remain usable after successful full builds', (t) => {
  const { root, dense, read } = fixture(t)
  fs.unlinkSync(dense)
  const faiss = path.join(root, 'code_index.faiss')
  fs.writeFileSync(faiss, '')
  assert.equal(read().status, 'partial')
  fs.writeFileSync(faiss, 'vectors')
  assert.equal(read().status, 'ready')
  assert.equal(read().hasFullIndex, true)
})

test('the repository snapshot unlocks indexed review without granting runtime readiness', async (t) => {
  const { repo, dense } = fixture(t)
  const workflow = createAgentWorkflowService({
    repositoryLookup: {
      listAvailableRepoIds: async () => ['1'],
      getById: async (repoId) => ({ repoId, displayName: 'Project', root: repo })
    },
    indexInspector: inspectRepositoryIndex,
    toolchainController: { list: async () => ({ tools: [] }) },
    paperclipGateway: { createAndRun: assert.fail }
  })
  async function blocker(executionMode) {
    const snapshot = await workflow.snapshot()
    assert.equal(snapshot.nextAction, 'prepare_runtime')
    assert.equal(JSON.stringify(snapshot).includes(repo), false)
    return reviewAgentPlan({
      nodes: [{ id: 'review', data: { contextMode: 'indexed', toolId: 'codex' } }],
      edges: [],
      executionMode,
      runtimes: snapshot.runtimes,
      indexStatus: snapshot.repositories[0].index.status
    }).blocker
  }
  assert.equal(await blocker('manual'), '')
  assert.equal(await blocker('coordinator'), 'runtime')
  fs.unlinkSync(dense)
  assert.equal(await blocker('manual'), 'index')
})
