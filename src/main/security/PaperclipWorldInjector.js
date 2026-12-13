const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { TextDecoder } = require('node:util')
const { ProtocolError } = require('./paperclipWorldProtocol')

const INJECTION_KEYS = Object.freeze(['artifact', 'browserWindow', 'generation'])
const ARTIFACT_KEYS = Object.freeze([
  'relativeFile',
  'resourceRoot',
  'sha256',
  'sourceUrl'
])
const SHA256_PATTERN = /^[a-f0-9]{64}$/

function integrityError() {
  return new ProtocolError('BUNDLE_INTEGRITY_FAILED')
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertExactKeys(value, expectedKeys) {
  if (!isPlainObject(value)) throw integrityError()
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) throw integrityError()
  const actual = [...keys].sort()
  if (actual.length !== expectedKeys.length) throw integrityError()
  for (let index = 0; index < expectedKeys.length; index += 1) {
    if (actual[index] !== expectedKeys[index]) throw integrityError()
  }
}

function isContainedPath(resourceRoot, targetPath) {
  const relative = path.relative(resourceRoot, targetPath)
  return relative.length > 0 && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)
}

function validateManifest(manifest) {
  if (
    !isPlainObject(manifest) ||
    manifest.protocolVersion !== 1 ||
    manifest.worldId !== 1001 ||
    manifest.globalName !== 'paperclipHost' ||
    manifest.dynamicScript !== false ||
    !isPlainObject(manifest.bundle) ||
    manifest.bundle.kind !== 'self-contained-iife' ||
    manifest.bundle.runtimeScriptLoading !== false ||
    manifest.bundle.source !== 'immutable-resource'
  ) {
    throw integrityError()
  }
}

class PaperclipWorldInjector {
  #fsPromises
  #injectedGenerations = new Set()
  #manifest

  constructor(options = {}) {
    if (!isPlainObject(options)) throw integrityError()
    const { fsPromises = fs.promises, manifest } = options
    validateManifest(manifest)
    if (
      !fsPromises ||
      typeof fsPromises.realpath !== 'function' ||
      typeof fsPromises.lstat !== 'function' ||
      typeof fsPromises.readFile !== 'function'
    ) {
      throw integrityError()
    }
    this.#manifest = manifest
    this.#fsPromises = fsPromises
  }

  async inject(input) {
    try {
      assertExactKeys(input, INJECTION_KEYS)
      const { artifact, browserWindow, generation } = input
      if (!Number.isSafeInteger(generation) || generation < 1) throw integrityError()
      if (this.#injectedGenerations.has(generation)) throw integrityError()
      this.#validateBrowserWindow(browserWindow)
      this.#validateArtifact(artifact)

      this.#injectedGenerations.add(generation)
      const resourceRoot = await this.#fsPromises.realpath(artifact.resourceRoot)
      const rootStats = await this.#fsPromises.lstat(resourceRoot)
      if (!rootStats.isDirectory()) throw integrityError()

      const requestedPath = path.resolve(resourceRoot, artifact.relativeFile)
      if (!isContainedPath(resourceRoot, requestedPath)) throw integrityError()
      const requestedStats = await this.#fsPromises.lstat(requestedPath)
      if (requestedStats.isSymbolicLink() || !requestedStats.isFile()) throw integrityError()

      const realTarget = await this.#fsPromises.realpath(requestedPath)
      if (!isContainedPath(resourceRoot, realTarget)) throw integrityError()
      const bytes = await this.#fsPromises.readFile(realTarget)
      if (!Buffer.isBuffer(bytes)) throw integrityError()

      const actualDigest = crypto.createHash('sha256').update(bytes).digest('hex')
      if (!crypto.timingSafeEqual(Buffer.from(actualDigest), Buffer.from(artifact.sha256))) {
        throw integrityError()
      }
      const code = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (!Buffer.from(code, 'utf8').equals(bytes)) throw integrityError()

      await browserWindow.webContents.executeJavaScriptInIsolatedWorld(
        this.#manifest.worldId,
        [{ code, url: artifact.sourceUrl }]
      )
      return Object.freeze({ generation, sha256: actualDigest })
    } catch {
      throw integrityError()
    }
  }

  #validateBrowserWindow(browserWindow) {
    if (
      !browserWindow ||
      typeof browserWindow !== 'object' ||
      !browserWindow.webContents ||
      typeof browserWindow.webContents.executeJavaScriptInIsolatedWorld !== 'function'
    ) {
      throw integrityError()
    }
  }

  #validateArtifact(artifact) {
    assertExactKeys(artifact, ARTIFACT_KEYS)
    if (
      typeof artifact.resourceRoot !== 'string' ||
      !path.isAbsolute(artifact.resourceRoot) ||
      typeof artifact.relativeFile !== 'string' ||
      artifact.relativeFile.length === 0 ||
      artifact.relativeFile.includes('\0') ||
      path.isAbsolute(artifact.relativeFile) ||
      typeof artifact.sha256 !== 'string' ||
      !SHA256_PATTERN.test(artifact.sha256) ||
      artifact.sourceUrl !== `githave-paperclip://core/${artifact.sha256}`
    ) {
      throw integrityError()
    }
  }
}

module.exports = {
  PaperclipWorldInjector
}
