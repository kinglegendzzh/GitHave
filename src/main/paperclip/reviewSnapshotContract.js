'use strict'

const contractDocument = require('../../../config/paperclip-review-contract.v1.schema.json')

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

const REVIEW_CONTRACT = deepFreeze(structuredClone(contractDocument))
const SNAPSHOT_BACKEND_METHODS = Object.freeze([...REVIEW_CONTRACT.backendMethodRegistry])

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function resolveReference(reference) {
  if (typeof reference !== 'string' || !reference.startsWith('#/$defs/')) return null
  const name = reference.slice('#/$defs/'.length)
  return Object.prototype.hasOwnProperty.call(REVIEW_CONTRACT.$defs, name)
    ? REVIEW_CONTRACT.$defs[name]
    : null
}

function canonicalValue(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalValue).join(',')}]`
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalValue(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function validateSchema(schema, value, depth = 0) {
  if (!isRecord(schema) || depth > 64) return false
  if (schema.$ref !== undefined) {
    const target = resolveReference(schema.$ref)
    return target !== null && validateSchema(target, value, depth + 1)
  }
  if (Array.isArray(schema.oneOf)) {
    return schema.oneOf.filter((candidate) => validateSchema(candidate, value, depth + 1)).length === 1
  }
  if (Object.prototype.hasOwnProperty.call(schema, 'const') && value !== schema.const) return false
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false
  if (schema.type === 'null') return value === null
  if (schema.type === 'boolean') return typeof value === 'boolean'
  if (schema.type === 'integer') {
    return Number.isSafeInteger(value) &&
      (schema.minimum === undefined || value >= schema.minimum) &&
      (schema.maximum === undefined || value <= schema.maximum)
  }
  if (schema.type === 'string') {
    return typeof value === 'string' &&
      (schema.minLength === undefined || value.length >= schema.minLength) &&
      (schema.maxLength === undefined || value.length <= schema.maxLength) &&
      (schema.pattern === undefined || new RegExp(schema.pattern, 'u').test(value))
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value) ||
        (schema.minItems !== undefined && value.length < schema.minItems) ||
        (schema.maxItems !== undefined && value.length > schema.maxItems)) return false
    if (schema.uniqueItems === true) {
      const identities = value.map(canonicalValue)
      if (new Set(identities).size !== identities.length) return false
    }
    if (Array.isArray(schema['x-uniqueBy'])) {
      for (const keySet of schema['x-uniqueBy']) {
        if (!Array.isArray(keySet) || keySet.length === 0) return false
        const identities = value.map((entry) => isRecord(entry)
          ? canonicalValue(keySet.map((key) => entry[key]))
          : null)
        if (identities.includes(null) || new Set(identities).size !== identities.length) return false
      }
    }
    return schema.items === undefined || value.every((entry) =>
      validateSchema(schema.items, entry, depth + 1))
  }
  if (schema.type === 'object') {
    if (!isRecord(value) || !isRecord(schema.properties) || !Array.isArray(schema.required)) {
      return false
    }
    const keys = Reflect.ownKeys(value)
    if (keys.some((key) => typeof key !== 'string')) return false
    if (schema.additionalProperties === false &&
        keys.some((key) => !Object.prototype.hasOwnProperty.call(schema.properties, key))) {
      return false
    }
    if (schema.required.some((key) => !Object.prototype.hasOwnProperty.call(value, key))) {
      return false
    }
    return keys.every((key) => schema.properties[key] === undefined ||
      validateSchema(schema.properties[key], value[key], depth + 1))
  }
  return false
}

function validator(definitionName) {
  const schema = REVIEW_CONTRACT.$defs[definitionName]
  if (!schema) throw new Error('Paperclip review contract definition is unavailable')
  return Object.freeze((value) => validateSchema(schema, value))
}

const validateSnapshotRecord = validator('SnapshotRecordV1')
const validateVerificationPolicy = validator('VerificationPolicyV1')
const validateVerificationEvidence = validator('VerificationEvidenceV1')
const validateReviewDocument = validator('ReviewDocumentV1')

function contractError() {
  const error = new Error('Paperclip review contract input is invalid')
  error.code = 'PAPERCLIP_REVIEW_CONTRACT_INVALID'
  return error
}

function bindEvidenceSubject(evidence, snapshot) {
  if (!validateVerificationEvidence(evidence) ||
      (snapshot !== null && !validateSnapshotRecord(snapshot))) throw contractError()
  const output = structuredClone(evidence)
  output.subjectSnapshotId = snapshot?.snapshotId ?? null
  output.subjectContentDigest = snapshot?.contentDigest ?? null
  output.subjectWorkspaceRevision = snapshot?.workspaceRevision ?? null
  output.binding = snapshot === null ? 'unbound' : 'bound'
  if (!validateVerificationEvidence(output)) throw contractError()
  return deepFreeze(output)
}

function evaluateVerificationPolicy(policy, evidence) {
  const evaluator = REVIEW_CONTRACT.verificationEvaluator
  if (!validateVerificationPolicy(policy) ||
      !Array.isArray(evidence) ||
      evidence.some((entry) => !validateVerificationEvidence(entry))) {
    return evaluator.fallbackStatus
  }
  for (const requirement of policy.requirements) {
    const qualified = evidence.filter((entry) =>
      entry[evaluator.commandMatchField] === requirement[evaluator.commandMatchField] &&
      entry.producer[evaluator.producerEvidenceField] ===
        requirement[evaluator.producerRequirementField] &&
      entry.binding === evaluator.requiredBinding &&
      entry.result === evaluator.requiredResult)
    if (evaluator.trustedEvidenceCardinality !== 'exactly-one' || qualified.length !== 1) {
      return evaluator.fallbackStatus
    }
  }
  return evaluator.verifiedStatus
}

module.exports = Object.freeze({
  REVIEW_CONTRACT,
  SNAPSHOT_BACKEND_METHODS,
  bindEvidenceSubject,
  evaluateVerificationPolicy,
  validateReviewDocument,
  validateSnapshotRecord,
  validateVerificationEvidence,
  validateVerificationPolicy
})
