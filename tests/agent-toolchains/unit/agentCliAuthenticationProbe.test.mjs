import assert from 'node:assert/strict'
import test from 'node:test'

import { createAgentCliAuthenticationProbe } from '../../../src/main/agentToolchains/AgentCliAuthenticationProbe.js'

function fixture(outputs) {
  const calls = []
  const probe = createAgentCliAuthenticationProbe({
    environment: { HOME: '/Users/fixture' },
    execFileImpl(executablePath, argv, options, callback) {
      calls.push({ executablePath, argv, options })
      const record = outputs[argv.join(' ')]
      if (record?.error) callback(record.error, record.stdout ?? '', record.stderr ?? '')
      else callback(null, record?.stdout ?? '', record?.stderr ?? '')
    }
  })
  return { calls, probe }
}

test('recognizes only closed local authentication status outputs without returning raw text', async () => {
  const { calls, probe } = fixture({
    'login status': { stderr: 'Logged in using ChatGPT\n' },
    'auth status': { stdout: '{"loggedIn":true,"authMethod":"oauth_token"}\n' },
    'auth list': { stdout: '3 credentials\n' }
  })
  for (const [toolId, executablePath] of [
    ['codex', '/private/codex'],
    ['claude', '/private/claude'],
    ['opencode', '/private/opencode']
  ]) {
    const result = await probe.inspect({ toolId, executablePath })
    assert.equal(result.status, 'authenticated')
    assert.match(result.evidenceDigest, /^[a-f0-9]{64}$/u)
    assert.deepEqual(Object.keys(result).sort(), ['evidenceDigest', 'reason', 'status'])
  }
  assert.equal(calls.length, 3)
  for (const call of calls) {
    assert.equal(call.options.shell, false)
    assert.equal(call.options.env.HOME, '/Users/fixture')
    assert.equal(call.options.env.PATH, '/usr/bin:/bin')
    assert.doesNotMatch(JSON.stringify(call), /api[_-]?key|secret|bearer/iu)
  }
})

test('uses a bounded private-compatible Windows environment without inheriting PATH', async () => {
  const calls = []
  const probe = createAgentCliAuthenticationProbe({
    environment: {
      USERPROFILE: 'C:\\Users\\fixture',
      SystemRoot: 'C:\\Windows',
      PATH: 'C:\\untrusted'
    },
    platform: 'win32',
    execFileImpl(executablePath, argv, options, callback) {
      calls.push({ executablePath, argv, options })
      callback(null, 'Logged in', '')
    }
  })

  const result = await probe.inspect({ toolId: 'codex', executablePath: 'C:\\tools\\codex.exe' })

  assert.equal(result.status, 'authenticated')
  assert.equal(calls[0].options.env.USERPROFILE, 'C:\\Users\\fixture')
  assert.equal(calls[0].options.env.HOME, 'C:\\Users\\fixture')
  assert.equal(calls[0].options.env.PATH, 'C:\\Windows\\System32')
  assert.equal(calls[0].options.env.APPDATA, 'C:\\Users\\fixture\\AppData\\Roaming')
  assert.equal(Object.hasOwn(calls[0].options.env, 'XDG_CONFIG_HOME'), false)
})

test('fails closed for missing, malformed, failed and provider-specific authentication', async () => {
  const failure = Object.assign(new Error('not logged in'), { code: 1 })
  const { probe } = fixture({
    'login status': { error: failure, stderr: 'Not logged in\n' },
    'auth status': { stdout: '{"loggedIn":false}\n' },
    'auth list': { stdout: '0 credentials\n' }
  })
  for (const toolId of ['codex', 'claude', 'opencode', 'pi', 'hermes']) {
    const result = await probe.inspect({ toolId, executablePath: `/private/${toolId}` })
    assert.equal(result.status, 'required')
    assert.equal(result.evidenceDigest, null)
  }
})

test('rejects renderer-shaped command or environment injection', async () => {
  const { probe } = fixture({})
  await assert.rejects(
    probe.inspect({ toolId: 'codex', executablePath: '/private/codex', argv: ['exec'] }),
    (error) => error?.code === 'AGENT_AUTH_PROBE_INVALID'
  )
})
