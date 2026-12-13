import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createAgentCliLoginHandoff } from '../../../src/main/agentToolchains/AgentCliLoginHandoff.js'

function fixture(t, platform = 'darwin') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-login-handoff-'))
  const executablePath = path.join(root, "agent tool's binary")
  fs.writeFileSync(executablePath, '#!/bin/sh\n', { mode: 0o700 })
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const opened = []
  const handoff = createAgentCliLoginHandoff({
    handoffRoot: path.join(root, 'handoff'),
    platform,
    openPath: async (target) => {
      opened.push(target)
      return ''
    }
  })
  return { handoff, executablePath, opened }
}

test('opens a fixed macOS login command without renderer-supplied argv', async (t) => {
  const { handoff, executablePath, opened } = fixture(t)
  const result = await handoff.launch({ toolId: 'claude', executablePath })
  assert.equal(result.state, 'login_started')
  assert.equal(result.mode, 'fixed_command')
  assert.equal(opened.length, 1)
  const command = fs.readFileSync(opened[0], 'utf8')
  assert.match(command, /^#!\/bin\/zsh\n/u)
  assert.match(command, /'auth' 'login'\n$/u)
  assert.match(command, /agent tool'\\''s binary/u)
  assert.doesNotMatch(command, /curl|npm|brew|latest/iu)
})

test('uses the verified executable itself for the Windows interactive handoff', async (t) => {
  const { handoff, executablePath, opened } = fixture(t, 'win32')
  const result = await handoff.launch({ toolId: 'codex', executablePath })
  assert.equal(result.mode, 'interactive_cli')
  assert.deepEqual(opened, [fs.realpathSync(executablePath)])
})

test('rejects unknown tools, unknown fields and failed system handoff', async (t) => {
  const { handoff, executablePath } = fixture(t)
  await assert.rejects(
    handoff.launch({ toolId: 'hermes', executablePath }),
    (error) => error?.code === 'AGENT_LOGIN_UNSUPPORTED'
  )
  await assert.rejects(
    handoff.launch({ toolId: 'codex', executablePath, argv: ['--with-api-key'] }),
    (error) => error?.code === 'AGENT_LOGIN_HANDOFF_INVALID'
  )
  const failed = createAgentCliLoginHandoff({
    handoffRoot: path.join(path.dirname(executablePath), 'failed'),
    platform: 'darwin',
    openPath: async () => 'no application'
  })
  await assert.rejects(
    failed.launch({ toolId: 'codex', executablePath }),
    (error) => error?.code === 'AGENT_LOGIN_HANDOFF_FAILED'
  )
})
