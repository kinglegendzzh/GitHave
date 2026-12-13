#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { parse, tokenizer } from 'acorn'

import {
  canonicalSourceLockDigest,
  validateSourceLock
} from './verify-source-lock.mjs'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const GIT_OBJECT_PATTERN = /^[a-f0-9]{40}$/
const ASSET_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/
const PATCH_FILE_PATTERN = /^vendor\/paperclip\/patches\/\d{4}-[a-z0-9-]+\.patch$/
const BUNDLE_FILE = 'paperclip-core.iife.js'
const MANIFEST_FILE = 'paperclip-embed-manifest.json'
const FORMAT = 'githave-paperclip-core-iife-v1'
const EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-23.json'
const EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-24.json'
const EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-25.json'
const EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-26.json'
const EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-27.json'
const EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-28.json'
const EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-29.json'
const EPOCH_THIRTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const OPERATION_TRANSPORT_PATCH_PATH =
  'vendor/paperclip/patches/1001-locked-operation-transport.patch'
const WORLD_LIFECYCLE_PATCH_PATH =
  'vendor/paperclip/patches/1002-world-lifecycle-adapter.patch'
const WORLD_ROUTER_ISOLATION_PATCH_PATH =
  'vendor/paperclip/patches/1003-world-router-isolation.patch'
const EMBEDDED_WORKSPACE_UI_PATCH_PATH =
  'vendor/paperclip/patches/1004-embedded-workspace-ui.patch'
const WORKSPACE_ROUTE_ISOLATION_PATCH_PATH =
  'vendor/paperclip/patches/1005-workspace-route-isolation.patch'
const LITERAL_OPERATION_CALLSITES_PATCH_PATH =
  'vendor/paperclip/patches/1006-literal-operation-callsites.patch'
const EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH_PATH =
  'vendor/paperclip/patches/1007-embedded-managed-cli-engine-policy.patch'
const VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH_PATH =
  'vendor/paperclip/patches/1008-verified-cli-executable-authority.patch'
const MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH_PATH =
  'vendor/paperclip/patches/1009-managed-workspace-session-continuity.patch'
const HELD_CLI_SPAWN_CUSTODY_PATCH_PATH =
  'vendor/paperclip/patches/1010-held-cli-spawn-custody.patch'
const HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH_PATH =
  'vendor/paperclip/patches/1011-held-cli-environment-probe-custody.patch'
const HELD_CLI_CUSTODY_BASENAME_PATCH_PATH =
  'vendor/paperclip/patches/1012-held-cli-custody-basename.patch'
const EPOCH_TWENTY_THREE_RUNTIME_PATCH_PATHS = Object.freeze([
  OPERATION_TRANSPORT_PATCH_PATH,
  WORLD_LIFECYCLE_PATCH_PATH,
  WORLD_ROUTER_ISOLATION_PATCH_PATH,
  EMBEDDED_WORKSPACE_UI_PATCH_PATH,
  WORKSPACE_ROUTE_ISOLATION_PATCH_PATH,
  LITERAL_OPERATION_CALLSITES_PATCH_PATH,
  EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH_PATH,
  VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH_PATH,
  MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH_PATH,
  HELD_CLI_SPAWN_CUSTODY_PATCH_PATH,
  HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH_PATH,
  HELD_CLI_CUSTODY_BASENAME_PATCH_PATH,
  'vendor/paperclip/patches/1013-upstream-app-restore.patch',
  'vendor/paperclip/patches/1014-trusted-bootstrap-context.patch',
  'vendor/paperclip/patches/1015-embedded-api-adapter.patch',
  'vendor/paperclip/patches/1016-embedded-query-semantics.patch',
  'vendor/paperclip/patches/1017-embedded-capability-profile.patch',
  'vendor/paperclip/patches/1018-embedded-first-use.patch',
  'vendor/paperclip/patches/1019-embedded-core-i18n.patch',
  'vendor/paperclip/patches/1020-embedded-theme-bridge.patch',
  'vendor/paperclip/patches/1021-embedded-issues-core-closure.patch',
  'vendor/paperclip/patches/1022-embedded-issues-operation-authority.patch',
  'vendor/paperclip/patches/1023-embedded-core-views-closure.patch',
  'vendor/paperclip/patches/1024-core-remediation.patch',
  'vendor/paperclip/patches/1025-embedded-surface-remediation.patch',
  'vendor/paperclip/patches/1026-embedded-locale-fallback.patch',
  'vendor/paperclip/patches/1027-embedded-issue-dialog-close.patch',
  'vendor/paperclip/patches/1028-embedded-claude-strict-tool-surface.patch',
  'vendor/paperclip/patches/1029-embedded-core-ux-polish.patch'
])
const EPOCH_TWENTY_FOUR_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_THREE_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1030-embedded-production-core.patch',
  'vendor/paperclip/patches/1031-embedded-core-visual-system.patch'
])
const EPOCH_TWENTY_FIVE_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_FOUR_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1032-embedded-dual-mode-shell.patch'
])
const EPOCH_TWENTY_SIX_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_FIVE_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1033-embedded-native-professional-mode.patch'
])
const EPOCH_TWENTY_SEVEN_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_SIX_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1034-professional-ui-locale-bootstrap.patch',
  'vendor/paperclip/patches/1035-embedded-simple-mode-hardening.patch',
  'vendor/paperclip/patches/1036-embedded-simple-mode-isolation.patch'
])
const EPOCH_TWENTY_EIGHT_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_SEVEN_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1037-embedded-simple-mode-visual-system-v4.patch'
])
const EPOCH_TWENTY_NINE_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_EIGHT_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1038-embedded-simple-mode-visual-system-v5.patch'
])
const EPOCH_THIRTY_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_NINE_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1039-embedded-simple-dashboard-i18n-v6.patch'
])
const ALLOWED_TARGETS = new Set([
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
  'win32-x64'
])
const ALLOWED_ASSET_MIME_TYPES = new Set([
  'font/otf',
  'font/ttf',
  'font/woff',
  'font/woff2',
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/css'
])
const MIME_BY_EXTENSION = Object.freeze({
  '.avif': 'image/avif',
  '.css': 'text/css',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
})
const UNSAFE_JAVASCRIPT = Object.freeze([
  { label: 'source map sidecar', pattern: /\/\/[#@]\s*sourceMappingURL=/ },
  { label: 'unclosed isolated browser global', pattern: /\btypeof\s+self\b/ }
])
const BROWSER_TRANSPORT_GLOBALS = new Map([
  ['EventSource', 'browser event-source authority'],
  ['WebSocket', 'browser socket authority'],
  ['fetch', 'browser fetch authority']
])
const TRUSTED_BROWSER_GLOBALS = new Set(['globalThis', 'self', 'window'])
const FORBIDDEN_CALLS = new Map([
  ['Blob', 'Blob construction'],
  ['Function', 'Function construction'],
  ['eval', 'eval'],
  ['importScripts', 'worker importScripts']
])
const FORBIDDEN_RUNTIME_GLOBALS = new Map([
  ['process', 'runtime process authority']
])

export class EmbedBundleError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'EmbedBundleError'
    this.code = code
  }
}

