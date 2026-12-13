import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/agentToolchains/LockedToolRegistry.js'
)

test('loads the eight-tool cross-platform registry and freezes every authority input', async () => {
  const { loadLockedToolRegistry } = await import(pathToFileURL(implementationPath).href)
  const registry = loadLockedToolRegistry({ repositoryRoot })
  assert.deepEqual(registry.toolIds, [
    'paperclip',
    'cc-switch',
    'codex',
    'claude',
    'opencode',
    'pi',
    'hermes',
    'deepseek-harness'
  ])
  assert.equal(Object.isFrozen(registry), true)
  assert.equal(Object.isFrozen(registry.tools.paperclip.platforms['darwin-arm64']), true)
  assert.equal(
    registry.tools.paperclip.platforms['darwin-arm64'].availability,
    'existing_authority'
  )
  assert.equal(
    registry.tools['cc-switch'].platforms['darwin-arm64'].availability,
    'existing_authority'
  )
  assert.equal(
    registry.tools['cc-switch'].platforms['darwin-arm64'].authority.kind,
    'cc_switch_core'
  )
  assert.equal(registry.tools.codex.delivery, 'managed_private')
  assert.equal(registry.tools['deepseek-harness'].adapterId, null)
  for (const platformId of ['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64']) {
    const platform = registry.tools['deepseek-harness'].platforms[platformId]
    assert.equal(platform.availability, 'locked_assets')
    assert.equal(platform.channels.stable.extraction, 'npm_lock')
    assert.equal(platform.channels.stable.version, '0.1.1-rc.2')
  }
})

test('freezes a complete SHA-512 dependency closure for the official DeepSeek Harness package', () => {
  const packageRoot = path.join(repositoryRoot, 'third_party/agent-toolchains/deepseek-harness')
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
  const lock = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package-lock.json'), 'utf8'))
  assert.equal(manifest.private, true)
  assert.equal(manifest.dependencies['@deepseek-ai/dsh'], '0.1.1-rc.2')
  assert.equal(lock.lockfileVersion, 3)
  assert.equal(lock.packages['node_modules/@deepseek-ai/dsh'].version, '0.1.1-rc.2')
  const resolvedPackages = Object.entries(lock.packages).filter(
    ([packagePath, value]) => packagePath !== '' && typeof value.resolved === 'string'
  )
  assert.equal(resolvedPackages.length, 511)
  for (const [, value] of resolvedPackages) {
    assert.match(value.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/u)
    assert.match(value.resolved, /^https:\/\/registry\.npmjs\.org\//u)
  }
})

test('rejects unknown tools, unknown fields, mutable origins, platform drift and escaping paths', async () => {
  const { LockedToolRegistryError, validateAgentToolchainsLock } = await import(
    pathToFileURL(implementationPath).href
  )
  const lockPath = path.join(repositoryRoot, 'config/agent-toolchains.lock.json')
  const source = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  const mutations = [
    (lock) => {
      lock.extra = true
    },
    (lock) => {
      lock.tools.rogue = structuredClone(lock.tools.codex)
      lock.tools.rogue.toolId = 'rogue'
    },
    (lock) => {
      lock.tools.codex.extra = true
    },
    (lock) => {
      lock.tools.codex.platforms['darwin-arm64'].downloadUrl = 'https://example.invalid/latest'
    },
    (lock) => {
      lock.tools.codex.platforms['linux-x64'] = structuredClone(
        lock.tools.codex.platforms['darwin-arm64']
      )
    },
    (lock) => {
      lock.tools.paperclip.platforms['darwin-arm64'].authority.sourceLockPath =
        '../outside/source-lock.json'
    }
  ]
  for (const mutate of mutations) {
    const candidate = structuredClone(source)
    mutate(candidate)
    assert.throws(
      () => validateAgentToolchainsLock(candidate),
      (error) => error instanceof LockedToolRegistryError && error.code === 'TOOLCHAIN_LOCK_INVALID'
    )
  }
})

test('fails closed for an unknown tool or platform selector', async () => {
  const { loadLockedToolRegistry } = await import(pathToFileURL(implementationPath).href)
  const registry = loadLockedToolRegistry({ repositoryRoot })
  assert.throws(
    () => registry.select('unknown', 'darwin-arm64'),
    (error) => error?.code === 'TOOLCHAIN_UNKNOWN_TOOL'
  )
  assert.throws(
    () => registry.select('codex', 'linux-x64'),
    (error) => error?.code === 'TOOLCHAIN_UNSUPPORTED_PLATFORM'
  )
})
