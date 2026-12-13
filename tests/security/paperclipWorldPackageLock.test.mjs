import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const lockfile = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'package-lock.json'), 'utf8')
)
const root = lockfile.packages?.['']

function assertImmutablePackage(packageName, version) {
  const entry = lockfile.packages?.[`node_modules/${packageName}`]
  assert.ok(entry, `missing node_modules/${packageName}`)
  assert.equal(entry.version, version)
  assert.match(entry.resolved, /^https:\/\/[^?#]+\.tgz$/)
  assert.match(entry.resolved, new RegExp(`-${version.replaceAll('.', '\\.') }\\.tgz$`))
  assert.doesNotMatch(entry.resolved, /(?:^|[/@-])(latest|main|master)(?:[/@.-]|$)/i)
  assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/)
  return entry
}

test('uses lockfile v2 and exactly mirrors root dependency intent', () => {
  assert.equal(lockfile.lockfileVersion, 2)
  assert.equal(Object.hasOwn(root.dependencies || {}, '@electron/remote'), false)
  assert.equal(root.devDependencies?.electron, '35.1.4')
  assert.equal(root.devDependencies?.vite, '^6.2.3')
  assert.equal(root.devDependencies?.react, '19.2.7')
  assert.equal(root.devDependencies?.['react-dom'], '19.2.7')
})

test('locks Electron, Vite, React, ReactDOM, and scheduler to immutable artifacts', () => {
  assertImmutablePackage('electron', '35.1.4')
  assertImmutablePackage('vite', '6.3.3')
  assertImmutablePackage('react', '19.2.7')
  const reactDom = assertImmutablePackage('react-dom', '19.2.7')
  assert.equal(reactDom.dependencies?.scheduler, '^0.27.0')
  assertImmutablePackage('scheduler', '0.27.0')
})

test('removes every package and legacy dependency entry for @electron/remote', () => {
  assert.equal(Object.hasOwn(lockfile.packages || {}, 'node_modules/@electron/remote'), false)
  assert.equal(Object.hasOwn(lockfile.dependencies || {}, '@electron/remote'), false)
})

test('keeps legacy dependency records pinned and integrity-protected', () => {
  for (const [packageName, version] of [
    ['electron', '35.1.4'],
    ['vite', '6.3.3'],
    ['react', '19.2.7'],
    ['react-dom', '19.2.7'],
    ['scheduler', '0.27.0']
  ]) {
    const entry = lockfile.dependencies?.[packageName]
    assert.ok(entry, `missing legacy ${packageName}`)
    assert.equal(entry.version, version)
    assert.match(entry.resolved, /^https:\/\/[^?#]+\.tgz$/)
    assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/)
  }
})