function fail(code, message) {
  throw new EmbedBundleError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Manifest contains non-canonical data')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', `${label} must be an object`)
  }
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', `${label} has unknown or missing fields`)
  }
}

function assertPositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', `${label} must be a positive integer`)
  }
}

function assertRelativeFile(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    path.posix.normalize(value) !== value ||
    value === '.' ||
    value.startsWith('../') ||
    value.endsWith('/')
  ) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', `${label} must be a normalized relative POSIX file`)
  }
  return value
}

function assertSource(source) {
  exactKeys(source, ['commit', 'tree'], 'source')
  if (!GIT_OBJECT_PATTERN.test(source.commit) || !GIT_OBJECT_PATTERN.test(source.tree)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Source commit and tree must be exact Git objects')
  }
}

function hasRuntimePatchTail(patches, expectedPaths) {
  return (
    Array.isArray(patches) &&
    expectedPaths.every(
      (expected, index) =>
        patches.at(index - expectedPaths.length)?.file === expected
    )
  )
}

function assertPatches(patches) {
  if (!Array.isArray(patches) || patches.length === 0) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Patch set must be non-empty')
  }
  const names = []
  for (const [index, patchRecord] of patches.entries()) {
    exactKeys(patchRecord, ['file', 'sha256'], `patches[${index}]`)
    if (!PATCH_FILE_PATTERN.test(patchRecord.file) || !SHA256_PATTERN.test(patchRecord.sha256)) {
      fail('EMBED_BUNDLE_MANIFEST_INVALID', `patches[${index}] is not exact`)
    }
    names.push(patchRecord.file)
  }
  if (
    new Set(names).size !== names.length ||
    names.some((name, index) => index > 0 && compareCodePoints(names[index - 1], name) >= 0)
  ) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Patch set must be unique and canonically ordered')
  }
  if (
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_THREE_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_FOUR_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_FIVE_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_SIX_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_SEVEN_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_EIGHT_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_TWENTY_NINE_RUNTIME_PATCH_PATHS) &&
    !hasRuntimePatchTail(patches, EPOCH_THIRTY_RUNTIME_PATCH_PATHS)
  ) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Patch set is not a complete supported authority')
  }
}

function assertOperationAuthority(operationCatalog, operationSchemaRegistry) {
  exactKeys(
    operationCatalog,
    ['canonicalSha256', 'catalogVersion', 'coverageEvidenceDigest', 'path'],
    'operationCatalog'
  )
  exactKeys(
    operationSchemaRegistry,
    ['canonicalSha256', 'catalogVersion', 'path', 'schemaVersion'],
    'operationSchemaRegistry'
  )
  if (
    operationCatalog.path !== 'config/paperclip-transport-operations.json' ||
    operationCatalog.catalogVersion !== 2 ||
    !SHA256_PATTERN.test(operationCatalog.canonicalSha256) ||
    !SHA256_PATTERN.test(operationCatalog.coverageEvidenceDigest) ||
    operationSchemaRegistry.path !== 'config/paperclip-transport-schemas.json' ||
    operationSchemaRegistry.schemaVersion !== 1 ||
    operationSchemaRegistry.catalogVersion !== 2 ||
    !SHA256_PATTERN.test(operationSchemaRegistry.canonicalSha256)
  ) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Operation authority binding is incomplete')
  }
}

