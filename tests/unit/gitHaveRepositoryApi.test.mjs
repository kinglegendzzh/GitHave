import assert from 'node:assert/strict'
import test from 'node:test'

import { createGitHaveRepositoryRequest } from '../../src/main/paperclip/GitHaveRepositoryApi.js'

test('waits for the GitHave repository API during application startup', async () => {
  const calls = []
  const waits = []
  const request = createGitHaveRepositoryRequest({
    fetchImpl: async (url, options) => {
      calls.push({ options, url })
      if (calls.length < 3) throw new TypeError('fetch failed')
      return {
        ok: true,
        json: async () => ({ repos: [{ id: 'repo-1' }] }),
        status: 200
      }
    },
    maxAttempts: 4,
    retryDelayMs: 25,
    waitImpl: async (delay) => waits.push(delay)
  })

  assert.deepEqual(await request({ method: 'GET', path: '/repos/list' }), {
    repos: [{ id: 'repo-1' }]
  })
  assert.equal(calls.length, 3)
  assert.deepEqual(waits, [25, 25])
  assert.equal(calls[0].url, 'http://127.0.0.1:19151/repos/list')
  assert.equal(calls[0].options.method, 'GET')
})

test('fails closed for invalid paths and non-transient HTTP errors', async () => {
  let fetchCalls = 0
  const request = createGitHaveRepositoryRequest({
    fetchImpl: async () => {
      fetchCalls += 1
      return { ok: false, status: 404 }
    },
    maxAttempts: 3,
    waitImpl: async () => undefined
  })

  await assert.rejects(
    request({ method: 'POST', path: '/repos/list' }),
    (error) => error?.code === 'PRODUCTION_REPOSITORY_INVALID'
  )
  assert.equal(fetchCalls, 0)
  await assert.rejects(
    request({ method: 'GET', path: '/repos/list' }),
    (error) => error?.code === 'PRODUCTION_REPOSITORY_UNAVAILABLE'
  )
  assert.equal(fetchCalls, 1)
})
