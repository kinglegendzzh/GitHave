import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  createLockedAssetExtractor,
  createLockedProbeDriver
} from '../../../src/main/agentToolchains/LockedToolRuntime.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')

function temporaryRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-locked-runtime-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

test('replays an NPM lock with the fixed app-private npm engine and closed platform inputs', async (t) => {
  const root = temporaryRoot(t)
  const stagingPath = path.join(root, 'staging')
  const npmCacheRoot = path.join(root, 'npm-cache')
  fs.mkdirSync(stagingPath)
  const artifactPath = path.join(root, 'dsh-0.1.1-rc.2.tgz')
  fs.writeFileSync(artifactPath, 'fixed fixture')
  const calls = []
  const entrypoint = 'node_modules/@deepseek-ai/dsh/lib/bin.js'
  const registry = {
    select(toolId, platformId) {
      assert.equal(toolId, 'deepseek-harness')
      assert.equal(platformId, 'win32-arm64')
      return {
        platform: {
          availability: 'locked_assets',
          channels: {
            stable: {
              version: '0.1.1-rc.2',
              assetName: 'dsh-0.1.1-rc.2.tgz',
              extraction: 'npm_lock',
              entrypoint,
              license: {
                sourcePath: 'deepseek-harness/NOTICE.txt',
                noticePath: 'THIRD_PARTY-NOTICES/LICENSE.txt'
              }
            }
          }
        }
      }
    }
  }
  const extractor = createLockedAssetExtractor({
    registry,
    noticeRoot: path.join(repositoryRoot, 'third_party/agent-toolchains'),
    npmCacheRoot,
    platformId: 'win32-arm64',
    execFileImpl(command, args, options, callback) {
      calls.push({ command, args, options })
      const destination = path.join(options.cwd, entrypoint)
      fs.mkdirSync(path.dirname(destination), { recursive: true })
      fs.writeFileSync(destination, '#!/usr/bin/env node\n')
      callback(null, '', '')
    }
  })
  await extractor.extract({
    toolId: 'deepseek-harness',
    version: '0.1.1-rc.2',
    artifactPath,
    assetName: 'dsh-0.1.1-rc.2.tgz',
    stagingPath
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].command, process.execPath)
  assert.equal(calls[0].args.includes('ci'), true)
  assert.equal(calls[0].args.includes('--ignore-scripts'), true)
  assert.equal(calls[0].args.includes('--os=win32'), true)
  assert.equal(calls[0].args.includes('--cpu=arm64'), true)
  assert.equal(calls[0].options.env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(fs.existsSync(path.join(stagingPath, entrypoint)), true)
  assert.equal(fs.existsSync(path.join(stagingPath, 'THIRD_PARTY-NOTICES/LICENSE.txt')), true)
})

test('runs a JavaScript harness entrypoint through the current app executable in Node mode', async (t) => {
  const root = temporaryRoot(t)
  const probeHome = path.join(root, 'probe-home')
  fs.mkdirSync(probeHome)
  const executablePath = path.join(root, 'harness.js')
  fs.writeFileSync(executablePath, '#!/usr/bin/env node\n')
  let observed = null
  const driver = createLockedProbeDriver({
    probeHome,
    execFileImpl(command, args, options, callback) {
      observed = { command, args, options }
      callback(null, '0.1.1-rc.2\n', '')
    }
  })
  const result = await driver.run({
    executablePath,
    argv: ['--version'],
    env: {},
    shell: false,
    timeoutMs: 5000,
    maxOutputBytes: 8192
  })
  assert.equal(observed.command, process.execPath)
  assert.deepEqual(observed.args, [executablePath, '--version'])
  assert.equal(observed.options.env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(result.stdout, '0.1.1-rc.2\n')
})
