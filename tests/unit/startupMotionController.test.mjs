import test from 'node:test'
import assert from 'node:assert/strict'

import { createMotionController } from '../../src/renderer/src/startup/createMotionController.js'

function eventTarget(initial = {}) {
  const listeners = new Map()
  return {
    ...initial,
    addEventListener(name, callback) {
      listeners.set(name, callback)
    },
    removeEventListener(name) {
      listeners.delete(name)
    },
    emit(name) {
      listeners.get(name)?.()
    },
    listeners
  }
}

test('startup motion pauses while hidden, resumes when visible, and disposes once', async () => {
  const calls = []
  const documentRef = eventTarget({ hidden: false })
  const motionQuery = eventTarget({ matches: false })
  const owner = {
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
    complete: () => calls.push('complete'),
    revert: () => calls.push('revert')
  }
  const controller = createMotionController({ create: () => owner, documentRef, motionQuery })
  await controller.start()
  documentRef.hidden = true
  documentRef.emit('visibilitychange')
  documentRef.hidden = false
  documentRef.emit('visibilitychange')
  controller.dispose()
  controller.dispose()
  assert.deepEqual(calls, ['resume', 'pause', 'resume', 'revert'])
  assert.equal(documentRef.listeners.size, 0)
})

test('reduced motion completes into the matching static state', async () => {
  const calls = []
  const controller = createMotionController({
    create: () => ({ complete: () => calls.push('complete'), revert: () => calls.push('revert') }),
    documentRef: eventTarget({ hidden: false }),
    motionQuery: eventTarget({ matches: true }),
    showStatic: () => calls.push('static')
  })
  await controller.start()
  controller.dispose()
  assert.deepEqual(calls, ['complete', 'static', 'revert'])
})
