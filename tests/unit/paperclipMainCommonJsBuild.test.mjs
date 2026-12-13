import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const configPath = path.join(repositoryRoot, 'electron.vite.config.mjs')
const source = fs.readFileSync(configPath, 'utf8')
const mainStart = source.indexOf('main: {')
const preloadStart = source.indexOf('preload: {', mainStart)

assert.ok(mainStart >= 0 && preloadStart > mainStart, 'electron-vite target sections are missing')
const mainSource = source.slice(mainStart, preloadStart)
const preloadSource = source.slice(preloadStart, source.indexOf('renderer: {', preloadStart))

test('transforms only closed Main CommonJS roots needed by Paperclip', () => {
  assert.equal(mainSource.includes('/node_modules/'), true)
  assert.equal(mainSource.includes('/src\\/main\\/security\\//'), true)
  assert.equal(
    mainSource.includes('/src\\/main\\/paperclip\\//'),
    true,
    'P6-10BA RED: repo-local Paperclip CommonJS must be included in the Main build'
  )
  assert.doesNotMatch(mainSource, /\/src\\\/\/(?:[,\]])|\/src\\\/\.\*|process\.cwd|__dirname/)
})

test('bundles the preload entry and its exact Main protocol/schema dependencies', () => {
  assert.equal(preloadSource.includes('/src\\/preload\\//'), true)
  assert.equal(
    preloadSource.includes('/src\\/main\\/security\\//'),
    true,
    'preload must transform the CommonJS world protocol instead of producing an empty namespace'
  )
  assert.equal(
    preloadSource.includes('/src\\/main\\/paperclip\\/hostResourceSchemas\\.js/'),
    true,
    'packaged preload must not retain a repository-relative schema require'
  )
  assert.doesNotMatch(
    preloadSource,
    /\/src\\\/main\\\/paperclip\\\/(?!hostResourceSchemas\\\.js\/)|\/src\\\/main\\\/(?!security\\\/|paperclip\\\/hostResourceSchemas\\\.js\/)/u
  )
})
