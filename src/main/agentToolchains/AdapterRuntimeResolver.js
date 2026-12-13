import { issueVerifiedManagedExecutableAuthority } from '../paperclip/ManagedAgentEnvironment.js'
import { validateAgentCliCompatibilityLock } from '../paperclip/agentCliCompatibilityLock.js'
import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const SOURCES = new Set(['managed', 'external_adopted'])
const RESOLVE_KEYS = Object.freeze([
  'toolId',
  'source',
  'compatibilityResult',
  'authentication',
  'ownerId',
  'generation'
])

export class AdapterRuntimeResolverError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AdapterRuntimeResolverError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AdapterRuntimeResolverError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('ADAPTER_RUNTIME_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('ADAPTER_RUNTIME_INVALID', `${label} has unknown or missing fields`)
  }
}

function validateExternalBinding(value) {
  exactKeys(value, ['runtimeManifestDigest', 'sourceLockDigest'], 'external authority binding')
  if (
    !SHA256_PATTERN.test(value.runtimeManifestDigest) ||
    !SHA256_PATTERN.test(value.sourceLockDigest)
  ) {
    fail('ADAPTER_RUNTIME_INVALID', 'External authority binding is invalid')
  }
  return frozenClone(value)
}

function validateAuthentication(value) {
  exactKeys(value, ['status', 'evidenceDigest'], 'authentication evidence')
  if (value.status !== 'authenticated' || !SHA256_PATTERN.test(value.evidenceDigest)) {
    fail('ADAPTER_RUNTIME_AUTH_REQUIRED', 'Agent CLI authentication is not verified')
  }
}

function validateManagedActive(toolId, compatibility, active) {
  if (
    active === null ||
    !isPlainObject(active) ||
    !isPlainObject(active.receipt) ||
    !isPlainObject(active.pointer) ||
    active.receipt.toolId !== toolId ||
    active.pointer.toolId !== toolId ||
    active.receipt.version !== compatibility.exactVersion ||
    active.pointer.version !== compatibility.exactVersion ||
    active.entrypointPath !== compatibility.executablePath ||
    active.receipt.entrypointDigest !== compatibility.distribution?.artifactDigest ||
    active.receiptDigest !== active.pointer.receiptDigest ||
    active.receipt.installationId !== active.pointer.installationId ||
    active.receipt.manifestDigest !== active.pointer.manifestDigest
  ) {
    fail('ADAPTER_RUNTIME_RECEIPT_DRIFT', 'Managed CLI receipt differs from probe evidence')
  }
  return active
}

export function createAdapterRuntimeResolver({
  compatibilityLock,
  privateToolStore,
  leaseRegistry,
  externalAuthorityBinding,
  authorityLifetimeMs = 60_000,
  now = Date.now
} = {}) {
  const lock = validateAgentCliCompatibilityLock(compatibilityLock)
  if (
    !isPlainObject(privateToolStore) ||
    typeof privateToolStore.inspectActive !== 'function' ||
    !isPlainObject(leaseRegistry) ||
    typeof leaseRegistry.acquireRunLease !== 'function' ||
    !Number.isSafeInteger(authorityLifetimeMs) ||
    authorityLifetimeMs < 1 ||
    authorityLifetimeMs > 5 * 60_000 ||
    typeof now !== 'function'
  ) {
    fail('ADAPTER_RUNTIME_INVALID', 'Adapter runtime resolver dependencies are invalid')
  }
  const externalBinding = validateExternalBinding(externalAuthorityBinding)

  function resolve(input) {
    exactKeys(input, RESOLVE_KEYS, 'runtime resolve input')
    if (
      typeof input.toolId !== 'string' ||
      !Object.hasOwn(lock.clis, input.toolId) ||
      !SOURCES.has(input.source) ||
      typeof input.ownerId !== 'string' ||
      !ID_PATTERN.test(input.ownerId) ||
      !Number.isSafeInteger(input.generation) ||
      input.generation < 1
    ) {
      fail('ADAPTER_RUNTIME_INVALID', 'Runtime resolve identity is invalid')
    }
    validateAuthentication(input.authentication)
    const compatibility = input.compatibilityResult
    if (
      !isPlainObject(compatibility) ||
      compatibility.cliId !== input.toolId ||
      compatibility.status !== 'verified' ||
      compatibility.capabilityStatus !== 'verified' ||
      typeof compatibility.exactVersion !== 'string'
    ) {
      fail('ADAPTER_RUNTIME_HEALTH_REQUIRED', 'Agent CLI probe is not verified')
    }

    let lease
    try {
      lease = leaseRegistry.acquireRunLease({
        toolId: input.toolId,
        version: compatibility.exactVersion,
        ownerId: input.ownerId
      })
      const expectedBinding =
        input.source === 'managed'
          ? (() => {
              const active = validateManagedActive(
                input.toolId,
                compatibility,
                privateToolStore.inspectActive(input.toolId)
              )
              return frozenClone({
                ...externalBinding,
                generation: input.generation,
                toolReceiptDigest: active.receiptDigest,
                installationId: active.receipt.installationId
              })
            })()
          : frozenClone({
              ...externalBinding,
              generation: input.generation
            })
      const issuedAt = now()
      if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
        fail('ADAPTER_RUNTIME_INVALID', 'Runtime resolver clock is invalid')
      }
      const authorityReceipt = issueVerifiedManagedExecutableAuthority(
        {
          cliId: input.toolId,
          compatibilityLock: lock,
          compatibilityResult: compatibility
        },
        {
          ...expectedBinding,
          expiresAt: issuedAt + authorityLifetimeMs
        },
        { now: () => issuedAt }
      )
      let released = false
      return Object.freeze({
        schemaVersion: 1,
        toolId: input.toolId,
        source: input.source,
        authorityReceipt,
        expectedBinding,
        release() {
          if (released) return false
          released = true
          return lease.release()
        }
      })
    } catch (error) {
      lease?.release()
      throw error
    }
  }

  return Object.freeze({ resolve })
}
