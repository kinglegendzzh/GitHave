import * as fs from 'node:fs/promises'
import path from 'node:path'

export const STARTUP_VARIANTS = Object.freeze(['A', 'B', 'C'])

const EMPTY_STATE = Object.freeze({ version: 1, remaining: Object.freeze([]), last: null })

export function normalizeStartupVariant(value) {
  return STARTUP_VARIANTS.includes(value) ? value : null
}

export function normalizeStartupVariantState(input) {
  if (!input || typeof input !== 'object' || input.version !== 1) return EMPTY_STATE

  const last = normalizeStartupVariant(input.last)
  if (input.last != null && !last) return EMPTY_STATE
  if (!Array.isArray(input.remaining)) {
    return Object.freeze({ version: 1, remaining: Object.freeze([]), last })
  }

  const remaining = input.remaining.map(normalizeStartupVariant)
  const isValid =
    remaining.length <= STARTUP_VARIANTS.length - 1 &&
    remaining.every(Boolean) &&
    new Set(remaining).size === remaining.length &&
    !remaining.includes(last)

  return Object.freeze({
    version: 1,
    remaining: Object.freeze(isValid ? remaining : []),
    last
  })
}

function randomIndex(random, length) {
  const rawValue = Number(random())
  const unit = Number.isFinite(rawValue) ? Math.min(Math.max(rawValue, 0), 0.9999999999999999) : 0
  return Math.floor(unit * length)
}

function createShuffledBag(random, previousVariant) {
  const bag = [...STARTUP_VARIANTS]
  for (let index = bag.length - 1; index > 0; index -= 1) {
    const target = randomIndex(random, index + 1)
    ;[bag[index], bag[target]] = [bag[target], bag[index]]
  }

  if (bag[0] === previousVariant) {
    ;[bag[0], bag[1]] = [bag[1], bag[0]]
  }
  return bag
}

export function advanceStartupVariantState(input, random = Math.random) {
  const current = normalizeStartupVariantState(input)
  const bag = current.remaining.length
    ? [...current.remaining]
    : createShuffledBag(random, current.last)
  const selected = bag.shift()

  return Object.freeze({
    selected,
    state: Object.freeze({
      version: 1,
      remaining: Object.freeze(bag),
      last: selected
    })
  })
}

export class StartupVariantStore {
  constructor({ filePath, random = Math.random, fsImpl = fs, logger = console }) {
    this.filePath = filePath
    this.random = random
    this.fs = fsImpl
    this.logger = logger
  }

  async readState() {
    try {
      const source = await this.fs.readFile(this.filePath, 'utf8')
      return normalizeStartupVariantState(JSON.parse(source))
    } catch {
      return EMPTY_STATE
    }
  }

  async writeState(state) {
    await this.fs.mkdir(path.dirname(this.filePath), { recursive: true })
    const temporaryPath = `${this.filePath}.tmp`
    await this.fs.writeFile(temporaryPath, `${JSON.stringify(state)}\n`, 'utf8')
    await this.fs.rename(temporaryPath, this.filePath)
  }

  async selectForLaunch() {
    const current = await this.readState()
    const next = advanceStartupVariantState(current, this.random)
    try {
      await this.writeState(next.state)
    } catch (error) {
      this.logger.warn?.('[startup] unable to persist startup variant bag', error)
    }
    return next.selected
  }
}
