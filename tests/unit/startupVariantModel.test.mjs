import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  STARTUP_VARIANTS,
  StartupVariantStore,
  advanceStartupVariantState,
  normalizeStartupVariant,
  normalizeStartupVariantState
} from '../../src/main/startup/StartupVariantStore.js'

test('startup variant normalization accepts only the three public scene ids', () => {
  assert.deepEqual(STARTUP_VARIANTS, ['A', 'B', 'C'])
  assert.equal(normalizeStartupVariant('B'), 'B')
  assert.equal(normalizeStartupVariant('../B'), null)
  assert.equal(normalizeStartupVariant({}), null)
})

test('every shuffle bag contains A B C exactly once and avoids a boundary repeat', () => {
  let state = { version: 1, remaining: [], last: 'C' }
  const draws = []

  for (let index = 0; index < 6; index += 1) {
    const advanced = advanceStartupVariantState(state, () => 0)
    draws.push(advanced.selected)
    state = advanced.state
  }

  assert.deepEqual([...draws.slice(0, 3)].sort(), STARTUP_VARIANTS)
  assert.deepEqual([...draws.slice(3, 6)].sort(), STARTUP_VARIANTS)
  assert.notEqual(draws[2], draws[3])
})

test('state normalization rejects duplicate, unknown, stale-version, and self-containing bags', () => {
  assert.deepEqual(normalizeStartupVariantState(null), {
    version: 1,
    remaining: [],
    last: null
  })
  assert.deepEqual(normalizeStartupVariantState({ version: 2, remaining: ['A', 'B'], last: 'C' }), {
    version: 1,
    remaining: [],
    last: null
  })
  assert.deepEqual(normalizeStartupVariantState({ version: 1, remaining: ['A', 'A'], last: 'C' }), {
    version: 1,
    remaining: [],
    last: 'C'
  })
  assert.deepEqual(normalizeStartupVariantState({ version: 1, remaining: ['A', 'D'], last: 'C' }), {
    version: 1,
    remaining: [],
    last: 'C'
  })
  assert.deepEqual(normalizeStartupVariantState({ version: 1, remaining: ['A', 'B'], last: 'A' }), {
    version: 1,
    remaining: [],
    last: 'A'
  })
})

test('non-finite and out-of-range random values are clamped safely', () => {
  for (const value of [Number.NaN, Number.NEGATIVE_INFINITY, -7, 1, 12]) {
    const result = advanceStartupVariantState(
      { version: 1, remaining: [], last: null },
      () => value
    )
    assert.ok(STARTUP_VARIANTS.includes(result.selected))
    assert.equal(result.state.remaining.length, 2)
  }
})

test('store recovers from corrupt JSON and atomically persists the remaining bag', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'githave-startup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const corruptPath = path.join(root, 'corrupt.json')
  const nestedPath = path.join(root, 'nested', 'startup-variant.json')
  await writeFile(corruptPath, '{broken', 'utf8')
  const store = new StartupVariantStore({ filePath: corruptPath, random: () => 0 })

  const selected = await store.selectForLaunch()

  assert.ok(STARTUP_VARIANTS.includes(selected))
  const saved = JSON.parse(await readFile(corruptPath, 'utf8'))
  assert.equal(saved.last, selected)
  assert.equal(saved.remaining.length, 2)
  await assert.rejects(access(`${corruptPath}.tmp`), { code: 'ENOENT' })

  const nestedStore = new StartupVariantStore({ filePath: nestedPath, random: () => 0.5 })
  await nestedStore.selectForLaunch()
  assert.equal(JSON.parse(await readFile(nestedPath, 'utf8')).version, 1)
})

test('a persistence failure does not prevent the current launch from selecting a safe scene', async () => {
  const warnings = []
  const store = new StartupVariantStore({
    filePath: '/not-used/startup-variant.json',
    random: () => 0,
    fsImpl: {
      async readFile() {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      },
      async mkdir() {
        throw new Error('read only')
      }
    },
    logger: {
      warn(...args) {
        warnings.push(args)
      }
    }
  })

  const selected = await store.selectForLaunch()

  assert.ok(STARTUP_VARIANTS.includes(selected))
  assert.equal(warnings.length, 1)
  assert.match(String(warnings[0][0]), /unable to persist startup variant bag/)
})
