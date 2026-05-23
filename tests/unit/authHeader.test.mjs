import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  bearerOrEmpty,
  isTokenValid,
  readGithaveLoginData,
  GITHAVE_LOGIN_KEY
} from '../../src/renderer/src/utils/authHeader.js'

test('bearerOrEmpty wraps non-empty token', () => {
  assert.equal(bearerOrEmpty('abc'), 'Bearer abc')
})

test('bearerOrEmpty trims and accepts JWT-like value', () => {
  assert.equal(bearerOrEmpty('  eyJhbGc.eyJleHA.sig  '), 'Bearer eyJhbGc.eyJleHA.sig')
})

test('bearerOrEmpty returns "" for falsy / non-string', () => {
  assert.equal(bearerOrEmpty(''), '')
  assert.equal(bearerOrEmpty(null), '')
  assert.equal(bearerOrEmpty(undefined), '')
  assert.equal(bearerOrEmpty(123), '')
  assert.equal(bearerOrEmpty('   '), '')
})

test('isTokenValid: requires token + expires in future', () => {
  const future = Date.now() + 60_000
  const past = Date.now() - 60_000
  assert.equal(isTokenValid({ token: 'x', expires: future }), true)
  assert.equal(isTokenValid({ token: 'x', expires: past }), false)
  assert.equal(isTokenValid({ token: '', expires: future }), false)
  assert.equal(isTokenValid(null), false)
  assert.equal(isTokenValid(undefined), false)
  assert.equal(isTokenValid({}), false)
})

test('isTokenValid: expires absent treated as invalid', () => {
  assert.equal(isTokenValid({ token: 'x' }), false)
  assert.equal(isTokenValid({ token: 'x', expires: 0 }), false)
})

test('readGithaveLoginData: handles missing / invalid storage', () => {
  // 在 node 环境下没有 window.localStorage，需要传入 mock
  const mockEmptyStorage = { getItem: () => null }
  assert.equal(readGithaveLoginData(mockEmptyStorage), null)

  const mockBadJson = { getItem: () => 'not-json' }
  assert.equal(readGithaveLoginData(mockBadJson), null)
})

test('readGithaveLoginData: parses valid login JSON', () => {
  const payload = { token: 'abc', expires: Date.now() + 60_000, user_id: 'u1' }
  const mock = {
    getItem: (k) => (k === GITHAVE_LOGIN_KEY ? JSON.stringify(payload) : null)
  }
  const result = readGithaveLoginData(mock)
  assert.deepEqual(result, payload)
})

test('GITHAVE_LOGIN_KEY constant exported', () => {
  assert.equal(typeof GITHAVE_LOGIN_KEY, 'string')
  assert.equal(GITHAVE_LOGIN_KEY, 'githave_login_data')
})
