import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_GRAPH_IPC_CHANNELS,
  registerAgentGraphIpc
} from '../../../src/main/agentGraphs/AgentGraphIpc.js'
import { createAgentGraphService } from '../../../src/main/agentGraphs/AgentGraphService.js'
import { createPaperclipGraphGateway } from '../../../src/main/agentGraphs/PaperclipGraphGateway.js'

const plan = {
  schemaVersion: 2,
  graphId: 'atlas',
  repoId: 'repository',
  revision: 4,
  executionMode: 'coordinator',
  nodes: ['check', 'implement'].map((nodeId, x) => ({
    nodeId,
    kind: 'session',
    toolId: 'codex',
    title: nodeId,
    instruction: 'Check search inputs',
    contextMode: 'repository',
    nodeType: 'implementation',
    stage: 'build',
    skillRefs: [],
    position: { x, y: 0 }
  })),
  edges: [{ edgeId: 'input', sourceNodeId: 'check', targetNodeId: 'implement', type: 'evidence' }],
  viewport: { x: 0, y: 0, zoom: 1 }
}
const input = { graphId: plan.graphId, revision: plan.revision }
const ready = { tools: [{ toolId: 'codex', ready: true, governedAdapter: true }] }
const unexpected = () => assert.fail('Unexpected service call')
function service({
  doc = plan,
  lookup = async (repoId) => ({ repoId, root: '/test' }),
  list = async () => ready,
  index = unexpected,
  send = unexpected
} = {}) {
  let current = doc
  return createAgentGraphService({
    repositoryLookup: { getById: lookup },
    toolchainController: { list },
    indexInspector: index,
    graphStore: {
      getOrCreate: unexpected,
      read: async () => structuredClone(current),
      write: async (graph) => {
        const next = { ...graph, revision: graph.revision + 1 }
        if (graph.graphId === current.graphId) current = next
        return next
      }
    },
    paperclipGateway: { runGraph: send },
    planPackageAdapter: {
      importPlanPackage: unexpected,
      importWayfinderTickets: unexpected,
      exportPlanPackage: unexpected
    }
  })
}

test('a newer save during tool checks cancels both requests for the older plan', async () => {
  const started = Promise.withResolvers(),
    gate = Promise.withResolvers()
  let checks = 0
  const api = service({
    list: async () => {
      checks++
      started.resolve()
      await gate.promise
      return ready
    }
  })
  const runs = [api.run(input), api.run(input)]
  await started.promise
  const newer = await api.save({ ...plan, nodes: [plan.nodes[0]], edges: [] })
  assert.equal(newer.revision, 5)
  gate.resolve()
  for (const outcome of await Promise.allSettled(runs)) {
    assert.equal(outcome.status, 'rejected')
    assert.equal(outcome.reason.code, 'AGENT_GRAPH_REVISION_CONFLICT')
  }
  assert.equal(checks, 1)
})

test('one submission per in-flight revision, no competing replacement and no implicit retry', async () => {
  const started = Promise.withResolvers(),
    gate = Promise.withResolvers()
  let posts = 0
  const api = service({
    send: async (graph) => {
      posts++
      if (posts === 1) {
        started.resolve()
        await gate.promise
        throw new Error('reply lost')
      }
      return { revision: graph.revision }
    }
  })
  const run = api.run(input)
  await started.promise
  const duplicate = api.run({ ...input })
  const busy = { code: 'AGENT_GRAPH_DISPATCH_BUSY' }
  await assert.rejects(api.run({ ...input, revision: 5 }), busy)
  await assert.rejects(api.save(plan), busy)
  assert.equal((await api.save({ ...plan, graphId: 'different', repoId: 'other' })).revision, 5)
  assert.equal(posts, 1)
  gate.resolve()
  await Promise.all([run, duplicate].map((pending) => assert.rejects(pending, /reply lost/)))
  assert.equal(posts, 1)
  assert.deepEqual(await api.run(input), { revision: 4 })
  assert.equal(posts, 2)
  assert.equal((await api.save(plan)).revision, 5)
})

test('manual work needs no CLI and the final repository, index and adapter checks fail closed', async () => {
  const manual = { ...plan, executionMode: 'manual' }
  const api = service({ doc: manual, list: unexpected, send: async (graph) => graph.nodes.length })
  assert.equal(await api.run(input), 2)
  await assert.rejects(api.run({ ...input, command: 'unused' }), {
    code: 'AGENT_GRAPH_INPUT_INVALID'
  })
  await assert.rejects(service({ lookup: async () => ({ repoId: 'different' }) }).run(input), {
    code: 'AGENT_GRAPH_REPOSITORY_MISMATCH'
  })
  await assert.rejects(
    service({
      list: async () => ({ tools: [{ toolId: 'codex', ready: true, governedAdapter: false }] })
    }).run(input),
    { code: 'AGENT_GRAPH_RUNTIME_NOT_READY' }
  )
  const indexed = {
    ...manual,
    nodes: manual.nodes.map((node) => ({ ...node, contextMode: 'indexed' }))
  }
  await assert.rejects(
    service({ doc: indexed, list: unexpected, index: () => ({ status: 'missing' }) }).run(input),
    { code: 'AGENT_GRAPH_INDEX_NOT_READY' }
  )
})

