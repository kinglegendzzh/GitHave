import assert from 'node:assert/strict'
import test from 'node:test'

import { clipProfessionalViewBounds } from '../../src/renderer/src/utils/paperclipProfessionalBounds.js'

test('clips a professional native view to the visible Electron content viewport', () => {
  assert.deepEqual(
    clipProfessionalViewBounds({
      rect: { bottom: 980.8, left: 298.4, right: 2180.6, top: 92.2 },
      viewport: { height: 900, width: 1880 }
    }),
    { height: 807, width: 1581, x: 299, y: 93 }
  )
})
test('reduces dimensions when an element begins outside the visible viewport', () => {
  assert.deepEqual(
    clipProfessionalViewBounds({
      rect: { bottom: 680, left: -40, right: 920, top: -20 },
      viewport: { height: 640, width: 800 }
    }),
    { height: 640, width: 800, x: 0, y: 0 }
  )
})

test('returns closed empty bounds for a fully clipped or invalid rectangle', () => {
  assert.deepEqual(
    clipProfessionalViewBounds({
      rect: { bottom: 740, left: 900, right: 1200, top: 80 },
      viewport: { height: 640, width: 800 }
    }),
    { height: 0, width: 0, x: 800, y: 80 }
  )
  assert.deepEqual(
    clipProfessionalViewBounds({
      rect: { bottom: Number.NaN, left: 0, right: 100, top: 0 },
      viewport: { height: 640, width: 800 }
    }),
    { height: 0, width: 0, x: 0, y: 0 }
  )
})