function assertSafeBundle(bundleBytes, bundleFile) {
  if (!Buffer.isBuffer(bundleBytes) || bundleBytes.length === 0) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Bundle bytes must be non-empty')
  }
  if (bundleFile !== BUNDLE_FILE) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Bundle must have the one fixed immediate filename')
  }
  let source
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bundleBytes)
  } catch {
    fail('EMBED_BUNDLE_UNSAFE', 'Bundle is not exact UTF-8 JavaScript')
  }
  assertNoExecutableSyntax(source)
  assertNoBrowserTransportAuthority(source)
  for (const rule of UNSAFE_JAVASCRIPT) {
    if (rule.pattern.test(source)) {
      fail('EMBED_BUNDLE_UNSAFE', `Bundle contains forbidden ${rule.label}`)
    }
  }
  if (!/^\s*(?:var\s+[$A-Z_a-z][$\w]*\s*=|\(\s*function\b|\(\s*\(.*?\)\s*=>)/s.test(source)) {
    fail('EMBED_BUNDLE_UNSAFE', 'Bundle is not a single IIFE')
  }
}

function staticMemberPropertyName(node) {
  if (!node.computed && node.property?.type === 'Identifier') return node.property.name
  if (node.computed && node.property?.type === 'Literal') return node.property.value
  if (
    node.computed &&
    node.property?.type === 'TemplateLiteral' &&
    node.property.expressions.length === 0
  ) {
    return node.property.quasis[0]?.value?.cooked
  }
  return null
}

function isNonAuthorityIdentifierPosition(parent, key) {
  if (!parent) return false
  if (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return true
  if (
    (parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') &&
    key === 'key' &&
    !parent.computed
  ) {
    return true
  }
  if (
    parent.type === 'Property' &&
    key === 'key' &&
    !parent.computed &&
    !parent.shorthand
  ) {
    return true
  }
  if (
    (parent.type === 'VariableDeclarator' && key === 'id') ||
    ((parent.type === 'FunctionDeclaration' ||
      parent.type === 'FunctionExpression' ||
      parent.type === 'ClassDeclaration' ||
      parent.type === 'ClassExpression') &&
      key === 'id')
  ) {
    return true
  }
  return false
}

function assertNoBrowserTransportAuthority(source) {
  let program
  try {
    program = parse(source, {
      allowHashBang: false,
      ecmaVersion: 'latest',
      sourceType: 'script'
    })
  } catch {
    fail('EMBED_BUNDLE_UNSAFE', 'Bundle is not valid ECMAScript')
  }

  const visit = (value, parent = null, key = null) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, parent, key)
      return
    }
    if (value === null || typeof value !== 'object') return

    if (value.type === 'MemberExpression') {
      const propertyName = staticMemberPropertyName(value)
      if (
        value.object?.type === 'Identifier' &&
        TRUSTED_BROWSER_GLOBALS.has(value.object.name) &&
        BROWSER_TRANSPORT_GLOBALS.has(propertyName)
      ) {
        fail('EMBED_BUNDLE_UNSAFE', `Bundle contains forbidden ${BROWSER_TRANSPORT_GLOBALS.get(propertyName)}`)
      }
    }

    if (
      value.type === 'Identifier' &&
      BROWSER_TRANSPORT_GLOBALS.has(value.name) &&
      !isNonAuthorityIdentifierPosition(parent, key)
    ) {
      fail('EMBED_BUNDLE_UNSAFE', `Bundle contains forbidden ${BROWSER_TRANSPORT_GLOBALS.get(value.name)}`)
    }

    if (
      value.type === 'Identifier' &&
      FORBIDDEN_RUNTIME_GLOBALS.has(value.name) &&
      !isNonAuthorityIdentifierPosition(parent, key)
    ) {
      fail(
        'EMBED_BUNDLE_UNSAFE',
        `Bundle contains forbidden ${FORBIDDEN_RUNTIME_GLOBALS.get(value.name)}`
      )
    }

    for (const [childKey, child] of Object.entries(value)) {
      if (childKey === 'start' || childKey === 'end') continue
      visit(child, value, childKey)
    }
  }
  visit(program)
}

function tokenLabel(token) {
  return token?.type?.label
}

function readAfterBalancedParentheses(scanner) {
  let depth = 1
  while (depth > 0) {
    const token = scanner.getToken()
    const label = tokenLabel(token)
    if (label === 'eof') fail('EMBED_BUNDLE_UNSAFE', 'Bundle syntax is incomplete')
    if (label === '(') depth += 1
    else if (label === ')') depth -= 1
  }
  return scanner.getToken()
}

function assertNoExecutableSyntax(source) {
  const scanner = tokenizer(source, {
    allowHashBang: false,
    ecmaVersion: 'latest',
    sourceType: 'script'
  })
  let previous = null
  let pending = null
  try {
    while (true) {
      const token = pending ?? scanner.getToken()
      pending = null
      const label = tokenLabel(token)
      if (label === 'eof') return

      if (label === 'import' || label === 'export') {
        const next = scanner.getToken()
        if (tokenLabel(previous) === '.' || tokenLabel(previous) === '?.') {
          pending = next
        } else if (tokenLabel(next) === '(') {
          const after = readAfterBalancedParentheses(scanner)
          if (tokenLabel(after) !== '{') {
            fail(
              'EMBED_BUNDLE_UNSAFE',
              `Bundle contains forbidden ${label === 'import' ? 'dynamic import' : 'export call'}`
            )
          }
          previous = after
          continue
        } else if ([':', '='].includes(tokenLabel(next))) {
          previous = next
          continue
        } else {
          fail('EMBED_BUNDLE_UNSAFE', `Bundle contains forbidden ES module ${label}`)
        }
      } else if (FORBIDDEN_CALLS.has(token.value)) {
        const next = scanner.getToken()
        if (tokenLabel(previous) === '.' || tokenLabel(previous) === '?.') {
          pending = next
        } else if (tokenLabel(next) === '(') {
          const after = readAfterBalancedParentheses(scanner)
          if (tokenLabel(after) !== '{') {
            fail(
              'EMBED_BUNDLE_UNSAFE',
              `Bundle contains forbidden ${FORBIDDEN_CALLS.get(token.value)}`
            )
          }
          previous = after
          continue
        } else {
          pending = next
        }
      }

      previous = token
    }
  } catch (error) {
    if (error instanceof EmbedBundleError) throw error
    fail('EMBED_BUNDLE_UNSAFE', 'Bundle is not valid ECMAScript')
  }
}

