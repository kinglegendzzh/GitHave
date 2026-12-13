import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const terminalPath = path.join(repositoryRoot, 'src/renderer/src/utils/terminal.js')
const source = fs.readFileSync(terminalPath, 'utf8')

assert.equal(
  source.includes('resourceSessionId'),
  true,
  'P6-10C RED: terminal.js must implement opaque managed resource-session mode'
)

async function loadTerminal() {
  const encoded = Buffer.from(source).toString('base64')
  return (await import(`data:text/javascript;base64,${encoded}#${crypto.randomUUID()}`)).default
}

function managedHarness() {
  const calls = []
  let listener = null
  let disposeCount = 0
  const resources = {
    onTerminalEvent(input, next) {
      calls.push({ method: 'onTerminalEvent', input })
      listener = next
      return () => {
        disposeCount += 1
        listener = null
      }
    },
    async writeTerminal(input) {
      calls.push({ method: 'writeTerminal', input })
      return { acceptedBytes: Buffer.byteLength(input.data, 'utf8') }
    },
    async resizeTerminal(input) {
      calls.push({ method: 'resizeTerminal', input })
      return { applied: true }
    },
    async closeSession(input) {
      calls.push({ method: 'closeSession', input })
      return { closed: true }
    }
  }
  return {
    calls,
    resources,
    emit(value) {
      assert.ok(listener, 'managed terminal listener is unavailable')
      listener(null, value)
    },
    disposeCount() {
      return disposeCount
    }
  }
}

test('uses only the closed resource API and enforces exact event sequence', async () => {
  const harness = managedHarness()
  const forbidden = new Proxy({}, {
    get(_target, key) {
      throw new Error(`legacy API accessed in managed mode: ${String(key)}`)
    }
  })
  globalThis.window = {
    electron: forbidden,
    githavePaperclipResources: harness.resources
  }
  const FrontendTerminal = await loadTerminal()
  const output = []
  const exits = []
  const terminal = new FrontendTerminal()
  assert.deepEqual(await terminal.init({
    resourceSessionId: 'resource-session-a',
    cols: 90,
    rows: 30,
    onData: (value) => output.push(value),
    onClose: (value) => exits.push(value)
  }), { success: true, managed: true })
  assert.deepEqual(harness.calls, [{
    method: 'onTerminalEvent',
    input: { resourceSessionId: 'resource-session-a' }
  }])

  harness.emit({
    resourceSessionId: 'resource-session-a',
    eventSequence: 1,
    type: 'data',
    data: 'hello'
  })
  assert.deepEqual(output, ['hello'])
  assert.equal(terminal.write('echo safe\r'), true)
  assert.equal(terminal.resize(100, 40), true)
  await Promise.resolve()
  assert.deepEqual(harness.calls.slice(1), [
    {
      method: 'writeTerminal',
      input: { resourceSessionId: 'resource-session-a', data: 'echo safe\r' }
    },
    {
      method: 'resizeTerminal',
      input: { resourceSessionId: 'resource-session-a', cols: 100, rows: 40 }
    }
  ])

  harness.emit({
    resourceSessionId: 'resource-session-a',
    eventSequence: 2,
    type: 'exit',
    exitCode: 0,
    signal: null
  })
  assert.deepEqual(exits, [0])
  terminal.destroy()
  await Promise.resolve()
  assert.equal(harness.disposeCount(), 1)
  assert.deepEqual(harness.calls.at(-1), {
    method: 'closeSession',
    input: { resourceSessionId: 'resource-session-a' }
  })
})

test('fails closed on skipped eventSequence and disposes the exact subscription', async () => {
  const harness = managedHarness()
  globalThis.window = { githavePaperclipResources: harness.resources }
  const FrontendTerminal = await loadTerminal()
  const terminal = new FrontendTerminal()
  await terminal.init({
    resourceSessionId: 'resource-session-b',
    onData() {},
    onClose() {}
  })
  harness.emit({
    resourceSessionId: 'resource-session-b',
    eventSequence: 2,
    type: 'data',
    data: 'forged-gap'
  })
  await Promise.resolve()
  assert.equal(terminal.isAlive(), false)
  assert.equal(harness.disposeCount(), 1)
  assert.deepEqual(harness.calls.at(-1), {
    method: 'closeSession',
    input: { resourceSessionId: 'resource-session-b' }
  })
})

test('keeps the ordinary terminal path on the existing window.electron API', async () => {
  const legacyCalls = []
  globalThis.window = {
    electron: {
      homeDir: '/legacy-home',
      async executeCommand(command) {
        legacyCalls.push({ method: 'executeCommand', command })
        return { success: true, stdout: '/bin/zsh\n' }
      },
      async terminalInit(input) {
        legacyCalls.push({ method: 'terminalInit', input })
        return { success: true, terminalId: 'legacy-terminal-a' }
      },
      onTerminalOutput() {},
      onTerminalExit() {}
    },
    githavePaperclipResources: new Proxy({}, {
      get() {
        throw new Error('managed resource API accessed in ordinary mode')
      }
    })
  }
  const FrontendTerminal = await loadTerminal()
  const terminal = new FrontendTerminal()
  const result = await terminal.init({ cwd: '/legacy-cwd', onData() {}, onClose() {} })
  assert.equal(result.success, true)
  assert.equal(terminal.getCwd(), '/legacy-cwd')
  assert.equal(legacyCalls[0].method, 'executeCommand')
  assert.equal(legacyCalls[1].method, 'terminalInit')
})

test('keeps forbidden authority names outside the managed branch', () => {
  const start = source.indexOf('async initManaged')
  const end = source.indexOf('\n  /**', start)
  assert.ok(start >= 0 && end > start)
  const managedSource = source.slice(start, end)
  assert.doesNotMatch(managedSource, /\bcwd\b|\bshell\b|homeDir|executeCommand|terminalId|window\.electron/)
  for (const method of ['onTerminalEvent', 'writeTerminal', 'resizeTerminal', 'closeSession']) {
    assert.match(source, new RegExp(`githavePaperclipResources\\.${method}`))
  }
})
