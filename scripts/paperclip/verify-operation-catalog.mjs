import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { canonicalSourceLockDigest, validateSourceLock } from './verify-source-lock.mjs'

export const DISABLED_REASON_CODES = Object.freeze([
  'board_chat_disabled',
  'embedded_policy_disabled',
  'not_reachable_from_embedded_ui',
  'runtime_server_plugin_disabled',
  'runtime_ui_plugin_disabled',
  'unsupported_transport_shape'
])

const ROOT_KEYS = Object.freeze([
  'catalogVersion',
  'disabled',
  'operations',
  'protocolVersion',
  'sourceTree'
])
const OPERATION_KEYS = Object.freeze([
  'actorScopes',
  'capabilityMethod',
  'eventSchemaId',
  'idBindings',
  'initialCreditBytes',
  'mainTarget',
  'maxFrameBytes',
  'maxRequestBytes',
  'maxResponseBytes',
  'operationId',
  'requestSchemaId',
  'responseSchemaId',
  'sideEffect',
  'sourceAnchorId',
  'stream',
  'timeoutMs'
])
const TARGET_KEYS = Object.freeze(['method', 'pathTemplate'])
const DISABLED_KEYS = Object.freeze(['sourceAnchorId', 'stableReason', 'surface'])
const CAPABILITY_METHODS = new Set([
  'transport.openByteStream',
  'transport.openTerminal',
  'transport.request',
  'transport.subscribeLive',
  'transport.subscribePlugin'
])
const HTTP_METHODS = new Set(['DELETE', 'GET', 'PATCH', 'POST', 'PUT'])
const SIDE_EFFECTS = new Set(['mutating', 'read_only'])
const STREAMS = new Set(['byte-stream', 'none', 'sse', 'websocket'])
const ACTOR_SCOPES = new Set(['agent', 'board', 'public_health', 'system'])
const SURFACES = new Set(['server-route', 'ui-callsite'])
const ID_PATTERN = /^[a-z0-9][A-Za-z0-9._:/{}-]*$/
const SCHEMA_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*\.v[1-9][0-9]*$/
const BINDING_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/
const MAX_REQUEST_BYTES = 16 * 1024 * 1024
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024
const MAX_FRAME_BYTES = 4 * 1024 * 1024
const MAX_TIMEOUT_MS = 120_000
const MAX_INITIAL_CREDIT_BYTES = 16 * 1024 * 1024
const LOCKED_AUTHORITY_PATCH_BASENAMES = Object.freeze([
  '0001-embedded-policy.patch',
  '0002-embedded-guard.patch',
  '0003-ui-embed-entry.patch',
  '0004-ui-host-adapters.patch',
  '0005-board-chat-policy.patch',
  '0006-executable-plugin-policy.patch',
  '0007-no-auto-workspace-triggers.patch',
  '0008-skill-import-copy.patch',
  '1001-locked-operation-transport.patch'
])
const ACTIVE_RELEASE_PATCH_BASENAMES = Object.freeze([
  ...LOCKED_AUTHORITY_PATCH_BASENAMES,
  '1002-world-lifecycle-adapter.patch',
  '1003-world-router-isolation.patch',
  '1004-embedded-workspace-ui.patch',
  '1005-workspace-route-isolation.patch',
  '1006-literal-operation-callsites.patch',
  '1007-embedded-managed-cli-engine-policy.patch',
  '1008-verified-cli-executable-authority.patch',
  '1009-managed-workspace-session-continuity.patch',
  '1010-held-cli-spawn-custody.patch',
  '1011-held-cli-environment-probe-custody.patch',
  '1012-held-cli-custody-basename.patch',
  '1013-upstream-app-restore.patch',
  '1014-trusted-bootstrap-context.patch',
  '1015-embedded-api-adapter.patch',
  '1016-embedded-query-semantics.patch',
  '1017-embedded-capability-profile.patch',
  '1018-embedded-first-use.patch',
  '1019-embedded-core-i18n.patch',
  '1020-embedded-theme-bridge.patch',
  '1021-embedded-issues-core-closure.patch',
  '1022-embedded-issues-operation-authority.patch',
  '1023-embedded-core-views-closure.patch',
  '1024-core-remediation.patch',
  '1025-embedded-surface-remediation.patch',
  '1026-embedded-locale-fallback.patch',
  '1027-embedded-issue-dialog-close.patch',
  '1028-embedded-claude-strict-tool-surface.patch',
  '1029-embedded-core-ux-polish.patch',
  '1030-embedded-production-core.patch',
  '1031-embedded-core-visual-system.patch',
  '1032-embedded-dual-mode-shell.patch',
  '1033-embedded-native-professional-mode.patch',
  '1034-professional-ui-locale-bootstrap.patch',
  '1035-embedded-simple-mode-hardening.patch',
  '1036-embedded-simple-mode-isolation.patch',
  '1037-embedded-simple-mode-visual-system-v4.patch',
  '1038-embedded-simple-mode-visual-system-v5.patch',
  '1039-embedded-simple-dashboard-i18n-v6.patch'
])
const EPOCH_TWENTY_TWO_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -11)
)
const EPOCH_TWENTY_THREE_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -10)
)
const EPOCH_TWENTY_FOUR_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -8)
)
const EPOCH_TWENTY_FIVE_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -7)
)
const EPOCH_TWENTY_SIX_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -6)
)
const EPOCH_TWENTY_SEVEN_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -3)
)
const EPOCH_TWENTY_EIGHT_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -2)
)
const EPOCH_TWENTY_NINE_RELEASE_PATCH_BASENAMES = Object.freeze(
  ACTIVE_RELEASE_PATCH_BASENAMES.slice(0, -1)
)
const ACTIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const REGISTRY_ROOT_KEYS = Object.freeze([
  'catalogVersion',
  'definitions',
  'dialect',
  'protocolVersion',
  'schemaVersion',
  'sourceTree'
])
const REGISTRY_DIALECT = 'https://json-schema.org/draft/2020-12/schema'
const MAX_SCHEMA_DEPTH = 32
const MAX_SCHEMA_PROPERTIES = 256

function operationCatalogError(code, message, details = undefined) {
  const error = new Error(message)
  error.code = code
  if (details !== undefined) error.details = details
  return error
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
      .map((key) => [key, stableValue(value[key])])
  )
}

function canonicalJson(value) {
  return `${JSON.stringify(stableValue(value))}\n`
}

export function canonicalCatalogDigest(catalog) {
  return sha256(canonicalJson(catalog))
}

export function canonicalRegistryDigest(registry) {
  return sha256(canonicalJson(registry))
}

function assertExactKeys(value, expectedKeys, label) {
  if (!isPlainObject(value)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label} must be an object`)
  }
  const actualKeys = Object.keys(value).sort()
  const expected = [...expectedKeys].sort()
  if (
    actualKeys.length !== expected.length ||
    actualKeys.some((key, index) => key !== expected[index])
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label} keys must be exactly ${expected.join(',')}`,
      { actualKeys }
    )
  }
}

function assertIntegerInRange(value, minimum, maximum, label) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label} must be an integer in ${minimum}..${maximum}`
    )
  }
}

function assertClosedStringArray(value, allowed, label, { allowEmpty = false } = {}) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label} must be a non-empty array`)
  }
  const seen = new Set()
  for (const entry of value) {
    if (typeof entry !== 'string' || !allowed(entry) || seen.has(entry)) {
      throw operationCatalogError(
        'INVALID_OPERATION_CATALOG',
        `${label} contains an invalid or duplicate value`
      )
    }
    seen.add(entry)
  }
}

function assertSchemaId(value, label, { nullable = false } = {}) {
  if (nullable && value === null) return
  if (typeof value !== 'string' || !SCHEMA_ID_PATTERN.test(value)) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label} must be an exact versioned schema id`
    )
  }
}

function placeholders(pathTemplate) {
  return [...pathTemplate.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((match) => match[1])
}

function assertPathTemplate(value, label) {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.length > 512 ||
    value.includes('://') ||
    value.includes('?') ||
    value.includes('#') ||
    value.includes('*') ||
    value.includes('//') ||
    value.split('/').includes('..') ||
    /%(?:2f|5c|2e)/i.test(value) ||
    /\{[^}]*[^A-Za-z0-9}][^}]*\}/.test(value)
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label} must be a fixed path template`
    )
  }
}

