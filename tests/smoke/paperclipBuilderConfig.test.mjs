import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import yaml from 'js-yaml'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const builderConfigPath = path.join(repositoryRoot, 'electron-builder.yml')

function strings(value) {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (!value || typeof value !== 'object') return []
  return Object.values(value).flatMap(strings)
}

function readBuilderConfig() {
  return yaml.load(fs.readFileSync(builderConfigPath, 'utf8'))
}

test('builder delegates exactly one Paperclip runtime to the locked beforePack selector', () => {
  const config = readBuilderConfig()
  assert.equal(config.beforePack, 'scripts/paperclip/before-pack.cjs')

  assert.ok(config.files.includes('!**/.paperclip-dist/**'))
  assert.ok(config.files.includes('!**/paperclip-runtime/**'))

  const resourceInputs = strings(config.extraResources)
  const unpackInputs = strings(config.asarUnpack)
  for (const input of [...resourceInputs, ...unpackInputs]) {
    assert.doesNotMatch(input, /(?:^|[\\/])\.paperclip-dist(?:[\\/]|$)/i)
    assert.doesNotMatch(input, /(?:^|[\\/])paperclip-runtime(?:[\\/]|$)/i)
  }
})

test('builder target architecture matrix excludes unsupported Windows architectures', () => {
  const config = readBuilderConfig()
  const windowsArchitectures = config.win.target.flatMap((target) => target.arch ?? [])
  assert.deepEqual(windowsArchitectures, ['x64'])
  assert.ok(!strings(config.win).includes('ia32'))
  assert.ok(!strings(config.win).includes('arm64'))
})