test('a different repository returned by lookup or bootstrap cannot receive the plan', async () => {
  const api = service({ lookup: async () => ({ repoId: 'other' }) })
  const mismatch = { code: 'AGENT_GRAPH_REPOSITORY_MISMATCH' }
  await assert.rejects(api.getForRepository({ repoId: plan.repoId }), mismatch)
  await assert.rejects(api.save(plan), mismatch)
  await assert.rejects(api.exportPlanPackage(plan), mismatch)
  const wrongProject = createPaperclipGraphGateway({
    bootstrapManager: {
      ensureRepository: async () => ({
        status: 'ready',
        repoId: 'other',
        companyId: 'team',
        projectId: 'other'
      })
    },
    managerDriver: { requestSidecar: unexpected }
  })
  await assert.rejects(wrongProject.runGraph(plan), mismatch)
})

function gateway(change) {
  let number = 0
  return createPaperclipGraphGateway({
    bootstrapManager: {
      ensureRepository: async () => ({ status: 'ready', companyId: 'team', projectId: 'search' })
    },
    managerDriver: {
      requestSidecar({ method, path, body, signal }) {
        assert.ok(signal instanceof AbortSignal)
        assert.equal(signal.aborted, false)
        let answer
        if (method === 'GET') {
          assert.equal(path, '/companies/team/agents')
          answer = [{ id: 'dev', companyId: 'team', adapterType: 'codex_local', status: 'idle' }]
        } else {
          assert.equal(method, 'POST')
          assert.equal(path, '/companies/team/issues')
          number++
          assert.deepEqual(body.blockedByIssueIds, number === 1 ? [] : ['issue1'])
          const row = {
            id: 'issue' + number,
            companyId: 'team',
            projectId: 'search',
            assigneeAgentId: body.assigneeAgentId ?? null,
            status: body.status
          }
          answer = number === 2 ? change(row) : row
        }
        return { cancel() {}, response: Promise.resolve(answer) }
      }
    }
  })
}

test('manual and coordinated receipts reject duplicate, missing or misdirected task responses', async () => {
  for (const executionMode of ['manual', 'coordinator']) {
    const doc = { ...plan, executionMode }
    const ok = await gateway((x) => x).runGraph(doc)
    assert.deepEqual(
      ok.nodes.map((node) => node.issueId),
      ['issue1', 'issue2']
    )
    for (const corrupt of [
      () => undefined,
      () => null,
      () => ({}),
      (row) => ({ ...row, id: 'issue1' }),
      (row) => ({ ...row, id: 'not an id' }),
      (row) => ({ ...row, status: 'done' }),
      (row) => ({ ...row, companyId: 'other' }),
      (row) => ({ ...row, projectId: 'other' }),
      (row) => ({ ...row, assigneeAgentId: 'other' }),
      (row) => ({ ...row, assigneeUserId: 'other' })
    ]) {
      await assert.rejects(gateway(corrupt).runGraph(doc), { code: 'AGENT_GRAPH_RESPONSE_INVALID' })
    }
  }
})

test('IPC rejects other senders and only passes known conflict or safe failure codes', async () => {
  const handlers = new Map()
  const allowed = {}
  const fail = (code) => async () => {
    throw Object.assign(new Error('internal detail'), { code })
  }
  const dispose = registerAgentGraphIpc({
    ipcMain: {
      handle: (key, fn) => handlers.set(key, fn),
      removeHandler: (key) => handlers.delete(key)
    },
    service: {
      ...service(),
      save: fail('AGENT_GRAPH_REVISION_CONFLICT'),
      run: fail('PRIVATE_ERROR')
    },
    authorizeSender: (sender) => sender === allowed
  })
  const save = handlers.get(AGENT_GRAPH_IPC_CHANNELS.save)
  await assert.rejects(save({}, plan), { code: 'AGENT_GRAPH_SENDER_INVALID' })
  assert.deepEqual(await save(allowed, plan), { graphError: 'AGENT_GRAPH_REVISION_CONFLICT' })
  assert.deepEqual(await handlers.get(AGENT_GRAPH_IPC_CHANNELS.run)(allowed, input), {
    graphError: 'AGENT_GRAPH_RUN_FAILED'
  })
  dispose()
  assert.equal(handlers.size, 0)
})