function validateOperation(operation, index) {
  const label = `operations[${index}]`
  assertExactKeys(operation, OPERATION_KEYS, label)
  if (typeof operation.operationId !== 'string' || !ID_PATTERN.test(operation.operationId)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.operationId is invalid`)
  }
  if (!CAPABILITY_METHODS.has(operation.capabilityMethod)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.capabilityMethod is invalid`)
  }
  assertSchemaId(operation.requestSchemaId, `${label}.requestSchemaId`)
  assertSchemaId(operation.responseSchemaId, `${label}.responseSchemaId`, { nullable: true })
  assertSchemaId(operation.eventSchemaId, `${label}.eventSchemaId`, { nullable: true })
  assertExactKeys(operation.mainTarget, TARGET_KEYS, `${label}.mainTarget`)
  if (!HTTP_METHODS.has(operation.mainTarget.method)) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label}.mainTarget.method is invalid`
    )
  }
  assertPathTemplate(operation.mainTarget.pathTemplate, `${label}.mainTarget.pathTemplate`)
  assertClosedStringArray(
    operation.idBindings,
    (entry) => BINDING_PATTERN.test(entry),
    `${label}.idBindings`,
    { allowEmpty: true }
  )
  const targetPlaceholders = placeholders(operation.mainTarget.pathTemplate)
  for (const placeholder of targetPlaceholders) {
    if (!operation.idBindings.includes(placeholder)) {
      throw operationCatalogError(
        'INVALID_OPERATION_CATALOG',
        `${label}.idBindings is missing path placeholder ${placeholder}`
      )
    }
  }
  assertClosedStringArray(
    operation.actorScopes,
    (entry) => ACTOR_SCOPES.has(entry),
    `${label}.actorScopes`
  )
  if (!SIDE_EFFECTS.has(operation.sideEffect)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.sideEffect is invalid`)
  }
  if (!STREAMS.has(operation.stream)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.stream is invalid`)
  }
  const expectedStream = new Map([
    ['transport.openByteStream', 'byte-stream'],
    ['transport.openTerminal', 'websocket'],
    ['transport.request', 'none'],
    ['transport.subscribeLive', 'websocket'],
    ['transport.subscribePlugin', 'sse']
  ]).get(operation.capabilityMethod)
  if (operation.stream !== expectedStream) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label}.stream does not match capabilityMethod`
    )
  }
  assertIntegerInRange(operation.maxRequestBytes, 1, MAX_REQUEST_BYTES, `${label}.maxRequestBytes`)
  assertIntegerInRange(
    operation.maxResponseBytes,
    1,
    MAX_RESPONSE_BYTES,
    `${label}.maxResponseBytes`
  )
  assertIntegerInRange(operation.maxFrameBytes, 0, MAX_FRAME_BYTES, `${label}.maxFrameBytes`)
  assertIntegerInRange(operation.timeoutMs, 1, MAX_TIMEOUT_MS, `${label}.timeoutMs`)
  assertIntegerInRange(
    operation.initialCreditBytes,
    0,
    MAX_INITIAL_CREDIT_BYTES,
    `${label}.initialCreditBytes`
  )
  if (operation.capabilityMethod === 'transport.request') {
    if (
      operation.maxFrameBytes !== 0 ||
      operation.initialCreditBytes !== 0 ||
      operation.eventSchemaId !== null
    ) {
      throw operationCatalogError(
        'INVALID_OPERATION_CATALOG',
        `${label} request stream fields must be zero/null`
      )
    }
  } else if (
    operation.maxFrameBytes < 1 ||
    operation.initialCreditBytes < 1 ||
    operation.eventSchemaId === null
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      `${label} streaming fields must be bounded and versioned`
    )
  }
  if (typeof operation.sourceAnchorId !== 'string' || !ID_PATTERN.test(operation.sourceAnchorId)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.sourceAnchorId is invalid`)
  }
}

function validateDisabled(disabled, index) {
  const label = `disabled[${index}]`
  assertExactKeys(disabled, DISABLED_KEYS, label)
  if (typeof disabled.sourceAnchorId !== 'string' || !ID_PATTERN.test(disabled.sourceAnchorId)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.sourceAnchorId is invalid`)
  }
  if (!SURFACES.has(disabled.surface)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.surface is invalid`)
  }
  if (!DISABLED_REASON_CODES.includes(disabled.stableReason)) {
    throw operationCatalogError('INVALID_OPERATION_CATALOG', `${label}.stableReason is invalid`)
  }
}

function coverageEntryKey(entry) {
  return `${entry.capabilityMethod}\0${entry.method}\0${entry.pathTemplate}`
}

function normalizeCoverage(coverage) {
  if (
    !isPlainObject(coverage) ||
    !Array.isArray(coverage.uiCallsites) ||
    !Array.isArray(coverage.serverRoutes)
  ) {
    throw operationCatalogError(
      'OPERATION_COVERAGE_MISMATCH',
      'coverage must contain UI callsites and server routes'
    )
  }
  if (coverage.uiCallsites.length === 0 || coverage.serverRoutes.length === 0) {
    throw operationCatalogError(
      'OPERATION_COVERAGE_MISMATCH',
      'coverage collection must not be empty'
    )
  }
  const normalizeEntries = (entries, surface) => {
    const byAnchor = new Map()
    for (const entry of entries) {
      if (
        !isPlainObject(entry) ||
        typeof entry.sourceAnchorId !== 'string' ||
        !CAPABILITY_METHODS.has(entry.capabilityMethod) ||
        !HTTP_METHODS.has(entry.method) ||
        typeof entry.pathTemplate !== 'string'
      ) {
        throw operationCatalogError(
          'OPERATION_COVERAGE_MISMATCH',
          `${surface} has an invalid coverage entry`
        )
      }
      if (byAnchor.has(entry.sourceAnchorId)) {
        throw operationCatalogError(
          'OPERATION_COVERAGE_MISMATCH',
          `${surface} has a duplicate source anchor`
        )
      }
      byAnchor.set(entry.sourceAnchorId, {
        capabilityMethod: entry.capabilityMethod,
        method: entry.method,
        pathTemplate: entry.pathTemplate,
        sourceAnchorId: entry.sourceAnchorId
      })
    }
    return byAnchor
  }
  return {
    server: normalizeEntries(coverage.serverRoutes, 'server-route'),
    ui: normalizeEntries(coverage.uiCallsites, 'ui-callsite')
  }
}

function validateCoverage(catalog, coverage) {
  const normalized = normalizeCoverage(coverage)
  const operationsByAnchor = new Map()
  const operationIds = new Set()
  for (const operation of catalog.operations) {
    if (
      operationIds.has(operation.operationId) ||
      operationsByAnchor.has(operation.sourceAnchorId)
    ) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        'operation IDs and source anchors must be unique'
      )
    }
    operationIds.add(operation.operationId)
    operationsByAnchor.set(operation.sourceAnchorId, operation)
  }

  const disabledBySurfaceAnchor = new Map()
  for (const disabled of catalog.disabled) {
    const key = `${disabled.surface}\0${disabled.sourceAnchorId}`
    if (disabledBySurfaceAnchor.has(key)) {
      throw operationCatalogError('OPERATION_COVERAGE_MISMATCH', 'disabled records must be unique')
    }
    disabledBySurfaceAnchor.set(key, disabled)
  }

  for (const [anchor, operation] of operationsByAnchor) {
    const ui = normalized.ui.get(anchor)
    const server = normalized.server.get(anchor)
    if (!ui || !server) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        `operation ${operation.operationId} is orphaned`
      )
    }
    const expected = `${operation.capabilityMethod}\0${operation.mainTarget.method}\0${operation.mainTarget.pathTemplate}`
    if (coverageEntryKey(ui) !== expected || coverageEntryKey(server) !== expected) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        `operation ${operation.operationId} target drift`
      )
    }
    if (
      disabledBySurfaceAnchor.has(`ui-callsite\0${anchor}`) ||
      disabledBySurfaceAnchor.has(`server-route\0${anchor}`)
    ) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        `operation ${operation.operationId} is also disabled`
      )
    }
  }

  for (const [anchor] of normalized.ui) {
    if (!operationsByAnchor.has(anchor) && !disabledBySurfaceAnchor.has(`ui-callsite\0${anchor}`)) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        `UI callsite ${anchor} is not covered`
      )
    }
  }
  for (const [anchor] of normalized.server) {
    if (
      !operationsByAnchor.has(anchor) &&
      !disabledBySurfaceAnchor.has(`server-route\0${anchor}`)
    ) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        `server route ${anchor} is not covered`
      )
    }
  }
  for (const [key, disabled] of disabledBySurfaceAnchor) {
    const entries = disabled.surface === 'ui-callsite' ? normalized.ui : normalized.server
    if (!entries.has(disabled.sourceAnchorId) || operationsByAnchor.has(disabled.sourceAnchorId)) {
      throw operationCatalogError(
        'OPERATION_COVERAGE_MISMATCH',
        `disabled record ${key} is orphaned or conflicts`
      )
    }
  }

  return {
    disabledCount: disabledBySurfaceAnchor.size,
    operationCount: operationsByAnchor.size,
    coverageEvidenceDigest: sha256(
      canonicalJson({
        serverRoutes: [...normalized.server.values()].sort(compareCoverageEntry),
        uiCallsites: [...normalized.ui.values()].sort(compareCoverageEntry)
      })
    )
  }
}

export function validateOperationCatalog(catalog, options = {}) {
  assertExactKeys(catalog, ROOT_KEYS, 'catalog')
  assertIntegerInRange(catalog.catalogVersion, 1, 1_000_000, 'catalogVersion')
  assertIntegerInRange(catalog.protocolVersion, 1, 1_000_000, 'protocolVersion')
  if (
    options.expectedProtocolVersion !== undefined &&
    catalog.protocolVersion !== options.expectedProtocolVersion
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      'protocolVersion does not match the locked protocol'
    )
  }
  if (typeof catalog.sourceTree !== 'string' || !/^[0-9a-f]{40}$/.test(catalog.sourceTree)) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      'sourceTree must be an exact Git tree id'
    )
  }
  if (
    options.expectedSourceTree !== undefined &&
    catalog.sourceTree !== options.expectedSourceTree
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      'sourceTree does not match the locked source'
    )
  }
  if (!Array.isArray(catalog.operations) || !Array.isArray(catalog.disabled)) {
    throw operationCatalogError(
      'INVALID_OPERATION_CATALOG',
      'operations and disabled must be arrays'
    )
  }
  catalog.operations.forEach(validateOperation)
  catalog.disabled.forEach(validateDisabled)

  const coverageResult = options.coverage
    ? validateCoverage(catalog, options.coverage)
    : {
        coverageEvidenceDigest: null,
        disabledCount: catalog.disabled.length,
        operationCount: catalog.operations.length
      }
  return {
    ...coverageResult,
    canonicalDigest: canonicalCatalogDigest(catalog),
    catalogVersion: catalog.catalogVersion,
    protocolVersion: catalog.protocolVersion,
    sourceTree: catalog.sourceTree
  }
}

function compareCoverageEntry(left, right) {
  const a = `${left.sourceAnchorId}\0${left.capabilityMethod}\0${left.method}\0${left.pathTemplate}`
  const b = `${right.sourceAnchorId}\0${right.capabilityMethod}\0${right.method}\0${right.pathTemplate}`
  return a < b ? -1 : a > b ? 1 : 0
}

function listProductionSourceFiles(root) {
  const files = []
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'storybook') continue
        visit(target)
        continue
      }
      if (!entry.isFile() || !/\.(?:ts|tsx)$/.test(entry.name)) continue
      if (/\.(?:test|spec|stories)\.(?:ts|tsx)$/.test(entry.name)) continue
      files.push(target)
    }
  }
  if (fs.existsSync(root)) visit(root)
  return files.sort()
}

function loadRelevantSources(sourceRoot) {
  const sources = new Map()
  for (const subtree of ['ui/src', 'server/src']) {
    for (const absolutePath of listProductionSourceFiles(path.join(sourceRoot, subtree))) {
      const relativePath = path.relative(sourceRoot, absolutePath).split(path.sep).join('/')
      sources.set(relativePath, fs.readFileSync(absolutePath, 'utf8'))
    }
  }
  return sources
}

function parseUnifiedPatch(patchText) {
  const lines = patchText.split('\n')
  const files = []
  let current = null
  let hunk = null
  const normalizePatchPath = (value) => {
    if (value === '/dev/null') return value
    return value.startsWith('a/') || value.startsWith('b/') ? value.slice(2) : value
  }
  const createFilePatch = (oldPath = '', newPath = '') => ({
    oldPath,
    newPath,
    hunks: [],
    deleted: false,
    added: false,
    headerComplete: false
  })
  for (const line of lines) {
    const diffMatch = line.match(/^diff --git a\/(.+) b\/(.+)$/)
    if (diffMatch) {
      current = createFilePatch(diffMatch[1], diffMatch[2])
      files.push(current)
      hunk = null
      continue
    }
    const oldHeader = line.match(/^--- (\S+)/)
    if (oldHeader) {
      if (current === null || current.headerComplete || current.hunks.length > 0) {
        current = createFilePatch()
        files.push(current)
      }
      current.oldPath = normalizePatchPath(oldHeader[1])
      current.added = oldHeader[1] === '/dev/null'
      hunk = null
      continue
    }
    const newHeader = line.match(/^\+\+\+ (\S+)/)
    if (newHeader && current !== null) {
      current.newPath = normalizePatchPath(newHeader[1])
      current.deleted = newHeader[1] === '/dev/null'
      current.headerComplete = true
      hunk = null
      continue
    }
    if (!current || !current.headerComplete) continue
    const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
    if (hunkMatch) {
      hunk = {
        oldStart: Number(hunkMatch[1]),
        oldCount: Number(hunkMatch[2] ?? 1),
        newStart: Number(hunkMatch[3]),
        newCount: Number(hunkMatch[4] ?? 1),
        lines: []
      }
      current.hunks.push(hunk)
      continue
    }
    if (hunk && (/^[ +-]/.test(line) || line === '\\ No newline at end of file')) {
      hunk.lines.push(line)
    }
  }
  return files.map((filePatch) => {
    const normalized = { ...filePatch }
    delete normalized.headerComplete
    return normalized
  })
}

function applyFileHunks(original, filePatch, patchName) {
  const hadTrailingNewline = original.endsWith('\n')
  const originalLines = original.split('\n')
  if (hadTrailingNewline) originalLines.pop()
  const output = []
  let cursor = 0
  for (const hunk of filePatch.hunks) {
    const declaredTarget = Math.max(0, hunk.oldStart - 1)
    const oldHunkLines = hunk.lines
      .filter((line) => line !== '\\ No newline at end of file' && line[0] !== '+')
      .map((line) => line.slice(1))
    let target = declaredTarget
    const matchesAt = (index) =>
      index >= cursor &&
      index + oldHunkLines.length <= originalLines.length &&
      oldHunkLines.every((line, offset) => originalLines[index + offset] === line)
    if (oldHunkLines.length > 0 && !matchesAt(target)) {
      const candidates = []
      for (let index = cursor; index <= originalLines.length - oldHunkLines.length; index += 1) {
        if (matchesAt(index)) candidates.push(index)
      }
      if (candidates.length !== 1) {
        throw operationCatalogError(
          'PATCH_REPLAY_FAILED',
          `${patchName} old-side context is not uniquely bound in ${filePatch.newPath}`
        )
      }
      target = candidates[0]
    }
    if (target < cursor) {
      throw operationCatalogError(
        'PATCH_REPLAY_FAILED',
        `${patchName} has overlapping hunks for ${filePatch.newPath}`
      )
    }
    output.push(...originalLines.slice(cursor, target))
    cursor = target
    let removed = 0
    let added = 0
    for (const patchLine of hunk.lines) {
      if (patchLine === '\\ No newline at end of file') continue
      const marker = patchLine[0]
      const content = patchLine.slice(1)
      if (marker === ' ') {
        if (originalLines[cursor] !== content) {
          throw operationCatalogError(
            'PATCH_REPLAY_FAILED',
            `${patchName} context drift in ${filePatch.newPath}`
          )
        }
        output.push(content)
        cursor += 1
        removed += 1
        added += 1
      } else if (marker === '-') {
        if (originalLines[cursor] !== content) {
          throw operationCatalogError(
            'PATCH_REPLAY_FAILED',
            `${patchName} removal drift in ${filePatch.newPath}`
          )
        }
        cursor += 1
        removed += 1
      } else if (marker === '+') {
        output.push(content)
        added += 1
      }
    }
    if (removed !== hunk.oldCount || added !== hunk.newCount) {
      throw operationCatalogError(
        'PATCH_REPLAY_FAILED',
        `${patchName} hunk count drift in ${filePatch.newPath}`
      )
    }
  }
  output.push(...originalLines.slice(cursor))
  return `${output.join('\n')}${hadTrailingNewline || filePatch.added ? '\n' : ''}`
}

function applyRelevantPatch(sources, patchPath) {
  const patchName = path.basename(patchPath)
  const patchText = fs.readFileSync(patchPath, 'utf8')
  for (const filePatch of parseUnifiedPatch(patchText)) {
    const relevantPath = filePatch.deleted ? filePatch.oldPath : filePatch.newPath
    if (!/^(?:ui|server)\/src\//.test(relevantPath) || !/\.(?:ts|tsx)$/.test(relevantPath)) continue
    if (filePatch.deleted) {
      if (!sources.has(filePatch.oldPath)) {
        throw operationCatalogError(
          'PATCH_REPLAY_FAILED',
          `${patchName} deletes missing ${filePatch.oldPath}`
        )
      }
      sources.delete(filePatch.oldPath)
      continue
    }
    const original = filePatch.added ? '' : sources.get(filePatch.oldPath)
    if (original === undefined) {
      throw operationCatalogError(
        'PATCH_REPLAY_FAILED',
        `${patchName} changes missing ${filePatch.oldPath}`
      )
    }
    sources.set(filePatch.newPath, applyFileHunks(original, filePatch, patchName))
    if (filePatch.oldPath !== filePatch.newPath) sources.delete(filePatch.oldPath)
  }
}

function validatePatchPrefix(patchPaths) {
  if (
    !Array.isArray(patchPaths) ||
    patchPaths.length === 0 ||
    patchPaths.length > ACTIVE_RELEASE_PATCH_BASENAMES.length
  ) {
    throw operationCatalogError('PATCH_REPLAY_FAILED', 'candidate patch prefix must not be empty')
  }
  patchPaths.forEach((patchPath, index) => {
    const expected = ACTIVE_RELEASE_PATCH_BASENAMES[index]
    if (path.basename(patchPath) !== expected || !fs.statSync(patchPath).isFile()) {
      throw operationCatalogError(
        'PATCH_REPLAY_FAILED',
        `patch prefix is not contiguous at ${expected}`
      )
    }
  })
}

function validateAnchorManifest(anchorManifestPath, sourceRoot) {
  const manifest = JSON.parse(fs.readFileSync(anchorManifestPath, 'utf8'))
  if (
    !isPlainObject(manifest) ||
    manifest.schemaVersion !== 1 ||
    !isPlainObject(manifest.source) ||
    typeof manifest.source.tree !== 'string' ||
    !Array.isArray(manifest.anchors)
  ) {
    throw operationCatalogError('INVALID_ANCHOR_MANIFEST', 'anchor manifest schema is invalid')
  }
  for (const anchor of manifest.anchors) {
    const target = path.join(sourceRoot, ...String(anchor.path).split('/'))
    const bytes = fs.readFileSync(target)
    if (sha256(bytes) !== anchor.sha256) {
      throw operationCatalogError('INVALID_ANCHOR_MANIFEST', `anchor digest drift for ${anchor.id}`)
    }
    if (
      anchor.marker?.kind !== 'literal' ||
      !bytes.toString('utf8').includes(anchor.marker.value)
    ) {
      throw operationCatalogError('INVALID_ANCHOR_MANIFEST', `anchor marker drift for ${anchor.id}`)
    }
  }
  return manifest
}

function expressionName(expression, sourceFile) {
  if (ts.isIdentifier(expression)) return expression.text
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text
  if (ts.isElementAccessExpression(expression) && expression.argumentExpression) {
    return expressionName(expression.argumentExpression, sourceFile)
  }
  const text = expression
    .getText(sourceFile)
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .pop()
  return text || 'value'
}

function collectInitializers(sourceFile, seeded = undefined) {
  const initializers = new Map(seeded)
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      initializers.set(node.name.text, node.initializer)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return initializers
}

function collectFunctions(sourceFile) {
  const functions = new Map()
  const collectReturns = (body) => {
    if (!body) return []
    if (!ts.isBlock(body)) return [body]
    const returns = []
    const visit = (node) => {
      if (node !== body && (ts.isFunctionLike(node) || ts.isClassLike(node))) return
      if (ts.isReturnStatement(node) && node.expression) returns.push(node.expression)
      ts.forEachChild(node, visit)
    }
    visit(body)
    return returns
  }
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      functions.set(node.name.text, {
        parameters: node.parameters,
        returns: collectReturns(node.body)
      })
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      functions.set(node.name.text, {
        parameters: node.initializer.parameters,
        returns: collectReturns(node.initializer.body)
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return functions
}

function uniqueStrings(values) {
  return [...new Set(values.filter((value) => typeof value === 'string'))]
}

function renderExpressionVariants(
  expression,
  sourceFile,
  initializers,
  functions,
  state = { functions: new Set(), identifiers: new Set() }
) {
  if (!expression) return []
  if (ts.isStringLiteralLike(expression) || ts.isNoSubstitutionTemplateLiteral(expression))
    return [expression.text]
  if (ts.isTemplateExpression(expression)) {
    let values = [expression.head.text]
    for (const span of expression.templateSpans) {
      const rendered = renderExpressionVariants(
        span.expression,
        sourceFile,
        initializers,
        functions,
        state
      )
      const spanValues =
        rendered.length > 0 ? rendered : [`{${expressionName(span.expression, sourceFile)}}`]
      values = values.flatMap((prefix) =>
        spanValues.map((value) => `${prefix}${value}${span.literal.text}`)
      )
    }
    return uniqueStrings(values)
  }
  if (
    ts.isBinaryExpression(expression) &&
    expression.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = renderExpressionVariants(
      expression.left,
      sourceFile,
      initializers,
      functions,
      state
    )
    const right = renderExpressionVariants(
      expression.right,
      sourceFile,
      initializers,
      functions,
      state
    )
    return uniqueStrings(left.flatMap((a) => right.map((b) => `${a}${b}`)))
  }
  if (ts.isParenthesizedExpression(expression)) {
    return renderExpressionVariants(
      expression.expression,
      sourceFile,
      initializers,
      functions,
      state
    )
  }
  if (ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression)) {
    return renderExpressionVariants(
      expression.expression,
      sourceFile,
      initializers,
      functions,
      state
    )
  }
  if (ts.isIdentifier(expression)) {
    if (state.identifiers.has(expression.text)) return [`{${expression.text}}`]
    const initializer = initializers.get(expression.text)
    if (typeof initializer === 'string') return [initializer]
    if (!initializer) return [`{${expression.text}}`]
    return renderExpressionVariants(initializer, sourceFile, initializers, functions, {
      ...state,
      identifiers: new Set([...state.identifiers, expression.text])
    })
  }
  if (ts.isCallExpression(expression)) {
    const callee = expression.expression.getText(sourceFile)
    if (
      ts.isPropertyAccessExpression(expression.expression) &&
      expression.expression.name.text === 'join' &&
      ts.isArrayLiteralExpression(expression.expression.expression) &&
      (expression.arguments.length === 0 ||
        (ts.isStringLiteralLike(expression.arguments[0]) && expression.arguments[0].text === ''))
    ) {
      let values = ['']
      for (const element of expression.expression.expression.elements) {
        const rendered = renderExpressionVariants(
          element,
          sourceFile,
          initializers,
          functions,
          state
        )
        if (rendered.length === 0) return []
        values = values.flatMap((prefix) => rendered.map((value) => `${prefix}${value}`))
      }
      return uniqueStrings(values)
    }
    if (
      callee === 'encodeURIComponent' ||
      callee.endsWith('buildSameOriginWebSocketUrl') ||
      callee.endsWith('appendTerminalQuery')
    ) {
      if (callee === 'encodeURIComponent') {
        const rendered = renderExpressionVariants(
          expression.arguments[0],
          sourceFile,
          initializers,
          functions,
          state
        )
        return rendered.length > 0
          ? rendered
          : [`{${expressionName(expression.arguments[0], sourceFile)}}`]
      }
      return renderExpressionVariants(
        expression.arguments[0],
        sourceFile,
        initializers,
        functions,
        state
      )
    }
    if (ts.isIdentifier(expression.expression)) {
      const functionName = expression.expression.text
      const helper = functions.get(functionName)
      if (helper && !state.functions.has(functionName)) {
        const scopedInitializers = new Map(initializers)
        helper.parameters.forEach((parameter, index) => {
          if (!ts.isIdentifier(parameter.name)) return
          const argument = expression.arguments[index]
          scopedInitializers.set(
            parameter.name.text,
            argument ?? parameter.initializer ?? `{${parameter.name.text}}`
          )
        })
        const nestedState = {
          functions: new Set([...state.functions, functionName]),
          identifiers: new Set()
        }
        return uniqueStrings(
          helper.returns.flatMap((returned) =>
            renderExpressionVariants(
              returned,
              sourceFile,
              scopedInitializers,
              functions,
              nestedState
            )
          )
        )
      }
    }
    if (expression.arguments[0]) {
      const rendered = renderExpressionVariants(
        expression.arguments[0],
        sourceFile,
        initializers,
        functions,
        state
      )
      const paths = rendered.filter((value) => value.startsWith('/'))
      if (paths.length > 0) return uniqueStrings(paths)
    }
  }
  if (ts.isConditionalExpression(expression)) {
    return uniqueStrings([
      ...renderExpressionVariants(expression.whenTrue, sourceFile, initializers, functions, state),
      ...renderExpressionVariants(expression.whenFalse, sourceFile, initializers, functions, state)
    ])
  }
  if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
    return [`{${expressionName(expression, sourceFile)}}`]
  }
  return []
}

function collectImportedLiteralInitializers(sources, relativePath, sourceFile) {
  const imported = new Map()
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue
    if (
      !statement.importClause?.namedBindings ||
      !ts.isNamedImports(statement.importClause.namedBindings)
    )
      continue
    const moduleName = statement.moduleSpecifier.text
    if (!moduleName.startsWith('.')) continue
    const targetPath = path.posix.normalize(
      path.posix.join(path.posix.dirname(relativePath), moduleName.replace(/\.js$/, '.ts'))
    )
    const targetSource = sources.get(targetPath)
    if (!targetSource) continue
    const targetFile = ts.createSourceFile(
      targetPath,
      targetSource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    )
    const targetInitializers = collectInitializers(targetFile)
    const targetFunctions = collectFunctions(targetFile)
    for (const element of statement.importClause.namedBindings.elements) {
      const exportedName = (element.propertyName ?? element.name).text
      const initializer = targetInitializers.get(exportedName)
      if (!initializer) continue
      const values = renderExpressionVariants(
        initializer,
        targetFile,
        targetInitializers,
        targetFunctions
      )
      if (values.length === 1) imported.set(element.name.text, values[0])
    }
  }
  return imported
}

function normalizePathTemplate(rawPath) {
  if (typeof rawPath !== 'string') return null
  let value = rawPath.trim()
  value = value.replace(/^wss?:\/\/[^/]+/i, '').replace(/^https?:\/\/[^/]+/i, '')
  const queryIndex = value.search(/[?#&]/)
  if (queryIndex >= 0) value = value.slice(0, queryIndex)
  if (value.startsWith('/api/')) value = value.slice(4)
  else if (value === '/api') value = '/'
  value = value.replace(/:([A-Za-z][A-Za-z0-9]*)/g, '{$1}')
  value = value.replace(/\{encodeURIComponent\}/g, '{id}')
  value = value.replace(/\{[^}]+\}/g, (placeholder) => {
    const name = placeholder.slice(1, -1).replace(/[^A-Za-z0-9]/g, '')
    return `{${name || 'id'}}`
  })
  // Template expressions such as `${query ? `?q=${query}` : ""}` are
  // represented by renderExpression as a trailing placeholder. They are not
  // path authority and must not become an operation id binding. Real path
  // placeholders are slash-delimited, so only discard an adjacent suffix.
  while (/(?<!\/)\{[^}]+\}$/.test(value)) {
    value = value.replace(/(?<!\/)\{[^}]+\}$/, '')
  }
  if (!value.startsWith('/') || value.includes('*')) return null
  return value.replace(/\/$/, '') || '/'
}

function joinPathTemplates(prefix, routePath) {
  const normalizedPrefix = normalizePathTemplate(prefix)
  const normalizedRoute = normalizePathTemplate(routePath)
  if (!normalizedPrefix || !normalizedRoute) return null
  if (normalizedPrefix === '/') return normalizedRoute
  if (normalizedRoute === '/') return normalizedPrefix
  return `${normalizedPrefix}${normalizedRoute}`
}

function semanticAnchor(capabilityMethod, method, pathTemplate) {
  const prefix = new Map([
    ['transport.openByteStream', 'byte-stream'],
    ['transport.openTerminal', 'terminal-ws'],
    ['transport.request', 'http'],
    ['transport.subscribeLive', 'live-ws'],
    ['transport.subscribePlugin', 'plugin-sse']
  ]).get(capabilityMethod)
  return `${prefix}:${method.toLowerCase()}:${pathTemplate}`
}

function unsupportedAnchor(surface, relativePath, node, sourceFile) {
  const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  return `${surface}:unsupported:${sha256(`${relativePath}:${line}:${node.getText(sourceFile)}`).slice(0, 24)}`
}

function addCoverageEntry(entries, entry) {
  const existing = entries.get(entry.sourceAnchorId)
  if (existing) {
    if (coverageEntryKey(existing) !== coverageEntryKey(entry)) {
      throw operationCatalogError(
        'OPERATION_COLLECTION_FAILED',
        `source anchor collision at ${entry.sourceAnchorId}`
      )
    }
    return
  }
  entries.set(entry.sourceAnchorId, entry)
}

function createCoverageEntry(capabilityMethod, method, rawPath, fallbackAnchor) {
  const pathTemplate = normalizePathTemplate(rawPath)
  if (!pathTemplate) {
    return {
      capabilityMethod,
      method,
      pathTemplate: '/unsupported-transport-shape',
      sourceAnchorId: fallbackAnchor
    }
  }
  return {
    capabilityMethod,
    method,
    pathTemplate,
    sourceAnchorId: semanticAnchor(capabilityMethod, method, pathTemplate)
  }
}

function fetchMethod(node, sourceFile, initializers) {
  let options = node.arguments[1]
  if (options && ts.isIdentifier(options)) options = initializers.get(options.text)
  if (!options || !ts.isObjectLiteralExpression(options)) return 'GET'
  const property = options.properties.find(
    (entry) =>
      ts.isPropertyAssignment(entry) &&
      ((ts.isIdentifier(entry.name) && entry.name.text === 'method') ||
        (ts.isStringLiteralLike(entry.name) && entry.name.text === 'method'))
  )
  if (!property || !ts.isPropertyAssignment(property)) return 'GET'
  if (!ts.isStringLiteralLike(property.initializer)) return null
  const method = property.initializer.text.toUpperCase()
  return HTTP_METHODS.has(method) ? method : null
}

function collectUiRequestCallsites(sources, entries) {
  const apiMethods = new Map([
    ['delete', 'DELETE'],
    ['deleteWithBody', 'DELETE'],
    ['get', 'GET'],
    ['patch', 'PATCH'],
    ['post', 'POST'],
    ['postForm', 'POST'],
    ['put', 'PUT']
  ])
  for (const [relativePath, source] of sources) {
    if (!relativePath.startsWith('ui/src/api/') || !/\.(?:ts|tsx)$/.test(relativePath)) continue
    const sourceFile = ts.createSourceFile(
      relativePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    )
    const initializers = collectInitializers(
      sourceFile,
      collectImportedLiteralInitializers(sources, relativePath, sourceFile)
    )
    const functions = collectFunctions(sourceFile)
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'api' &&
        apiMethods.has(node.expression.name.text)
      ) {
        const method = apiMethods.get(node.expression.name.text)
        const rendered = renderExpressionVariants(
          node.arguments[0],
          sourceFile,
          initializers,
          functions
        )
        const variants = rendered.length > 0 ? rendered : [null]
        for (const rawPath of variants) {
          addCoverageEntry(
            entries,
            createCoverageEntry(
              'transport.request',
              method,
              rawPath,
              unsupportedAnchor('ui', relativePath, node, sourceFile)
            )
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
}

function collectUiSpecialCallsites(sources, entries) {
  for (const [relativePath, source] of sources) {
    if (!relativePath.startsWith('ui/src/') || !/\.(?:ts|tsx)$/.test(relativePath)) continue
    const sourceFile = ts.createSourceFile(
      relativePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    )
    const initializers = collectInitializers(
      sourceFile,
      collectImportedLiteralInitializers(sources, relativePath, sourceFile)
    )
    const functions = collectFunctions(sourceFile)
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'fetch'
      ) {
        const callText = node.getText(sourceFile)
        if (callText.includes('board/chat/stream')) {
          const rendered = renderExpressionVariants(
            node.arguments[0],
            sourceFile,
            initializers,
            functions
          )
          for (const rawPath of rendered.length > 0 ? rendered : [null]) {
            addCoverageEntry(
              entries,
              createCoverageEntry(
                'transport.openByteStream',
                'POST',
                rawPath,
                unsupportedAnchor('ui', relativePath, node, sourceFile)
              )
            )
          }
        } else if (relativePath !== 'ui/src/api/client.ts') {
          const method = fetchMethod(node, sourceFile, initializers)
          const rendered = renderExpressionVariants(
            node.arguments[0],
            sourceFile,
            initializers,
            functions
          )
          const isAuthWrapperFetch =
            relativePath === 'ui/src/api/auth.ts' &&
            rendered.some((rawPath) => rawPath.includes('{path}'))
          if (!isAuthWrapperFetch) {
            const sameOriginPaths = rendered.filter((rawPath) => rawPath.startsWith('/'))
            const variants = method && sameOriginPaths.length > 0 ? sameOriginPaths : [null]
            for (const rawPath of variants) {
              addCoverageEntry(
                entries,
                createCoverageEntry(
                  'transport.request',
                  method ?? 'GET',
                  rawPath,
                  unsupportedAnchor('ui', relativePath, node, sourceFile)
                )
              )
            }
          }
        }
      }
      if (
        relativePath === 'ui/src/api/auth.ts' &&
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === 'authPost' || node.expression.text === 'authPatch')
      ) {
        const method = node.expression.text === 'authPost' ? 'POST' : 'PATCH'
        const rendered = renderExpressionVariants(
          node.arguments[0],
          sourceFile,
          initializers,
          functions
        )
        for (const suffix of rendered.length > 0 ? rendered : [null]) {
          addCoverageEntry(
            entries,
            createCoverageEntry(
              'transport.request',
              method,
              typeof suffix === 'string' ? `/api/auth${suffix}` : null,
              unsupportedAnchor('ui', relativePath, node, sourceFile)
            )
          )
        }
      }
      if (ts.isNewExpression(node) && node.expression.getText(sourceFile) === 'EventSource') {
        const rendered = renderExpressionVariants(
          node.arguments?.[0],
          sourceFile,
          initializers,
          functions
        )
        for (const rawPath of rendered.length > 0 ? rendered : [null]) {
          addCoverageEntry(
            entries,
            createCoverageEntry(
              'transport.subscribePlugin',
              'GET',
              rawPath,
              unsupportedAnchor('ui', relativePath, node, sourceFile)
            )
          )
        }
      }
      if (ts.isNewExpression(node) && node.expression.getText(sourceFile) === 'WebSocket') {
        const rendered = renderExpressionVariants(
          node.arguments?.[0],
          sourceFile,
          initializers,
          functions
        )
        for (const rawPath of rendered.length > 0 ? rendered : [null]) {
          const terminal =
            relativePath.includes('CompanyEnvironments') || String(rawPath).includes('terminal/ws')
          addCoverageEntry(
            entries,
            createCoverageEntry(
              terminal ? 'transport.openTerminal' : 'transport.subscribeLive',
              'GET',
              terminal && !String(rawPath).includes('terminal/ws')
                ? '/api/environment-custom-image-setup-sessions/{setupSessionId}/terminal/ws'
                : rawPath,
              unsupportedAnchor('ui', relativePath, node, sourceFile)
            )
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
}

function importedRouteFactories(sourceFile) {
  const factories = new Map()
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue
    const moduleName = statement.moduleSpecifier.text
    if (!moduleName.startsWith('./routes/') || !statement.importClause) continue
    const relativePath = `server/src/${moduleName.slice(2).replace(/\.js$/, '.ts')}`
    const bindings = statement.importClause.namedBindings
    if (statement.importClause.name) factories.set(statement.importClause.name.text, relativePath)
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) factories.set(element.name.text, relativePath)
    }
  }
  return factories
}

function routeFactoryName(expression) {
  if (!expression) return null
  if (ts.isCallExpression(expression)) return routeFactoryName(expression.expression)
  if (ts.isIdentifier(expression)) return expression.text
  return null
}

function collectServerRoutePrefixes(sources) {
  const relativeAppPath = 'server/src/app.ts'
  const source = sources.get(relativeAppPath)
  if (!source) {
    throw operationCatalogError('OPERATION_COLLECTION_FAILED', `missing ${relativeAppPath}`)
  }
  const sourceFile = ts.createSourceFile(
    relativeAppPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  )
  const factories = importedRouteFactories(sourceFile)
  const prefixes = new Map()
  let mountOrder = 0
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      (node.expression.name.text === 'use' || node.expression.name.text === 'all') &&
      ts.isIdentifier(node.expression.expression) &&
      (node.expression.expression.text === 'api' || node.expression.expression.text === 'app')
    ) {
      const first = node.arguments[0]
      const hasLiteralPrefix = Boolean(first && ts.isStringLiteralLike(first))
      const routeExpression = node.arguments[hasLiteralPrefix ? 1 : 0]
      const factoryName = routeFactoryName(routeExpression)
      const routeFile = factoryName ? factories.get(factoryName) : null
      if (routeFile) {
        const rawPrefix = hasLiteralPrefix ? first.text : '/'
        const prefix = normalizePathTemplate(rawPrefix)
        if (!prefix) {
          throw operationCatalogError(
            'OPERATION_COLLECTION_FAILED',
            `unsupported mount prefix for ${factoryName}`
          )
        }
        const routePrefixes = prefixes.get(routeFile) ?? []
        if (!routePrefixes.some((entry) => entry.prefix === prefix)) {
          routePrefixes.push({ mountOrder, prefix })
          prefixes.set(routeFile, routePrefixes)
          mountOrder += 1
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return prefixes
}

function classifyServerCapability(method, pathTemplate) {
  if (method === 'POST' && pathTemplate === '/board/chat/stream') return 'transport.openByteStream'
  if (method === 'GET' && /\/plugins\/\{[^}]+\}\/bridge\/stream\//.test(pathTemplate)) {
    return 'transport.subscribePlugin'
  }
  return 'transport.request'
}

function collectServerExpressRoutes(sources, entries) {
  const prefixesByRoute = collectServerRoutePrefixes(sources)
  const mounts = [...prefixesByRoute]
    .flatMap(([relativePath, routePrefixes]) =>
      routePrefixes.map(({ mountOrder, prefix }) => ({ mountOrder, prefix, relativePath }))
    )
    .sort((left, right) => left.mountOrder - right.mountOrder)
  const reachableStructures = new Set()
  for (const { prefix, relativePath } of mounts) {
    const source = sources.get(relativePath)
    if (!source) {
      throw operationCatalogError(
        'OPERATION_COLLECTION_FAILED',
        `mounted route source is missing: ${relativePath}`
      )
    }
    const sourceFile = ts.createSourceFile(
      relativePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    )
    const initializers = collectInitializers(
      sourceFile,
      collectImportedLiteralInitializers(sources, relativePath, sourceFile)
    )
    const functions = collectFunctions(sourceFile)
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        HTTP_METHODS.has(node.expression.name.text.toUpperCase())
      ) {
        const receiverText = node.expression.expression.getText(sourceFile)
        if (!/(?:router|app)$/.test(receiverText)) {
          ts.forEachChild(node, visit)
          return
        }
        const method = node.expression.name.text.toUpperCase()
        const rendered = renderExpressionVariants(
          node.arguments[0],
          sourceFile,
          initializers,
          functions
        )
        for (const rawPath of rendered.length > 0 ? rendered : [null]) {
          const mountedPath = joinPathTemplates(prefix, rawPath)
          const capabilityMethod = classifyServerCapability(method, mountedPath ?? '')
          const fallbackAnchor =
            relativePath === 'server/src/routes/plugin-ui-static.ts'
              ? `server:unsupported:runtime-plugin-ui-static:${method.toLowerCase()}`
              : unsupportedAnchor('server', relativePath, node, sourceFile)
          const entry = createCoverageEntry(capabilityMethod, method, mountedPath, fallbackAnchor)
          const structure = structuralCoverageKey(entry)
          if (reachableStructures.has(structure)) continue
          reachableStructures.add(structure)
          addCoverageEntry(entries, entry)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
}

function structuralCoverageKey(entry) {
  return `${entry.capabilityMethod}\0${entry.method}\0${entry.pathTemplate.replace(/\{[^}]+\}/g, '{}')}`
}

function reconcileUiPathBindings(uiEntries, serverEntries) {
  const serversByStructure = new Map()
  for (const entry of serverEntries.values()) {
    const key = structuralCoverageKey(entry)
    const matches = serversByStructure.get(key) ?? []
    matches.push(entry)
    serversByStructure.set(key, matches)
  }

  const reconciled = new Map()
  for (const entry of uiEntries.values()) {
    const matches = serversByStructure.get(structuralCoverageKey(entry)) ?? []
    const replacement =
      matches.length === 1
        ? {
            ...entry,
            pathTemplate: matches[0].pathTemplate,
            sourceAnchorId: matches[0].sourceAnchorId
          }
        : entry
    addCoverageEntry(reconciled, replacement)
  }
  return reconciled
}

function collectServerRawRoutes(sources, entries) {
  const rawRoutes = [
    {
      file: 'server/src/realtime/live-events-ws.ts',
      capabilityMethod: 'transport.subscribeLive',
      method: 'GET',
      pathTemplate: '/companies/{companyId}/events/ws'
    },
    {
      file: 'server/src/realtime/environment-custom-image-terminal-ws.ts',
      capabilityMethod: 'transport.openTerminal',
      method: 'GET',
      pathTemplate: '/environment-custom-image-setup-sessions/{setupSessionId}/terminal/ws'
    }
  ]
  for (const route of rawRoutes) {
    const source = sources.get(route.file)
    if (!source || !source.includes('WebSocketServer({ noServer: true })')) {
      throw operationCatalogError(
        'OPERATION_COLLECTION_FAILED',
        `missing raw WebSocket anchor ${route.file}`
      )
    }
    addCoverageEntry(
      entries,
      createCoverageEntry(
        route.capabilityMethod,
        route.method,
        route.pathTemplate,
        `server:unsupported:${sha256(route.file).slice(0, 24)}`
      )
    )
  }

  const closedDisabledHandlers = [
    {
      file: 'server/src/app.ts',
      marker: 'app.all("/api/auth/{*authPath}"',
      sourceAnchorPrefix: 'server:unsupported:better-auth-wildcard'
    },
    {
      file: 'server/src/routes/plugins.ts',
      marker: 'router.use("/plugins/:pluginId/api"',
      sourceAnchorPrefix: 'server:unsupported:runtime-plugin-api'
    }
  ]
  for (const handler of closedDisabledHandlers) {
    const source = sources.get(handler.file)
    if (!source || !source.includes(handler.marker)) {
      throw operationCatalogError(
        'OPERATION_COLLECTION_FAILED',
        `missing disabled handler anchor ${handler.file}`
      )
    }
    for (const method of HTTP_METHODS) {
      addCoverageEntry(entries, {
        capabilityMethod: 'transport.request',
        method,
        pathTemplate: '/unsupported-transport-shape',
        sourceAnchorId: `${handler.sourceAnchorPrefix}:${method.toLowerCase()}`
      })
    }
  }
}

export async function collectOperationCoverage({ anchorManifestPath, patchPaths, sourceRoot }) {
  validatePatchPrefix(patchPaths)
  const anchorManifest = validateAnchorManifest(anchorManifestPath, sourceRoot)
  const sources = loadRelevantSources(sourceRoot)
  for (const patchPath of patchPaths) applyRelevantPatch(sources, patchPath)

  let uiCallsites = new Map()
  const serverRoutes = new Map()
  collectUiRequestCallsites(sources, uiCallsites)
  collectUiSpecialCallsites(sources, uiCallsites)
  collectServerExpressRoutes(sources, serverRoutes)
  collectServerRawRoutes(sources, serverRoutes)
  uiCallsites = reconcileUiPathBindings(uiCallsites, serverRoutes)

  if (uiCallsites.size === 0 || serverRoutes.size === 0) {
    throw operationCatalogError(
      'OPERATION_COLLECTION_FAILED',
      'operation coverage collection returned zero'
    )
  }
  return {
    sourceTree: anchorManifest.source.tree,
    uiCallsites: [...uiCallsites.values()].sort(compareCoverageEntry),
    serverRoutes: [...serverRoutes.values()].sort(compareCoverageEntry)
  }
}

function validateLockedAuthorityPatchStack(patchPaths) {
  const expectedPatchBasenames = Array.isArray(patchPaths) &&
    patchPaths.length === LOCKED_AUTHORITY_PATCH_BASENAMES.length
    ? LOCKED_AUTHORITY_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_TWO_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_TWO_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_THREE_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_THREE_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_FOUR_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_FOUR_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_FIVE_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_FIVE_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_SIX_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_SIX_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_SEVEN_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_SEVEN_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_EIGHT_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_EIGHT_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === EPOCH_TWENTY_NINE_RELEASE_PATCH_BASENAMES.length
      ? EPOCH_TWENTY_NINE_RELEASE_PATCH_BASENAMES
    : Array.isArray(patchPaths) && patchPaths.length === ACTIVE_RELEASE_PATCH_BASENAMES.length
      ? ACTIVE_RELEASE_PATCH_BASENAMES
      : null
  if (expectedPatchBasenames === null) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_PATCH_MISMATCH',
      'locked operation authority requires an exact immutable patch stack'
    )
  }
  patchPaths.forEach((patchPath, index) => {
    const expected = expectedPatchBasenames[index]
    let stats
    try {
      stats = fs.lstatSync(patchPath)
    } catch {
      throw operationCatalogError(
        'OPERATION_AUTHORITY_PATCH_MISMATCH',
        `locked authority patch is unavailable: ${expected}`
      )
    }
    if (path.basename(patchPath) !== expected || !stats.isFile() || stats.isSymbolicLink()) {
      throw operationCatalogError(
        'OPERATION_AUTHORITY_PATCH_MISMATCH',
        `locked authority patch stack drifted at ${expected}`
      )
    }
  })
}

function astPropertyName(node) {
  if (node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node))) return node.text
  return null
}

function unwrapAstExpression(expression) {
  let current = expression
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression
  }
  return current
}

function exactObjectLiteralProperties(node, expectedKeys, label) {
  const objectLiteral = unwrapAstExpression(node)
  if (!objectLiteral || !ts.isObjectLiteralExpression(objectLiteral)) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      `${label} must be an object literal`
    )
  }
  const properties = new Map()
  for (const property of objectLiteral.properties) {
    const name = astPropertyName(property.name)
    if (
      name === null ||
      properties.has(name) ||
      (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
    ) {
      throw operationCatalogError(
        'OPERATION_AUTHORITY_MISMATCH',
        `${label} contains a computed, duplicate, spread, or executable property`
      )
    }
    properties.set(
      name,
      ts.isPropertyAssignment(property) ? unwrapAstExpression(property.initializer) : property.name
    )
  }
  if (expectedKeys !== undefined) {
    const actualKeys = [...properties.keys()].sort()
    const expected = [...expectedKeys].sort()
    if (
      actualKeys.length !== expected.length ||
      actualKeys.some((key, index) => key !== expected[index])
    ) {
      throw operationCatalogError(
        'OPERATION_AUTHORITY_MISMATCH',
        `${label} keys must be exactly ${expected.join(',')}`
      )
    }
  }
  return properties
}

function literalProperty(properties, name, label) {
  const value = properties.get(name)
  if (!value || !ts.isStringLiteralLike(value)) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      `${label}.${name} must be a string literal`
    )
  }
  return value.text
}

function collectLockedUiOperationCallsites(sources) {
  const relativePath = 'ui/src/embed/operations.ts'
  const source = sources.get(relativePath)
  if (typeof source !== 'string' || source.length === 0) {
    throw operationCatalogError('OPERATION_AUTHORITY_MISMATCH', `missing ${relativePath}`)
  }
  const sourceFile = ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  )
  const facadeMethods = new Set([
    'openByteStream',
    'openTerminal',
    'request',
    'subscribeLive',
    'subscribePlugin'
  ])
  const callsites = []
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'transport' &&
      facadeMethods.has(node.expression.name.text)
    ) {
      if (node.arguments.length !== 1) {
        throw operationCatalogError(
          'OPERATION_AUTHORITY_MISMATCH',
          'locked transport call must have exactly one closed argument'
        )
      }
      const call = exactObjectLiteralProperties(
        node.arguments[0],
        ['input', 'operationId'],
        'locked transport call'
      )
      const input = exactObjectLiteralProperties(
        call.get('input'),
        undefined,
        'locked transport input'
      )
      const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
      callsites.push({
        capabilityMethod: `transport.${node.expression.name.text}`,
        file: relativePath,
        inputKeys: [...input.keys()].sort(),
        line: position.line + 1,
        operationId: literalProperty(call, 'operationId', 'locked transport call')
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  const operationIds = callsites.map((callsite) => callsite.operationId)
  if (callsites.length === 0 || new Set(operationIds).size !== operationIds.length) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'locked UI operation IDs must have exactly one literal callsite'
    )
  }
  return callsites.sort((left, right) =>
    left.operationId < right.operationId ? -1 : left.operationId > right.operationId ? 1 : 0
  )
}

function collectLockedServerHandlers(sources) {
  const relativePath = 'server/src/embedded-operation-handlers.ts'
  const source = sources.get(relativePath)
  if (typeof source !== 'string' || source.length === 0) {
    throw operationCatalogError('OPERATION_AUTHORITY_MISMATCH', `missing ${relativePath}`)
  }
  const sourceFile = ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  )
  let handlerArray = null
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'EMBEDDED_OPERATION_HANDLERS'
    ) {
      if (handlerArray !== null || !node.initializer) {
        throw operationCatalogError(
          'OPERATION_AUTHORITY_MISMATCH',
          'server handler registry must have one initializer'
        )
      }
      let initializer = unwrapAstExpression(node.initializer)
      if (
        ts.isCallExpression(initializer) &&
        initializer.expression.getText(sourceFile) === 'Object.freeze' &&
        initializer.arguments.length === 1
      ) {
        initializer = unwrapAstExpression(initializer.arguments[0])
      }
      if (!ts.isArrayLiteralExpression(initializer)) {
        throw operationCatalogError(
          'OPERATION_AUTHORITY_MISMATCH',
          'server handler registry must be a literal frozen array'
        )
      }
      handlerArray = initializer
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  if (handlerArray === null || handlerArray.elements.length === 0) {
    throw operationCatalogError('OPERATION_AUTHORITY_MISMATCH', 'server handler registry is empty')
  }
  const handlers = handlerArray.elements.map((element, index) => {
    const properties = exactObjectLiteralProperties(
      element,
      ['capabilityMethod', 'operationId', 'sourceAnchorId'],
      `server handler ${index}`
    )
    return {
      capabilityMethod: literalProperty(properties, 'capabilityMethod', `server handler ${index}`),
      operationId: literalProperty(properties, 'operationId', `server handler ${index}`),
      sourceAnchorId: literalProperty(properties, 'sourceAnchorId', `server handler ${index}`)
    }
  })
  const operationIds = handlers.map((handler) => handler.operationId)
  if (new Set(operationIds).size !== operationIds.length) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'server handlers must bind each operation exactly once'
    )
  }
  return handlers.sort((left, right) =>
    left.operationId < right.operationId ? -1 : left.operationId > right.operationId ? 1 : 0
  )
}

function validateClosedRegistrySchema(schema, label, depth = 0) {
  if (!isPlainObject(schema) || depth > MAX_SCHEMA_DEPTH) {
    throw operationCatalogError('INVALID_OPERATION_SCHEMA_REGISTRY', `${label} is open or too deep`)
  }
  if ('$ref' in schema || 'anyOf' in schema || 'allOf' in schema) {
    throw operationCatalogError(
      'INVALID_OPERATION_SCHEMA_REGISTRY',
      `${label} uses open composition`
    )
  }
  if ('oneOf' in schema) {
    if (
      Object.keys(schema).length !== 1 ||
      !Array.isArray(schema.oneOf) ||
      schema.oneOf.length < 2 ||
      schema.oneOf.length > 4
    ) {
      throw operationCatalogError(
        'INVALID_OPERATION_SCHEMA_REGISTRY',
        `${label} closed union is invalid`
      )
    }
    const variants = new Set()
    for (const [index, child] of schema.oneOf.entries()) {
      validateClosedRegistrySchema(child, `${label}.oneOf.${index}`, depth + 1)
      const canonical = JSON.stringify(stableValue(child))
      if (variants.has(canonical)) {
        throw operationCatalogError(
          'INVALID_OPERATION_SCHEMA_REGISTRY',
          `${label} closed union has duplicate variants`
        )
      }
      variants.add(canonical)
    }
    return
  }
  const allowedKeys = new Map([
    [
      'object',
      new Set([
        'additionalProperties',
        'maxProperties',
        'minProperties',
        'properties',
        'required',
        'type'
      ])
    ],
    ['string', new Set(['const', 'enum', 'format', 'maxLength', 'minLength', 'pattern', 'type'])],
    ['array', new Set(['items', 'maxItems', 'minItems', 'type', 'uniqueItems'])],
    [
      'integer',
      new Set(['exclusiveMaximum', 'exclusiveMinimum', 'maximum', 'minimum', 'multipleOf', 'type'])
    ],
    [
      'number',
      new Set(['exclusiveMaximum', 'exclusiveMinimum', 'maximum', 'minimum', 'multipleOf', 'type'])
    ],
    ['boolean', new Set(['const', 'type'])],
    ['null', new Set(['const', 'type'])]
  ]).get(schema.type)
  if (!allowedKeys || Object.keys(schema).some((key) => !allowedKeys.has(key))) {
    throw operationCatalogError(
      'INVALID_OPERATION_SCHEMA_REGISTRY',
      `${label} has an unsupported keyword or type`
    )
  }
  if (schema.type === 'object') {
    if (
      schema.additionalProperties !== false ||
      !isPlainObject(schema.properties) ||
      !Array.isArray(schema.required) ||
      Object.keys(schema.properties).length > MAX_SCHEMA_PROPERTIES ||
      new Set(schema.required).size !== schema.required.length ||
      schema.required.some((key) => !Object.hasOwn(schema.properties, key))
    ) {
      throw operationCatalogError(
        'INVALID_OPERATION_SCHEMA_REGISTRY',
        `${label} object is not closed`
      )
    }
    for (const [key, child] of Object.entries(schema.properties)) {
      validateClosedRegistrySchema(child, `${label}.properties.${key}`, depth + 1)
    }
  } else if (schema.type === 'string') {
    const boundedEnum =
      Array.isArray(schema.enum) &&
      schema.enum.length > 0 &&
      schema.enum.length <= 256 &&
      schema.enum.every((value) => typeof value === 'string' && value.length <= 1024)
    const boundedConst = typeof schema.const === 'string' && schema.const.length <= 1024
    if (
      !boundedEnum &&
      !boundedConst &&
      (!Number.isSafeInteger(schema.maxLength) ||
        schema.maxLength < 0 ||
        schema.maxLength > 1_048_576)
    ) {
      throw operationCatalogError(
        'INVALID_OPERATION_SCHEMA_REGISTRY',
        `${label} string is unbounded`
      )
    }
  } else if (schema.type === 'array') {
    if (!Number.isSafeInteger(schema.maxItems) || schema.maxItems < 0 || schema.maxItems > 65_536) {
      throw operationCatalogError(
        'INVALID_OPERATION_SCHEMA_REGISTRY',
        `${label} array is unbounded`
      )
    }
    validateClosedRegistrySchema(schema.items, `${label}.items`, depth + 1)
  } else if (
    (schema.type === 'integer' || schema.type === 'number') &&
    (!Number.isFinite(schema.minimum) || !Number.isFinite(schema.maximum))
  ) {
    throw operationCatalogError('INVALID_OPERATION_SCHEMA_REGISTRY', `${label} number is unbounded`)
  }
}

function validateLockedRegistry(registry, catalog, sourceTree) {
  try {
    assertExactKeys(registry, REGISTRY_ROOT_KEYS, 'registry')
  } catch (error) {
    throw operationCatalogError(
      'INVALID_OPERATION_SCHEMA_REGISTRY',
      error instanceof Error ? error.message : String(error)
    )
  }
  if (
    registry.schemaVersion !== 1 ||
    registry.catalogVersion !== catalog.catalogVersion ||
    registry.protocolVersion !== catalog.protocolVersion ||
    registry.sourceTree !== sourceTree ||
    registry.dialect !== REGISTRY_DIALECT ||
    !isPlainObject(registry.definitions)
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_SCHEMA_REGISTRY',
      'schema registry identity does not match the locked catalog and source'
    )
  }
  const expectedSchemaIds = new Set()
  for (const operation of catalog.operations) {
    expectedSchemaIds.add(operation.requestSchemaId)
    if (operation.responseSchemaId !== null) expectedSchemaIds.add(operation.responseSchemaId)
    if (operation.eventSchemaId !== null) expectedSchemaIds.add(operation.eventSchemaId)
  }
  const actualSchemaIds = Object.keys(registry.definitions)
  if (
    actualSchemaIds.length === 0 ||
    actualSchemaIds.length !== expectedSchemaIds.size ||
    actualSchemaIds.some((schemaId) => !expectedSchemaIds.has(schemaId))
  ) {
    throw operationCatalogError(
      'INVALID_OPERATION_SCHEMA_REGISTRY',
      'schema definitions must exactly cover catalog schema IDs without orphans'
    )
  }
  for (const schemaId of actualSchemaIds) {
    if (!SCHEMA_ID_PATTERN.test(schemaId)) {
      throw operationCatalogError(
        'INVALID_OPERATION_SCHEMA_REGISTRY',
        `invalid schema ID ${schemaId}`
      )
    }
    validateClosedRegistrySchema(registry.definitions[schemaId], schemaId)
  }
  return actualSchemaIds
}

function structuralAnchor(anchor) {
  return typeof anchor === 'string' ? anchor.replace(/\{[^}]+\}/g, '{}') : null
}

function expectedLockedSideEffect(operation) {
  if (
    operation.capabilityMethod === 'transport.openByteStream' ||
    operation.capabilityMethod === 'transport.openTerminal'
  ) {
    return 'mutating'
  }
  if (
    operation.capabilityMethod === 'transport.subscribeLive' ||
    operation.capabilityMethod === 'transport.subscribePlugin'
  ) {
    return 'read_only'
  }
  return operation.mainTarget.method === 'GET' ? 'read_only' : 'mutating'
}

function validateLockedOperationPolicy(operation, registry, callsite, handler) {
  const streaming = operation.capabilityMethod !== 'transport.request'
  const expectedAnchor = semanticAnchor(
    operation.capabilityMethod,
    operation.mainTarget.method,
    operation.mainTarget.pathTemplate
  )
  const expectedRequestSchemaId = `${operation.operationId}.request.v2`
  const expectedResponseSchemaId = streaming ? null : `${operation.operationId}.response.v2`
  const expectedEventSchemaId = streaming ? `${operation.operationId}.event.v2` : null
  if (
    callsite.capabilityMethod !== operation.capabilityMethod ||
    handler.capabilityMethod !== operation.capabilityMethod ||
    handler.sourceAnchorId !== operation.sourceAnchorId ||
    structuralAnchor(operation.sourceAnchorId) !== structuralAnchor(expectedAnchor) ||
    operation.requestSchemaId !== expectedRequestSchemaId ||
    operation.responseSchemaId !== expectedResponseSchemaId ||
    operation.eventSchemaId !== expectedEventSchemaId ||
    operation.actorScopes.length !== 1 ||
    operation.actorScopes[0] !== 'board' ||
    operation.sideEffect !== expectedLockedSideEffect(operation) ||
    operation.maxRequestBytes !== 1_048_576 ||
    operation.maxResponseBytes !== 16_777_216 ||
    operation.maxFrameBytes !== (streaming ? 1_048_576 : 0) ||
    operation.timeoutMs !== 120_000 ||
    operation.initialCreditBytes !== (streaming ? 1_048_576 : 0)
  ) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      `locked operation metadata drifted for ${operation.operationId}`
    )
  }
  const requestSchema = registry.definitions[operation.requestSchemaId]
  if (!isPlainObject(requestSchema) || requestSchema.type !== 'object') {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      `request schema root must be a closed object for ${operation.operationId}`
    )
  }
  const schemaKeys = Object.keys(requestSchema.properties).sort()
  const requiredKeys = [...requestSchema.required].sort()
  if (
    requiredKeys.length !== callsite.inputKeys.length ||
    requiredKeys.some((key, index) => key !== callsite.inputKeys[index]) ||
    requiredKeys.some((key) => !schemaKeys.includes(key)) ||
    operation.idBindings.some((binding) => !schemaKeys.includes(binding))
  ) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      `callsite required input and request schema drifted for ${operation.operationId}`
    )
  }
}

function validateAuthorityDigests({
  catalog,
  expectedCatalogDigest,
  expectedRegistryDigest,
  registry
}) {
  const actualCatalogDigest = canonicalCatalogDigest(catalog)
  const actualRegistryDigest = canonicalRegistryDigest(registry)
  if (
    typeof expectedCatalogDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expectedCatalogDigest) ||
    actualCatalogDigest !== expectedCatalogDigest ||
    typeof expectedRegistryDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expectedRegistryDigest) ||
    actualRegistryDigest !== expectedRegistryDigest
  ) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_DIGEST_MISMATCH',
      'catalog or schema registry canonical digest drifted'
    )
  }
  return { actualCatalogDigest, actualRegistryDigest }
}

function validatePatchedAuthoritySources({
  actualCatalogDigest,
  actualRegistryDigest,
  catalog,
  registry,
  sources,
  sourceTree
}) {
  let catalogReport
  try {
    catalogReport = validateOperationCatalog(catalog, {
      expectedProtocolVersion: 1,
      expectedSourceTree: sourceTree
    })
  } catch (error) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      error instanceof Error ? error.message : String(error)
    )
  }
  if (catalog.catalogVersion !== 2 || catalog.operations.length === 0) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'locked authority requires a non-empty catalogVersion 2'
    )
  }
  const schemaIds = validateLockedRegistry(registry, catalog, sourceTree)
  const callsites = collectLockedUiOperationCallsites(sources)
  const handlers = collectLockedServerHandlers(sources)
  const operationsById = new Map()
  for (const operation of catalog.operations) {
    if (operationsById.has(operation.operationId)) {
      throw operationCatalogError(
        'OPERATION_AUTHORITY_MISMATCH',
        `duplicate catalog operation ${operation.operationId}`
      )
    }
    operationsById.set(operation.operationId, operation)
  }
  const callsitesById = new Map(callsites.map((callsite) => [callsite.operationId, callsite]))
  const handlersById = new Map(handlers.map((handler) => [handler.operationId, handler]))
  if (
    callsites.length !== operationsById.size ||
    handlers.length !== operationsById.size ||
    callsites.some((callsite) => !operationsById.has(callsite.operationId)) ||
    handlers.some((handler) => !operationsById.has(handler.operationId))
  ) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'UI callsites, catalog operations, and server handlers are not exact'
    )
  }
  const liveAnchors = new Set(catalog.operations.map((operation) => operation.sourceAnchorId))
  if (catalog.disabled.some((disabled) => liveAnchors.has(disabled.sourceAnchorId))) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'a live locked operation was escaped through disabled coverage'
    )
  }
  for (const operation of catalog.operations) {
    validateLockedOperationPolicy(
      operation,
      registry,
      callsitesById.get(operation.operationId),
      handlersById.get(operation.operationId)
    )
  }
  const coverageEvidence = catalog.operations
    .map((operation) => ({
      callsite: callsitesById.get(operation.operationId),
      catalog: operation,
      handler: handlersById.get(operation.operationId),
      schemas: [operation.requestSchemaId, operation.responseSchemaId, operation.eventSchemaId]
        .filter((schemaId) => schemaId !== null)
        .map((schemaId) => ({
          canonicalDigest: sha256(canonicalJson(registry.definitions[schemaId])),
          schemaId
        }))
    }))
    .sort((left, right) =>
      left.catalog.operationId < right.catalog.operationId
        ? -1
        : left.catalog.operationId > right.catalog.operationId
          ? 1
          : 0
    )
  return {
    callsiteCount: callsites.length,
    canonicalCatalogDigest: actualCatalogDigest,
    canonicalRegistryDigest: actualRegistryDigest,
    catalogVersion: catalogReport.catalogVersion,
    coverageEvidence,
    coverageEvidenceDigest: sha256(canonicalJson(coverageEvidence)),
    handlerCount: handlers.length,
    operationCount: operationsById.size,
    registryDefinitionCount: schemaIds.length,
    sourceTree
  }
}

export async function validatePatchedOperationAuthority({
  catalog,
  expectedCatalogDigest,
  expectedRegistryDigest,
  registry,
  sourceRoot,
  sourceTree
} = {}) {
  const { actualCatalogDigest, actualRegistryDigest } = validateAuthorityDigests({
    catalog,
    expectedCatalogDigest,
    expectedRegistryDigest,
    registry
  })
  let sourceStats
  try {
    sourceStats = fs.lstatSync(sourceRoot)
  } catch {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'patched source root is unavailable'
    )
  }
  if (
    !sourceStats.isDirectory() ||
    sourceStats.isSymbolicLink() ||
    typeof sourceTree !== 'string' ||
    !/^[a-f0-9]{40}$/.test(sourceTree)
  ) {
    throw operationCatalogError(
      'OPERATION_AUTHORITY_MISMATCH',
      'patched source root and tree identity must be exact'
    )
  }
  return validatePatchedAuthoritySources({
    actualCatalogDigest,
    actualRegistryDigest,
    catalog,
    registry,
    sourceTree,
    sources: loadRelevantSources(sourceRoot)
  })
}

export async function validateLockedOperationAuthority({
  anchorManifestPath,
  catalog,
  expectedCatalogDigest,
  expectedRegistryDigest,
  patchPaths,
  registry,
  sourceRoot
} = {}) {
  const { actualCatalogDigest, actualRegistryDigest } = validateAuthorityDigests({
    catalog,
    expectedCatalogDigest,
    expectedRegistryDigest,
    registry
  })
  validateLockedAuthorityPatchStack(patchPaths)
  const anchorManifest = validateAnchorManifest(anchorManifestPath, sourceRoot)
  const sources = loadRelevantSources(sourceRoot)
  for (const patchPath of patchPaths) applyRelevantPatch(sources, patchPath)
  return validatePatchedAuthoritySources({
    actualCatalogDigest,
    actualRegistryDigest,
    catalog,
    registry,
    sourceTree: anchorManifest.source.tree,
    sources
  })
}

export async function verifyOperationCatalogFile({
  anchorManifestPath,
  catalogPath,
  patchPaths,
  sourceRoot
}) {
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
  const coverage = await collectOperationCoverage({ anchorManifestPath, patchPaths, sourceRoot })
  return validateOperationCatalog(catalog, {
    coverage,
    expectedProtocolVersion: 1,
    expectedSourceTree: coverage.sourceTree
  })
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--mode=release') {
    throw operationCatalogError(
      'INVALID_ARGUMENTS',
      'operation catalog verifier requires --mode=release'
    )
  }
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const sourceLockPath = path.join(repositoryRoot, ACTIVE_SOURCE_LOCK_PATH)
  const sourceLock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  validateSourceLock({
    lock: sourceLock,
    mode: 'release',
    repositoryRoot,
    sourceLockPath: ACTIVE_SOURCE_LOCK_PATH,
    through: null
  })
  const patchPaths = sourceLock.patches.map(({ file }) => path.join(repositoryRoot, file))
  validatePatchPrefix(patchPaths)
  const sourceRoot = path.join(repositoryRoot, 'vendor/paperclip/upstream')
  const anchorManifest = validateAnchorManifest(
    path.join(repositoryRoot, sourceLock.anchorManifest.path),
    sourceRoot
  )
  const catalog = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, sourceLock.operationCatalog.path), 'utf8')
  )
  const registry = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, sourceLock.operationSchemaRegistry.path), 'utf8')
  )
  const { actualCatalogDigest, actualRegistryDigest } = validateAuthorityDigests({
    catalog,
    expectedCatalogDigest: sourceLock.operationCatalog.canonicalSha256,
    expectedRegistryDigest: sourceLock.operationSchemaRegistry.canonicalSha256,
    registry
  })
  const sources = loadRelevantSources(sourceRoot)
  for (const patchPath of patchPaths) applyRelevantPatch(sources, patchPath)
  const result = validatePatchedAuthoritySources({
    actualCatalogDigest,
    actualRegistryDigest,
    catalog,
    registry,
    sources,
    sourceTree: anchorManifest.source.tree
  })
  process.stdout.write(
    `${JSON.stringify({
      schemaVersion: 1,
      status: 'pass',
      mode: 'release',
      lockEpoch: sourceLock.lockEpoch,
      patchCount: patchPaths.length,
      sourceLockDigest: canonicalSourceLockDigest(sourceLock),
      ...result
    })}\n`
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({
        code: error?.code ?? 'OPERATION_CATALOG_VERIFY_FAILED',
        message: error instanceof Error ? error.message : String(error)
      })}\n`
    )
    process.exitCode = 1
  })
}