function assertSafeStylesheet(bytes) {
  let source
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    fail('EMBED_BUNDLE_UNSAFE', 'Stylesheet is not exact UTF-8')
  }
  if (
    /@import\b|url\s*\(\s*["']?(?:https?:|data:text\/html|javascript:)|expression\s*\(/i.test(
      source
    )
  ) {
    fail('EMBED_BUNDLE_UNSAFE', 'Stylesheet contains a remote or executable reference')
  }
}

function normalizeAssets(assetFiles) {
  if (!Array.isArray(assetFiles)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Asset allowlist must be an array')
  }
  const normalized = assetFiles.map((asset, index) => {
    exactKeys(asset, ['assetId', 'bytes', 'file', 'mimeType'], `assetFiles[${index}]`)
    if (!ASSET_ID_PATTERN.test(asset.assetId) || !Buffer.isBuffer(asset.bytes)) {
      fail('EMBED_BUNDLE_MANIFEST_INVALID', `assetFiles[${index}] identity is invalid`)
    }
    const file = assertRelativeFile(asset.file, `assetFiles[${index}].file`)
    if (!file.startsWith('assets/') || !ALLOWED_ASSET_MIME_TYPES.has(asset.mimeType)) {
      fail('EMBED_BUNDLE_MANIFEST_INVALID', `assetFiles[${index}] is executable or not allowed`)
    }
    if (asset.mimeType === 'text/css') assertSafeStylesheet(asset.bytes)
    return {
      assetId: asset.assetId,
      file,
      mimeType: asset.mimeType,
      sha256: sha256(asset.bytes),
      size: asset.bytes.length
    }
  })
  const identities = normalized.map((asset) => asset.assetId)
  const files = normalized.map((asset) => asset.file)
  if (new Set(identities).size !== identities.length || new Set(files).size !== files.length) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Asset identities and files must be unique')
  }
  const sorted = [...normalized].sort((left, right) =>
    compareCodePoints(left.assetId, right.assetId)
  )
  if (sorted.some((asset, index) => asset.assetId !== normalized[index].assetId)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Asset allowlist must be canonically ordered')
  }
  return normalized
}

export function createEmbedBundleManifest({
  assetFiles,
  bridgeVersion,
  bundleBytes,
  bundleFile,
  lifecycleVersion,
  operationCatalog,
  operationSchemaRegistry,
  patches,
  source,
  sourceLockDigest
}) {
  assertSource(source)
  if (!SHA256_PATTERN.test(sourceLockDigest)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Source lock digest is not exact')
  }
  assertPatches(patches)
  assertOperationAuthority(operationCatalog, operationSchemaRegistry)
  assertPositiveInteger(bridgeVersion, 'bridgeVersion')
  assertPositiveInteger(lifecycleVersion, 'lifecycleVersion')
  assertSafeBundle(bundleBytes, bundleFile)
  const assets = normalizeAssets(assetFiles)

  return {
    schemaVersion: 1,
    format: FORMAT,
    source: structuredClone(source),
    sourceLockDigest,
    patches: structuredClone(patches),
    operationCatalog: structuredClone(operationCatalog),
    operationSchemaRegistry: structuredClone(operationSchemaRegistry),
    bundle: {
      file: bundleFile,
      sha256: sha256(bundleBytes),
      size: bundleBytes.length
    },
    bridgeVersion,
    lifecycleVersion,
    assets
  }
}

function validateManifestShape(manifest) {
  exactKeys(
    manifest,
    [
      'schemaVersion',
      'format',
      'source',
      'sourceLockDigest',
      'patches',
      'operationCatalog',
      'operationSchemaRegistry',
      'bundle',
      'bridgeVersion',
      'lifecycleVersion',
      'assets'
    ],
    'manifest'
  )
  if (manifest.schemaVersion !== 1 || manifest.format !== FORMAT) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Manifest version or format is unsupported')
  }
  assertOperationAuthority(manifest.operationCatalog, manifest.operationSchemaRegistry)
  exactKeys(manifest.bundle, ['file', 'sha256', 'size'], 'manifest.bundle')
  if (
    manifest.bundle.file !== BUNDLE_FILE ||
    !SHA256_PATTERN.test(manifest.bundle.sha256) ||
    !Number.isSafeInteger(manifest.bundle.size) ||
    manifest.bundle.size <= 0
  ) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Manifest bundle identity is invalid')
  }
  if (!Array.isArray(manifest.assets)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Manifest assets must be an array')
  }
  for (const [index, asset] of manifest.assets.entries()) {
    exactKeys(asset, ['assetId', 'file', 'mimeType', 'sha256', 'size'], `manifest.assets[${index}]`)
    if (
      !ASSET_ID_PATTERN.test(asset.assetId) ||
      !assertRelativeFile(asset.file, `manifest.assets[${index}].file`) ||
      !asset.file.startsWith('assets/') ||
      !ALLOWED_ASSET_MIME_TYPES.has(asset.mimeType) ||
      !SHA256_PATTERN.test(asset.sha256) ||
      !Number.isSafeInteger(asset.size) ||
      asset.size < 0
    ) {
      fail('EMBED_BUNDLE_MANIFEST_INVALID', `manifest.assets[${index}] is invalid`)
    }
  }
}

