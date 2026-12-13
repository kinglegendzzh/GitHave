import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  createAgentToolchainMainService,
  createExternalCcSwitchWriterProbe
} from '../../../src/main/agentToolchains/AgentToolchainMainService.js'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const ccSwitchCoreRoot = '/Volumes/Lenovo/tmp/githave/cc-switch/core-output-v5'
const compatibilityLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-agent-cli.lock.json'), 'utf8')
)

function serviceFixture(t, overrides = {}) {
  const userDataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-toolchain-service-'))
  t.after(() => fs.rmSync(userDataRoot, { force: true, recursive: true }))
  let sequence = 0
  return createAgentToolchainMainService({
    repositoryRoot,
    resourceRoot: repositoryRoot,
    userDataRoot,
    ccSwitchCoreRoot: overrides.ccSwitchCoreRoot ?? path.join(userDataRoot, 'missing-core'),
    paperclipProbe: async () => true,
    paperclipMetadata: {
      version: '0.3.1',
      license: 'MIT',
      diskBytes: null,
      lastVerifiedAt: null
    },
    compatibilityLock,
    openPath: async () => '',
    requestIdFactory: () => `service-${++sequence}`,
    externalWriterProbe: async () => ({ status: 'clear', writerId: null })
  })
}

test('projects a missing Core as unavailable without crashing the other seven tool statuses', async (t) => {
  const service = serviceFixture(t)
  const result = await service.controller.list()
  assert.equal(result.tools.length, 8)
  assert.equal(result.tools.find((tool) => tool.toolId === 'paperclip').ready, true)
  const core = result.tools.find((tool) => tool.toolId === 'cc-switch')
  assert.equal(core.ready, false)
  assert.equal(core.dimensions.runtimeStatus, 'absent')
  await service.stop()
})

test(
  'verifies and launches the real fixed Core through the private service boundary',
  { skip: !fs.existsSync(ccSwitchCoreRoot) },
  async (t) => {
    const service = serviceFixture(t, { ccSwitchCoreRoot })
    t.after(() => service.stop())
    const overview = await service.controller.readCcSwitch({ resource: 'overview', app: null })
    assert.equal(overview.manager.status, 'running')
    assert.equal(typeof overview.result.providers, 'object')
    const status = await service.controller.inspect('cc-switch')
    assert.equal(status.ready, true)
    assert.equal(status.metadata.version, '1.0.0')
    assert.equal(status.metadata.license, 'MIT')
  }
)

test('external writer probe blocks on a CC Switch desktop process and fails closed on ps errors', async () => {
  const blocked = createExternalCcSwitchWriterProbe({
    platform: 'darwin',
    processId: 999,
    execFileSyncImpl: () => '901 /Applications/CCSwitch.app/Contents/MacOS/CCSwitch\n'
  })
  const unavailable = createExternalCcSwitchWriterProbe({
    platform: 'darwin',
    execFileSyncImpl: () => {
      throw new Error('ps failed')
    }
  })
  assert.deepEqual(await blocked(), { status: 'blocked', writerId: 'pid-901' })
  assert.deepEqual(await unavailable(), { status: 'blocked', writerId: 'probe-unavailable' })
})

test('external writer probe blocks on a Windows CC Switch desktop process', async () => {
  const blocked = createExternalCcSwitchWriterProbe({
    platform: 'win32',
    processId: 999,
    execFileSyncImpl(command, args) {
      assert.equal(command, 'tasklist.exe')
      assert.deepEqual(args, ['/FO', 'CSV', '/NH'])
      return '"cc-switch.exe","314","Console","1","20,000 K"\r\n'
    }
  })
  assert.deepEqual(await blocked(), { status: 'blocked', writerId: 'pid-314' })
})
