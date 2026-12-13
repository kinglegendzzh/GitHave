import assert from 'node:assert/strict'
import test from 'node:test'

import { enqueuePaperclipLifecycle } from '../../src/renderer/src/utils/paperclipLifecycleQueue.js'

test('serializes lifecycle work across replacement Vue component instances', async () => {
  const events = []
  let releaseFirst
  const first = enqueuePaperclipLifecycle('replacement-test', async () => {
    events.push('old-dispose:start')
    await new Promise((resolve) => {
      releaseFirst = resolve
    })
    events.push('old-dispose:end')
  })
  const second = enqueuePaperclipLifecycle('replacement-test', async () => {
    events.push('new-mount')
  })

  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['old-dispose:start'])
  releaseFirst()
  await Promise.all([first, second])
  assert.deepEqual(events, ['old-dispose:start', 'old-dispose:end', 'new-mount'])
})

test('continues the lifecycle queue after a rejected operation', async () => {
  const events = []
  await assert.rejects(
    enqueuePaperclipLifecycle('recovery-test', async () => {
      events.push('failed')
      throw new Error('expected')
    }),
    /expected/
  )
  await enqueuePaperclipLifecycle('recovery-test', async () => {
    events.push('recovered')
  })
  assert.deepEqual(events, ['failed', 'recovered'])
})