export function verifyEmbedBundleOutput(input) {
  if (!isPlainObject(input) || !isPlainObject(input.manifest)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Bundle verification input is incomplete')
  }
  validateManifestShape(input.manifest)
  const expected = createEmbedBundleManifest(input)
  if (
    input.manifest.bundle.sha256 !== expected.bundle.sha256 ||
    input.manifest.bundle.size !== expected.bundle.size
  ) {
    fail('EMBED_BUNDLE_DIGEST_MISMATCH', 'Bundle bytes do not match the manifest')
  }
  if (canonicalJson(input.manifest) !== canonicalJson(expected)) {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Bundle manifest does not match exact inputs')
  }
  return structuredClone(input.manifest)
}

function parseFlag(argument, prefix) {
  return argument.startsWith(prefix) ? argument.slice(prefix.length) : null
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('EMBED_CLI_INVALID', 'Arguments must be strings')
  }
  if (argv.length === 1) {
    const manifest = parseFlag(argv[0], '--verify=')
    if (manifest && path.isAbsolute(manifest) && !manifest.includes('\0')) {
      return { manifest, mode: 'verify' }
    }
  }
  if (argv.length !== 4) {
    fail('EMBED_CLI_INVALID', 'Build requires platform, arch, offline, and output')
  }
  let platform = null
  let arch = null
  let output = null
  let offline = false
  for (const argument of argv) {
    const nextPlatform = parseFlag(argument, '--platform=')
    const nextArch = parseFlag(argument, '--arch=')
    const nextOutput = parseFlag(argument, '--output=')
    if (nextPlatform !== null && platform === null) platform = nextPlatform
    else if (nextArch !== null && arch === null) arch = nextArch
    else if (nextOutput !== null && output === null) output = nextOutput
    else if (argument === '--offline' && !offline) offline = true
    else fail('EMBED_CLI_INVALID', 'Unknown or duplicate build argument')
  }
  if (
    !offline ||
    !ALLOWED_TARGETS.has(`${platform}-${arch}`) ||
    typeof output !== 'string' ||
    !path.isAbsolute(output) ||
    output.includes('\0')
  ) {
    fail('EMBED_CLI_INVALID', 'Build target or output is invalid')
  }
  return { arch, mode: 'build', offline: true, output, platform }
}

function listImmediateBuildFiles(root, current = '') {
  const directory = current === '' ? root : path.join(root, current)
  const entries = fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => compareCodePoints(left.name, right.name))
  const files = []
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      fail('EMBED_BUNDLE_OUTPUT_INVALID', 'Build output may not contain symlinks')
    }
    const relative = current === '' ? entry.name : `${current}/${entry.name}`
    if (entry.isDirectory()) files.push(...listImmediateBuildFiles(root, relative))
    else if (entry.isFile()) files.push(relative)
    else fail('EMBED_BUNDLE_OUTPUT_INVALID', 'Build output contains a non-file entry')
  }
  return files
}

export function assetIdFor(file, bytes, mimeType) {
  if (
    mimeType === 'text/css' &&
    /^assets\/paperclip-embed(?:-[A-Za-z0-9_-]+)?\.css$/u.test(file)
  ) {
    return 'paperclip.embed.styles'
  }
  const family = mimeType.startsWith('font/') ? 'font' : 'image'
  return `paperclip.${family}.${sha256(bytes).slice(0, 32)}`
}

function collectBuildOutput(buildRoot) {
  const files = listImmediateBuildFiles(buildRoot)
  if (!files.includes(BUNDLE_FILE)) {
    fail('EMBED_BUNDLE_OUTPUT_INVALID', 'Build did not produce the fixed IIFE')
  }
  const executableSidecars = files.filter(
    (file) => file !== BUNDLE_FILE && /\.(?:c?js|mjs|html?|wasm|map)$/i.test(file)
  )
  if (executableSidecars.length > 0) {
    fail('EMBED_BUNDLE_OUTPUT_INVALID', 'Build produced an executable chunk or sidecar')
  }
  const assetFiles = files
    .filter((file) => file !== BUNDLE_FILE)
    .map((file) => {
      const extension = path.posix.extname(file).toLowerCase()
      const mimeType = MIME_BY_EXTENSION[extension]
      if (!mimeType || !file.startsWith('assets/')) {
        fail('EMBED_BUNDLE_OUTPUT_INVALID', 'Build produced an unallowlisted asset')
      }
      const bytes = fs.readFileSync(path.join(buildRoot, ...file.split('/')))
      return { assetId: assetIdFor(file, bytes, mimeType), bytes, file, mimeType }
    })
    .sort((left, right) => compareCodePoints(left.assetId, right.assetId))
  return {
    assetFiles,
    bundleBytes: fs.readFileSync(path.join(buildRoot, BUNDLE_FILE)),
    bundleFile: BUNDLE_FILE
  }
}

