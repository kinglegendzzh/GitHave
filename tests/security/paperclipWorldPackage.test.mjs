import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const packageJson = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8')
)

test('removes @electron/remote from production dependencies', () => {
  assert.equal(Object.hasOwn(packageJson.dependencies || {}, '@electron/remote'), false)
})

test('declares exact React 19.2.7 fixture dependencies', () => {
  assert.equal(packageJson.devDependencies?.react, '19.2.7')
  assert.equal(packageJson.devDependencies?.['react-dom'], '19.2.7')
})

test('preserves the existing Electron exact pin and Vite compatible range', () => {
  assert.equal(packageJson.devDependencies?.electron, '35.1.4')
  assert.equal(packageJson.devDependencies?.vite, '^6.2.3')
})
