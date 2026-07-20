import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  syncTokenToMain,
  clearTokenInMain,
  restoreTokenAtStartup
} from '../../src/renderer/src/utils/githaveTokenSync.js'
import { GITHAVE_LOGIN_KEY } from '../../src/renderer/src/utils/authHeader.js'

function makeMockElectron() {
  const calls = []
  return {
    calls,
    setApiToken: (t) => {
      calls.push(['set', t])
      return Promise.resolve({ ok: true })
    },
    clearApiToken: () => {
      calls.push(['clear'])
      return Promise.resolve({ ok: true })
    },
    getApiToken: () => Promise.resolve({ token: '' })
  }
}

test('syncTokenToMain calls electron.setApiToken with given token', async () => {
  const electron = makeMockElectron()
  await syncTokenToMain('abc.def.ghi', { electron })
  assert.deepEqual(electron.calls, [['set', 'abc.def.ghi']])
})

test('syncTokenToMain no-op when electron bridge missing', async () => {
  // 不应抛
  await syncTokenToMain('x', { electron: null })
  await syncTokenToMain('x', {}) // 完全缺省
})

test('syncTokenToMain no-op when token empty / non-string', async () => {
  const electron = makeMockElectron()
  await syncTokenToMain('', { electron })
  await syncTokenToMain(null, { electron })
  await syncTokenToMain(undefined, { electron })
  assert.equal(electron.calls.length, 0)
})

test('syncTokenToMain swallows errors from electron', async () => {
  const electron = {
    setApiToken: () => Promise.reject(new Error('IPC failed'))
  }
  // 不应抛出，便于调用方在 promise chain 中放心使用
  await syncTokenToMain('x', { electron })
})

test('clearTokenInMain calls electron.clearApiToken', async () => {
  const electron = makeMockElectron()
  await clearTokenInMain({ electron })
  assert.deepEqual(electron.calls, [['clear']])
})

test('clearTokenInMain no-op when electron missing', async () => {
  await clearTokenInMain({ electron: null })
})

test('restoreTokenAtStartup pushes valid token to main', async () => {
  const electron = makeMockElectron()
  const future = Date.now() + 60_000
  const storage = {
    getItem: (k) =>
      k === GITHAVE_LOGIN_KEY ? JSON.stringify({ token: 'JWT', expires: future }) : null
  }
  const result = await restoreTokenAtStartup({ electron, storage })
  assert.equal(result, true, 'restore returns true on success')
  assert.deepEqual(electron.calls, [['set', 'JWT']])
})

test('restoreTokenAtStartup returns false when no token / expired', async () => {
  const electron = makeMockElectron()
  const past = Date.now() - 60_000

  const storageEmpty = { getItem: () => null }
  assert.equal(await restoreTokenAtStartup({ electron, storage: storageEmpty }), false)

  const storageExpired = {
    getItem: () => JSON.stringify({ token: 'x', expires: past })
  }
  assert.equal(await restoreTokenAtStartup({ electron, storage: storageExpired }), false)
  assert.equal(electron.calls.length, 0, 'must not call setApiToken when invalid')
})