function defaultRunner(invocation) {
  const child = spawnSync(invocation.command, invocation.argv, {
    ...invocation.options,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: false
  })
  return {
    exitCode: Number.isInteger(child.status) ? child.status : 1,
    stderr: child.stderr ?? child.error?.message ?? '',
    stdout: child.stdout ?? ''
  }
}

export function createEmbedViteConfigSource({ buildRoot, workspaceRoot }) {
  const uiRoot = path.join(workspaceRoot, 'ui')
  const entry = path.join(uiRoot, 'src/embed.tsx')
  const executableConstructorGuard = [
    'function __githavePaperclipExecutableConstructorDisabled(){',
    'const error=new Error("Executable constructors are disabled in the GitHave Paperclip embed");',
    'error.code="EMBEDDED_EXECUTABLE_CONSTRUCTOR_DISABLED";',
    'throw error;',
    '}',
    'Object.defineProperty(__githavePaperclipExecutableConstructorDisabled.prototype,"toString",{',
    'value:(function(){}).toString,configurable:false,enumerable:false,writable:false',
    '});',
    'const __githavePaperclipForbiddenBlob=__githavePaperclipExecutableConstructorDisabled;',
    'const __githavePaperclipForbiddenFunction=__githavePaperclipExecutableConstructorDisabled;'
  ].join('')
  const browserTransportGuard = [
    'const __githavePaperclipBrowserTransportDisabled=()=>{',
    'const error=new Error("Browser transport is disabled in the GitHave Paperclip embed");',
    'error.code="EMBEDDED_BROWSER_TRANSPORT_DISABLED";',
    'throw error;',
    '};',
    'const __githavePaperclipForbiddenFetch=__githavePaperclipBrowserTransportDisabled;',
    'const __githavePaperclipForbiddenWebSocket=__githavePaperclipBrowserTransportDisabled;',
    'const __githavePaperclipForbiddenEventSource=__githavePaperclipBrowserTransportDisabled;'
  ].join('')
  const runtimeGuards = `${executableConstructorGuard}${browserTransportGuard}`
  return [
    "import path from 'node:path'",
    "import { defineConfig } from 'vite'",
    "import react from '@vitejs/plugin-react'",
    "import tailwindcss from '@tailwindcss/vite'",
    '',
    'export default defineConfig({',
    `  root: ${JSON.stringify(uiRoot)},`,
    '  publicDir: false,',
    '  plugins: [',
    '    react(),',
    '    tailwindcss(),',
    '    {',
    '      name: "githave-close-unresolved-dynamic-imports",',
    '      renderDynamicImport({ targetModuleId }) {',
    '        if (targetModuleId !== null) return null',
    '        return {',
    '          left: "(void (",',
    '          right: "), Promise.reject(Object.assign(new Error(\\"Dynamic imports are disabled in the GitHave Paperclip embed\\"), { code: \\"EMBEDDED_DYNAMIC_IMPORT_DISABLED\\" })))"',
    '        }',
    '      }',
    '    }',
    '  ],',
    '  esbuild: { drop: ["console", "debugger"], legalComments: "none" },',
    '  define: {',
    '    "process.env": JSON.stringify({ NODE_ENV: "production" }),',
    '    process: JSON.stringify({ env: { NODE_ENV: "production" } }),',
    '    self: "globalThis",',
    '    Blob: "__githavePaperclipForbiddenBlob",',
    '    Function: "__githavePaperclipForbiddenFunction",',
    '    fetch: "__githavePaperclipForbiddenFetch",',
    '    WebSocket: "__githavePaperclipForbiddenWebSocket",',
    '    EventSource: "__githavePaperclipForbiddenEventSource"',
    '  },',
    '  resolve: {',
    '    alias: {',
    `      '@': ${JSON.stringify(path.join(uiRoot, 'src'))},`,
    `      lexical: ${JSON.stringify(path.join(uiRoot, 'node_modules/lexical/dist/Lexical.mjs'))}`,
    '    }',
    '  },',
    '  build: {',
    `    outDir: ${JSON.stringify(buildRoot)},`,
    '    emptyOutDir: false,',
    '    minify: "esbuild",',
    '    sourcemap: false,',
    '    cssCodeSplit: false,',
    '    lib: {',
    `      entry: ${JSON.stringify(entry)},`,
    '      name: "GitHavePaperclipCore",',
    '      formats: ["iife"],',
    '      fileName: () => "paperclip-core.iife.js",',
    '      cssFileName: "paperclip-embed"',
    '    },',
    '    rollupOptions: {',
    '      output: {',
    `        intro: ${JSON.stringify(runtimeGuards)},`,
    '        inlineDynamicImports: true,',
    '        entryFileNames: "paperclip-core.iife.js",',
    '        assetFileNames: "assets/[name]-[hash][extname]"',
    '      }',
    '    }',
    '  }',
    '})',
    ''
  ].join('\n')
}

