import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createAgentGraphStore } from '../../../src/main/agentGraphs/AgentGraphStore.js'

test('stores graphs with optimistic revisions and rejects symlink graph files', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'githave-agent-graphs-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = createAgentGraphStore({ rootDirectory: root })
  const empty = await store.getOrCreate('repo-1')
  assert.equal(empty.revision, 0)
  const saved = await store.write(
    {
      ...empty,
      nodes: [
        {
          nodeId: 'node-1',
          kind: 'session',
          toolId: 'codex',
          title: 'First session',
          instruction: 'Do the work.',
          contextMode: 'repository',
          nodeType: 'implementation',
          stage: 'delivery',
          skillRefs: [],
          position: { x: 0, y: 0 }
        }
      ]
    },
    0
  )
  assert.equal(saved.revision, 1)
  await assert.rejects(() => store.write(saved, 0), { code: 'AGENT_GRAPH_REVISION_CONFLICT' })

  const unsafeId = 'unsafe'
  await fs.symlink(path.join(root, `${saved.graphId}.json`), path.join(root, `${unsafeId}.json`))
  await assert.rejects(() => store.read(unsafeId), { code: 'AGENT_GRAPH_STORE_UNSAFE' })
})
