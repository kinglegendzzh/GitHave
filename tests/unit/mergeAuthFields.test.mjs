import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  AUTH_FIELD_WHITELIST,
  mergeAuthFields
} from '../../src/renderer/src/utils/configAuthMerge.js'

test('AUTH_FIELD_WHITELIST contains 4 critical fields', () => {
  assert.deepEqual(
    [...AUTH_FIELD_WHITELIST].sort(),
    ['api_model', 'api_token', 'api_url', 'api_url_simple'].sort()
  )
})

test('mergeAuthFields fills missing keys from server', () => {
  const local = { custom: { coder: { api: '' } }, repos: [] }
  const server = {
    api_token: 'JWT.HERE',
    api_url: 'https://api.githave.com/api/v1',
    api_model: 'auto',
    api_url_simple: 'https://api.githave.com',
    other: 'ignored'
  }
  const merged = mergeAuthFields(local, server)
  assert.equal(merged.api_token, 'JWT.HERE')
  assert.equal(merged.api_url, 'https://api.githave.com/api/v1')
  assert.equal(merged.api_model, 'auto')
  assert.equal(merged.api_url_simple, 'https://api.githave.com')
  // 不带其他字段
  assert.equal(merged.other, undefined)
  // 原 local 字段保留
  assert.deepEqual(merged.custom, { coder: { api: '' } })
  assert.deepEqual(merged.repos, [])
})

test('mergeAuthFields does NOT overwrite explicit local values', () => {
  const local = { api_token: 'NEW.LOCAL' }
  const server = { api_token: 'OLD.SERVER' }
  const merged = mergeAuthFields(local, server)
  assert.equal(merged.api_token, 'NEW.LOCAL', 'local-provided values must win')
})

test('mergeAuthFields safe with null / undefined / non-object inputs', () => {
  assert.deepEqual(mergeAuthFields(null, { api_token: 'x' }), { api_token: 'x' })
  assert.deepEqual(mergeAuthFields(undefined, { api_token: 'x' }), { api_token: 'x' })
  assert.deepEqual(mergeAuthFields({}, null), {})
  assert.deepEqual(mergeAuthFields({ a: 1 }, undefined), { a: 1 })
  assert.deepEqual(mergeAuthFields({ a: 1 }, 'not-obj'), { a: 1 })
})

test('mergeAuthFields skips fields server lacks', () => {
  const local = { x: 1 }
  const server = { api_token: 'jwt' } // 缺 api_url / api_model
  const merged = mergeAuthFields(local, server)
  assert.equal(merged.api_token, 'jwt')
  assert.equal(merged.api_url, undefined)
  assert.equal(merged.x, 1)
})

test('mergeAuthFields treats empty string in local as missing', () => {
  // 关键 case：UI 把 api_token 设为 '' 应当被理解为"我没填"，从 server 兜底
  const local = { api_token: '' }
  const server = { api_token: 'JWT.FROM.SERVER' }
  const merged = mergeAuthFields(local, server)
  assert.equal(merged.api_token, 'JWT.FROM.SERVER')
})