function buildEmbedBundleFromAuthority({
  authorityMode,
  outputRoot,
  patchedSource,
  repositoryRoot,
  runner = defaultRunner,
  sourceLock
}) {
  if (
    !['candidate', 'release'].includes(authorityMode) ||
    typeof repositoryRoot !== 'string' ||
    typeof outputRoot !== 'string' ||
    typeof runner !== 'function' ||
    !isPlainObject(sourceLock) ||
    !isPlainObject(patchedSource)
  ) {
    fail('EMBED_BUILD_INPUT_INVALID', 'Build inputs are incomplete')
  }
  const resolvedRepository = path.resolve(repositoryRoot)
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  try {
    exactKeys(
      patchedSource,
      ['schemaVersion', 'sourceLockDigest', 'status', 'workspaceRoot'],
      'patchedSource'
    )
  } catch {
    fail('EMBED_BUILD_INPUT_INVALID', 'Patched source receipt is not closed')
  }
  const expectedState = authorityMode === 'candidate' ? 'patching' : 'complete'
  const sourceLockPath =
    sourceLock.schemaVersion === 30 && sourceLock.lockEpoch === 30
      ? EPOCH_THIRTY_SOURCE_LOCK_PATH
      : sourceLock.schemaVersion === 29 && sourceLock.lockEpoch === 29
      ? EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
      : sourceLock.schemaVersion === 28 && sourceLock.lockEpoch === 28
      ? EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
      : sourceLock.schemaVersion === 27 && sourceLock.lockEpoch === 27
      ? EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
      : sourceLock.schemaVersion === 26 && sourceLock.lockEpoch === 26
      ? EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH
      : sourceLock.schemaVersion === 25 && sourceLock.lockEpoch === 25
        ? EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH
      : sourceLock.schemaVersion === 24 && sourceLock.lockEpoch === 24
        ? EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH
        : EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
  const runtimePatchPaths =
    sourceLockPath === EPOCH_THIRTY_SOURCE_LOCK_PATH
      ? EPOCH_THIRTY_RUNTIME_PATCH_PATHS
      : sourceLockPath === EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH
      ? EPOCH_TWENTY_NINE_RUNTIME_PATCH_PATHS
      : sourceLockPath === EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH
      ? EPOCH_TWENTY_EIGHT_RUNTIME_PATCH_PATHS
      : sourceLockPath === EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH
      ? EPOCH_TWENTY_SEVEN_RUNTIME_PATCH_PATHS
      : sourceLockPath === EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH
      ? EPOCH_TWENTY_SIX_RUNTIME_PATCH_PATHS
      : sourceLockPath === EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH
        ? EPOCH_TWENTY_FIVE_RUNTIME_PATCH_PATHS
      : sourceLockPath === EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH
        ? EPOCH_TWENTY_FOUR_RUNTIME_PATCH_PATHS
        : EPOCH_TWENTY_THREE_RUNTIME_PATCH_PATHS
  if (
    !(
      (sourceLock.schemaVersion === 23 && sourceLock.lockEpoch === 23) ||
      (sourceLock.schemaVersion === 24 && sourceLock.lockEpoch === 24) ||
      (sourceLock.schemaVersion === 25 && sourceLock.lockEpoch === 25) ||
      (sourceLock.schemaVersion === 26 && sourceLock.lockEpoch === 26) ||
      (sourceLock.schemaVersion === 27 && sourceLock.lockEpoch === 27) ||
      (sourceLock.schemaVersion === 28 && sourceLock.lockEpoch === 28) ||
      (sourceLock.schemaVersion === 29 && sourceLock.lockEpoch === 29) ||
      (sourceLock.schemaVersion === 30 && sourceLock.lockEpoch === 30)
    ) ||
    sourceLock.state !== expectedState ||
    patchedSource.schemaVersion !== 1 ||
    patchedSource.status !== 'verified' ||
    patchedSource.sourceLockDigest !== sourceLockDigest ||
    typeof patchedSource.workspaceRoot !== 'string'
  ) {
    fail(
      'EMBED_BUILD_INPUT_INVALID',
      authorityMode === 'candidate'
        ? 'Core authority candidate requires a verified supported patching source'
        : 'Build requires a verified supported complete source'
    )
  }
  try {
    validateSourceLock({
      lock: sourceLock,
      mode: authorityMode === 'candidate' ? 'patch-prefix' : 'release',
      repositoryRoot: resolvedRepository,
      sourceLockPath,
      through:
        authorityMode === 'candidate'
          ? path.basename(runtimePatchPaths.at(-1))
          : null
    })
  } catch {
    fail('EMBED_BUILD_INPUT_INVALID', 'Paperclip source authority did not validate')
  }
  const resolvedWorkspace = path.resolve(patchedSource.workspaceRoot)
  const resolvedOutput = path.resolve(outputRoot)
  let workspaceStats
  try {
    workspaceStats = fs.lstatSync(resolvedWorkspace)
  } catch {
    fail('EMBED_BUILD_INPUT_INVALID', 'Patched workspace is unavailable')
  }
  if (
    !workspaceStats.isDirectory() ||
    workspaceStats.isSymbolicLink() ||
    fs.existsSync(resolvedOutput)
  ) {
    fail('EMBED_BUILD_INPUT_INVALID', 'Patched workspace or output identity is invalid')
  }
  const entry = path.join(resolvedWorkspace, 'ui/src/embed.tsx')
  if (!fs.statSync(entry).isFile()) {
    fail('EMBED_BUILD_INPUT_INVALID', 'Patched embed entry is unavailable')
  }
  fs.mkdirSync(path.dirname(resolvedOutput), { recursive: true, mode: 0o755 })
  const buildRoot = fs.mkdtempSync(path.join(path.dirname(resolvedOutput), '.paperclip-embed-'))
  const configPath = path.join(
    resolvedWorkspace,
    'ui',
    `.githave-paperclip-embed-${process.pid}-${crypto.randomBytes(12).toString('hex')}.mjs`
  )
  let renamed = false
  try {
    fs.writeFileSync(
      configPath,
      createEmbedViteConfigSource({ buildRoot, workspaceRoot: resolvedWorkspace }),
      {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600
      }
    )
    const result = runner({
      argv: [
        path.join(resolvedRepository, 'scripts/paperclip/bootstrap-pnpm.mjs'),
        '--mode=offline',
        '--',
        '--dir',
        path.join(resolvedWorkspace, 'ui'),
        'exec',
        'vite',
        'build',
        '--config',
        configPath,
        '--mode',
        'production'
      ],
      command: process.execPath,
      options: { cwd: resolvedWorkspace }
    })
    if (!isPlainObject(result) || result.exitCode !== 0) {
      fail('EMBED_BUILD_FAILED', 'Pinned offline IIFE build failed')
    }
    const output = collectBuildOutput(buildRoot)
    const manifest = createEmbedBundleManifest({
      ...output,
      bridgeVersion: 1,
      lifecycleVersion: 1,
      operationCatalog: sourceLock.operationCatalog,
      operationSchemaRegistry: sourceLock.operationSchemaRegistry,
      patches: sourceLock.patches,
      source: {
        commit: sourceLock.source.commit,
        tree: sourceLock.source.tree
      },
      sourceLockDigest
    })
    fs.writeFileSync(path.join(buildRoot, MANIFEST_FILE), `${canonicalJson(manifest)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o644
    })
    verifyEmbedBundleDirectory(buildRoot)
    fs.renameSync(buildRoot, resolvedOutput)
    renamed = true
    return {
      bundleSha256: manifest.bundle.sha256,
      manifest,
      manifestSha256: sha256(canonicalJson(manifest)),
      outputRoot: resolvedOutput,
      status: authorityMode === 'candidate' ? 'authority_candidate_verified' : 'verified'
    }
  } finally {
    try {
      fs.rmSync(configPath, { force: true })
    } finally {
      if (!renamed) fs.rmSync(buildRoot, { force: true, recursive: true })
    }
  }
}

export function buildCoreAuthorityCandidate(input) {
  return buildEmbedBundleFromAuthority({ ...input, authorityMode: 'candidate' })
}

export function buildEmbedBundle(input) {
  return buildEmbedBundleFromAuthority({ ...input, authorityMode: 'release' })
}

export function verifyEmbedBundleDirectory(root) {
  const resolvedRoot = path.resolve(root)
  const manifestPath = path.join(resolvedRoot, MANIFEST_FILE)
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    fail('EMBED_BUNDLE_MANIFEST_INVALID', 'Embed manifest is unavailable or invalid JSON')
  }
  validateManifestShape(manifest)
  const expectedFiles = new Set([
    MANIFEST_FILE,
    manifest.bundle.file,
    ...manifest.assets.map((asset) => asset.file)
  ])
  const actualFiles = listImmediateBuildFiles(resolvedRoot)
  if (
    actualFiles.length !== expectedFiles.size ||
    actualFiles.some((file) => !expectedFiles.has(file))
  ) {
    fail('EMBED_BUNDLE_OUTPUT_INVALID', 'Embed output contains a missing or unmanifested file')
  }
  const assetFiles = manifest.assets.map((asset) => ({
    assetId: asset.assetId,
    bytes: fs.readFileSync(path.join(resolvedRoot, ...asset.file.split('/'))),
    file: asset.file,
    mimeType: asset.mimeType
  }))
  return verifyEmbedBundleOutput({
    assetFiles,
    bridgeVersion: manifest.bridgeVersion,
    bundleBytes: fs.readFileSync(path.join(resolvedRoot, manifest.bundle.file)),
    bundleFile: manifest.bundle.file,
    lifecycleVersion: manifest.lifecycleVersion,
    manifest,
    operationCatalog: manifest.operationCatalog,
    operationSchemaRegistry: manifest.operationSchemaRegistry,
    patches: manifest.patches,
    source: manifest.source,
    sourceLockDigest: manifest.sourceLockDigest
  })
}

async function main() {
  const selection = parseArguments(process.argv.slice(2))
  if (selection.mode === 'verify') {
    const manifest = verifyEmbedBundleDirectory(path.dirname(selection.manifest))
    if (path.join(path.dirname(selection.manifest), MANIFEST_FILE) !== selection.manifest) {
      fail('EMBED_CLI_INVALID', 'Verifier requires the fixed manifest filename')
    }
    process.stdout.write(
      `${JSON.stringify({
        bundleSha256: manifest.bundle.sha256,
        manifestSha256: sha256(canonicalJson(manifest)),
        status: 'verified'
      })}\n`
    )
    return
  }
  fail(
    'EMBED_BUILD_REQUIRES_PATCHED_WORKSPACE',
    'Production build is invoked by the offline runtime assembler with a verified patched workspace'
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'EMBED_BUILD_FAILED', message: error?.message })}\n`
    )
    process.exitCode = 1
  })
}
