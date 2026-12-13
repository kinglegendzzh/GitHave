import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import yaml from 'js-yaml'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const builderConfigPath = path.join(repositoryRoot, 'electron-builder.yml')
const config = yaml.load(fs.readFileSync(builderConfigPath, 'utf8'))
const targetMatrix = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-installer-targets.v1.json'))
)

test('packages only the closed platform and architecture matrix', () => {
  assert.deepEqual(config.win.target, [{ arch: ['x64'], target: 'nsis' }])
  assert.deepEqual(config.mac.target, [
    { arch: ['x64', 'arm64'], target: 'dmg' },
    { arch: ['x64', 'arm64'], target: 'zip' }
  ])
  assert.deepEqual(config.linux.target, [
    { arch: ['x64', 'arm64'], target: 'AppImage' },
    { arch: ['x64', 'arm64'], target: 'snap' },
    { arch: ['x64', 'arm64'], target: 'deb' }
  ])
  assert.equal(JSON.stringify(config).includes('universal'), false)
  assert.equal(JSON.stringify(config.win.target).includes('ia32'), false)
})

test('puts the architecture in every Linux installer artifact name', () => {
  const expected = '${name}-${version}-linux-${arch}.${ext}'
  assert.equal(config.linux.artifactName, expected)
  assert.equal(config.appImage.artifactName, expected)
  assert.equal(config.snap.artifactName, expected)
  assert.equal(config.deb.artifactName, expected)
  for (const target of config.linux.target) {
    assert.equal(
      config[target.target === 'AppImage' ? 'appImage' : target.target].artifactName,
      expected
    )
  }
})

test('injects one selected Paperclip runtime and never packages a second copy', () => {
  assert.equal(config.beforePack, 'scripts/paperclip/before-pack.cjs')
  const source = fs.readFileSync(builderConfigPath, 'utf8')
  assert.equal(source.split('scripts/paperclip/before-pack.cjs').length - 1, 1)
  assert.equal(config.files.includes('!**/.paperclip-dist/**'), true)
  assert.equal(config.files.includes('!**/paperclip-runtime/**'), true)
  assert.equal(
    config.extraResources.some((entry) => JSON.stringify(entry).includes('paperclip-runtime')),
    false
  )
})

test('keeps official mac signing gates explicit and ad-hoc output unsupported', () => {
  assert.equal(config.afterPack, undefined)
  assert.equal(config.mac.hardenedRuntime, true)
  assert.equal(config.mac.gatekeeperAssess, false)
  assert.equal(config.mac.notarize, true)
  assert.notEqual(config.mac.identity, '-')
  const darwinTargets = targetMatrix.targets.filter((target) => target.platform === 'darwin')
  assert.equal(darwinTargets.length, 2)
  for (const target of darwinTargets) {
    assert.deepEqual(target.support, {
      additionalProperties: false,
      reason: 'publisher_evidence_not_verified',
      state: 'Unknown'
    })
  }
})
