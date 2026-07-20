import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFile, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  createTokenStore,
  patchYamlApiToken,
  isLikelyJwt
} from '../../src/main/lib/apiTokenStore.js'

test('createTokenStore initial state empty', () => {
  const store = createTokenStore()
  assert.equal(store.get(), '')
  assert.equal(store.has(), false)
})

test('createTokenStore set + has + get', () => {
  const store = createTokenStore()
  store.set('eyJhbGc.aaa.bbb')
  assert.equal(store.get(), 'eyJhbGc.aaa.bbb')
  assert.equal(store.has(), true)
})

test('createTokenStore clear resets', () => {
  const store = createTokenStore()
  store.set('xx')
  store.clear()
  assert.equal(store.get(), '')
  assert.equal(store.has(), false)
})

test('createTokenStore set null/undefined treated as clear', () => {
  const store = createTokenStore()
  store.set('xx')
  store.set(null)
  assert.equal(store.has(), false)
  store.set('xx')
  store.set(undefined)
  assert.equal(store.has(), false)
})

test('createTokenStore set trims whitespace', () => {
  const store = createTokenStore()
  store.set('   abc.def.ghi   ')
  assert.equal(store.get(), 'abc.def.ghi')
})

test('createTokenStore notifies subscribers', () => {
  const store = createTokenStore()
  const seen = []
  const unsub = store.subscribe((v) => seen.push(v))
  store.set('x')
  store.set('y')
  store.clear()
  unsub()
  store.set('z')
  assert.deepEqual(seen, ['x', 'y', ''])
})

test('isLikelyJwt: 3-segment base64-ish strings', () => {
  assert.equal(isLikelyJwt('eyJhbGc.eyJleHA.sig'), true)
  assert.equal(isLikelyJwt('aaa.bbb.ccc'), true)
  assert.equal(isLikelyJwt(''), false)
  assert.equal(isLikelyJwt('abc'), false)
  assert.equal(isLikelyJwt('aa.bb'), false)
  assert.equal(isLikelyJwt(null), false)
})

test('patchYamlApiToken: rewrites empty value', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gh-store-'))
  const file = path.join(dir, 'config.yaml')
  await writeFile(
    file,
    ['api_model: ""', 'api_token: ""', 'api_url: https://api.githave.com/api/v1', ''].join('\n')
  )
  await patchYamlApiToken(file, 'NEW.TOKEN.HERE')
  const out = await readFile(file, 'utf-8')
  assert.match(out, /^api_token:\s*"NEW\.TOKEN\.HERE"/m)
  assert.match(out, /^api_url:\s*https:\/\/api\.githave\.com/m, 'must preserve other fields')
})

test('patchYamlApiToken: overwrites existing value', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gh-store-'))
  const file = path.join(dir, 'config.yaml')
  await writeFile(file, 'api_token: "OLD.TOKEN"\napi_url: https://a/v1\n')
  await patchYamlApiToken(file, 'NEW')
  const out = await readFile(file, 'utf-8')
  assert.match(out, /^api_token:\s*"NEW"/m)
  assert.doesNotMatch(out, /OLD\.TOKEN/)
})

test('patchYamlApiToken: clears with empty string', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gh-store-'))
  const file = path.join(dir, 'config.yaml')
  await writeFile(file, 'api_token: "OLD"\n')
  await patchYamlApiToken(file, '')
  const out = await readFile(file, 'utf-8')
  assert.match(out, /^api_token:\s*""/m)
})

test('patchYamlApiToken: inserts api_token line if absent', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gh-store-'))
  const file = path.join(dir, 'config.yaml')
  await writeFile(file, 'api_url: https://a\n')
  await patchYamlApiToken(file, 'INSERTED')
  const out = await readFile(file, 'utf-8')
  assert.match(out, /^api_token:\s*"INSERTED"/m)
})
