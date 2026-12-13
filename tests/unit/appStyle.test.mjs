import test from 'node:test'
import assert from 'node:assert/strict'

test('app style bootstraps before mount and switches one document-level source of truth', async () => {
  const previousDocument = globalThis.document
  const previousLocalStorage = globalThis.localStorage
  const previousWindow = globalThis.window
  const style = await import(`../../src/renderer/src/theme/appStyle.js?test=${Date.now()}`)
  const dataset = {}
  const toggles = []
  const writes = []

  globalThis.document = {
    documentElement: {
      dataset,
      classList: { toggle: (...args) => toggles.push(args) }
    }
  }
  globalThis.localStorage = {
    getItem: () => 'classic',
    setItem: (...args) => writes.push(args)
  }
  globalThis.window = { addEventListener() {} }

  try {
    assert.equal(style.bootstrapAppStyle(), 'classic')
    assert.equal(dataset.githaveStyle, 'classic')
    assert.deepEqual(toggles.at(-1), ['githave-art-style', false])

    assert.equal(style.toggleAppStyle(), 'art')
    assert.equal(dataset.githaveStyle, 'art')
    assert.deepEqual(toggles.at(-1), ['githave-art-style', true])
    assert.deepEqual(writes.at(-1), ['githave.quick-start-style', 'art'])
  } finally {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
    if (previousLocalStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousLocalStorage
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})
