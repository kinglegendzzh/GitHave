#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PAPERCLIP_REMOTE = 'https://github.com/paperclipai/paperclip.git'
export const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
export const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
export const PINNED_PNPM_VERSION = '9.15.4'
export const PINNED_NODE_RANGE = '>=20'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const PATCH_BASENAME_PATTERN = /^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.patch$/
const SOURCE_STATES = new Set(['acquiring', 'patching', 'complete'])
const REQUIRED_PATCH_BASENAMES = Object.freeze([
  '0001-embedded-policy.patch',
  '0002-embedded-guard.patch',
  '0003-ui-embed-entry.patch',
  '0004-ui-host-adapters.patch',
  '0005-board-chat-policy.patch',
  '0006-executable-plugin-policy.patch',
  '0007-no-auto-workspace-triggers.patch'
])
const OPTIONAL_SKILL_PATCH = '0008-skill-import-copy.patch'
const LOCKED_OPERATION_TRANSPORT_PATCH = '1001-locked-operation-transport.patch'
const WORLD_LIFECYCLE_ADAPTER_PATCH = '1002-world-lifecycle-adapter.patch'
const WORLD_ROUTER_ISOLATION_PATCH = '1003-world-router-isolation.patch'
const EMBEDDED_WORKSPACE_UI_PATCH = '1004-embedded-workspace-ui.patch'
const WORKSPACE_ROUTE_ISOLATION_PATCH = '1005-workspace-route-isolation.patch'
const LITERAL_OPERATION_CALLSITES_PATCH = '1006-literal-operation-callsites.patch'
const EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH = '1007-embedded-managed-cli-engine-policy.patch'
const VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH = '1008-verified-cli-executable-authority.patch'
const MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH = '1009-managed-workspace-session-continuity.patch'
const HELD_CLI_SPAWN_CUSTODY_PATCH = '1010-held-cli-spawn-custody.patch'
const HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH = '1011-held-cli-environment-probe-custody.patch'
const HELD_CLI_CUSTODY_BASENAME_PATCH = '1012-held-cli-custody-basename.patch'
const UPSTREAM_APP_RESTORE_PATCH = '1013-upstream-app-restore.patch'
const TRUSTED_BOOTSTRAP_CONTEXT_PATCH = '1014-trusted-bootstrap-context.patch'
const EMBEDDED_API_ADAPTER_PATCH = '1015-embedded-api-adapter.patch'
const EMBEDDED_QUERY_SEMANTICS_PATCH = '1016-embedded-query-semantics.patch'
const EMBEDDED_CAPABILITY_PROFILE_PATCH = '1017-embedded-capability-profile.patch'
const EMBEDDED_FIRST_USE_PATCH = '1018-embedded-first-use.patch'
const EMBEDDED_CORE_I18N_PATCH = '1019-embedded-core-i18n.patch'
const EMBEDDED_THEME_BRIDGE_PATCH = '1020-embedded-theme-bridge.patch'
const EMBEDDED_ISSUES_CORE_CLOSURE_PATCH = '1021-embedded-issues-core-closure.patch'
const EMBEDDED_ISSUES_OPERATION_AUTHORITY_PATCH = '1022-embedded-issues-operation-authority.patch'
const EMBEDDED_CORE_VIEWS_CLOSURE_PATCH = '1023-embedded-core-views-closure.patch'
const EPOCH_ONE_PATCH_BASENAMES = Object.freeze([...REQUIRED_PATCH_BASENAMES, OPTIONAL_SKILL_PATCH])
const EPOCH_TWO_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_ONE_PATCH_BASENAMES,
  LOCKED_OPERATION_TRANSPORT_PATCH
])
const EPOCH_THREE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWO_PATCH_BASENAMES,
  WORLD_LIFECYCLE_ADAPTER_PATCH
])
const EPOCH_FOUR_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_THREE_PATCH_BASENAMES,
  WORLD_ROUTER_ISOLATION_PATCH
])
const EPOCH_FIVE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_FOUR_PATCH_BASENAMES,
  EMBEDDED_WORKSPACE_UI_PATCH
])
const EPOCH_SIX_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_FIVE_PATCH_BASENAMES,
  WORKSPACE_ROUTE_ISOLATION_PATCH
])
const EPOCH_SEVEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_SIX_PATCH_BASENAMES,
  LITERAL_OPERATION_CALLSITES_PATCH
])
const EPOCH_EIGHT_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_SEVEN_PATCH_BASENAMES,
  EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH
])
const EPOCH_NINE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_EIGHT_PATCH_BASENAMES,
  VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH
])
const EPOCH_TEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_NINE_PATCH_BASENAMES,
  MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH
])
const EPOCH_ELEVEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TEN_PATCH_BASENAMES,
  HELD_CLI_SPAWN_CUSTODY_PATCH
])
const EPOCH_TWELVE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_ELEVEN_PATCH_BASENAMES,
  HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH
])
const EPOCH_THIRTEEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWELVE_PATCH_BASENAMES,
  HELD_CLI_CUSTODY_BASENAME_PATCH
])
const EPOCH_FOURTEEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_THIRTEEN_PATCH_BASENAMES,
  UPSTREAM_APP_RESTORE_PATCH,
  TRUSTED_BOOTSTRAP_CONTEXT_PATCH,
  EMBEDDED_API_ADAPTER_PATCH,
  EMBEDDED_QUERY_SEMANTICS_PATCH,
  EMBEDDED_CAPABILITY_PROFILE_PATCH,
  EMBEDDED_FIRST_USE_PATCH,
  EMBEDDED_CORE_I18N_PATCH,
  EMBEDDED_THEME_BRIDGE_PATCH,
  EMBEDDED_ISSUES_CORE_CLOSURE_PATCH,
  EMBEDDED_ISSUES_OPERATION_AUTHORITY_PATCH,
  EMBEDDED_CORE_VIEWS_CLOSURE_PATCH
])
const EPOCH_FIFTEEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_FOURTEEN_PATCH_BASENAMES,
  '1024-core-remediation.patch',
  '1025-embedded-surface-remediation.patch',
])
const EPOCH_SIXTEEN_PATCH_BASENAMES = EPOCH_FIFTEEN_PATCH_BASENAMES
const EMBEDDED_LOCALE_FALLBACK_PATCH = '1026-embedded-locale-fallback.patch'
const EPOCH_SEVENTEEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_SIXTEEN_PATCH_BASENAMES,
  EMBEDDED_LOCALE_FALLBACK_PATCH
])
const EPOCH_EIGHTEEN_PATCH_BASENAMES = EPOCH_SEVENTEEN_PATCH_BASENAMES
const EPOCH_NINETEEN_PATCH_BASENAMES = EPOCH_EIGHTEEN_PATCH_BASENAMES
const EMBEDDED_ISSUE_DIALOG_CLOSE_PATCH = '1027-embedded-issue-dialog-close.patch'
const EPOCH_TWENTY_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_NINETEEN_PATCH_BASENAMES,
  EMBEDDED_ISSUE_DIALOG_CLOSE_PATCH
])
const EMBEDDED_CLAUDE_STRICT_TOOL_SURFACE_PATCH =
  '1028-embedded-claude-strict-tool-surface.patch'
const EPOCH_TWENTY_ONE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_PATCH_BASENAMES,
  EMBEDDED_CLAUDE_STRICT_TOOL_SURFACE_PATCH
])
const EPOCH_TWENTY_TWO_PATCH_BASENAMES = EPOCH_TWENTY_ONE_PATCH_BASENAMES
const EMBEDDED_CORE_UX_POLISH_PATCH = '1029-embedded-core-ux-polish.patch'
const EPOCH_TWENTY_THREE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_TWO_PATCH_BASENAMES,
  EMBEDDED_CORE_UX_POLISH_PATCH
])
const EMBEDDED_PRODUCTION_CORE_PATCH = '1030-embedded-production-core.patch'
const EMBEDDED_CORE_VISUAL_SYSTEM_PATCH = '1031-embedded-core-visual-system.patch'
const EPOCH_TWENTY_FOUR_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_THREE_PATCH_BASENAMES,
  EMBEDDED_PRODUCTION_CORE_PATCH,
  EMBEDDED_CORE_VISUAL_SYSTEM_PATCH
])
const EMBEDDED_DUAL_MODE_SHELL_PATCH = '1032-embedded-dual-mode-shell.patch'
const EPOCH_TWENTY_FIVE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_FOUR_PATCH_BASENAMES,
  EMBEDDED_DUAL_MODE_SHELL_PATCH
])
const EMBEDDED_NATIVE_PROFESSIONAL_MODE_PATCH = '1033-embedded-native-professional-mode.patch'
const EPOCH_TWENTY_SIX_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_FIVE_PATCH_BASENAMES,
  EMBEDDED_NATIVE_PROFESSIONAL_MODE_PATCH
])
const PROFESSIONAL_UI_LOCALE_BOOTSTRAP_PATCH = '1034-professional-ui-locale-bootstrap.patch'
const EMBEDDED_SIMPLE_MODE_HARDENING_PATCH = '1035-embedded-simple-mode-hardening.patch'
const EMBEDDED_SIMPLE_MODE_ISOLATION_PATCH = '1036-embedded-simple-mode-isolation.patch'
const EPOCH_TWENTY_SEVEN_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_SIX_PATCH_BASENAMES,
  PROFESSIONAL_UI_LOCALE_BOOTSTRAP_PATCH,
  EMBEDDED_SIMPLE_MODE_HARDENING_PATCH,
  EMBEDDED_SIMPLE_MODE_ISOLATION_PATCH
])
const EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V4_PATCH =
  '1037-embedded-simple-mode-visual-system-v4.patch'
const EPOCH_TWENTY_EIGHT_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_SEVEN_PATCH_BASENAMES,
  EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V4_PATCH
])
const EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V5_PATCH =
  '1038-embedded-simple-mode-visual-system-v5.patch'
const EPOCH_TWENTY_NINE_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_EIGHT_PATCH_BASENAMES,
  EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V5_PATCH
])
const EMBEDDED_SIMPLE_DASHBOARD_I18N_V6_PATCH =
  '1039-embedded-simple-dashboard-i18n-v6.patch'
const EPOCH_THIRTY_PATCH_BASENAMES = Object.freeze([
  ...EPOCH_TWENTY_NINE_PATCH_BASENAMES,
  EMBEDDED_SIMPLE_DASHBOARD_I18N_V6_PATCH
])
const EPOCH_ONE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-1.json'
const EPOCH_TWO_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-2.json'
const EPOCH_THREE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-3.json'
const EPOCH_FOUR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-4.json'
const EPOCH_FIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-5.json'
const EPOCH_SIX_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-6.json'
const EPOCH_SEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-7.json'
const EPOCH_EIGHT_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-8.json'
const EPOCH_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-9.json'
const EPOCH_TEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-10.json'
const EPOCH_ELEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-11.json'
const EPOCH_TWELVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-12.json'
const EPOCH_THIRTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-13.json'
const EPOCH_FOURTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-14.json'
const EPOCH_FIFTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-15.json'
const EPOCH_SIXTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-16.json'
const EPOCH_SEVENTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-17.json'
const EPOCH_EIGHTEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-18.json'
const EPOCH_NINETEEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-19.json'
const EPOCH_TWENTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-20.json'
const EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-21.json'
const EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-22.json'
const EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-23.json'
const EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-24.json'
const EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-25.json'
const EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-26.json'
const EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-27.json'
const EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-28.json'
const EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-29.json'
const EPOCH_THIRTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const EPOCH_ONE_OPERATION_CATALOG_ARCHIVE_PATH =
  'vendor/paperclip/source-locks/epoch-1.operation-catalog.json'
const EPOCH_TWO_THROUGH_THIRTEEN_OPERATION_CATALOG_ARCHIVE_PATH =
  'vendor/paperclip/source-locks/epoch-2-through-13.operation-catalog.json'
const EPOCH_TWO_THROUGH_THIRTEEN_OPERATION_SCHEMA_ARCHIVE_PATH =
  'vendor/paperclip/source-locks/epoch-2-through-13.operation-schemas.json'
const EPOCH_FOURTEEN_OPERATION_CATALOG_ARCHIVE_PATH =
  'vendor/paperclip/source-locks/epoch-14.operation-catalog.json'
const EPOCH_FOURTEEN_OPERATION_SCHEMA_ARCHIVE_PATH =
  'vendor/paperclip/source-locks/epoch-14.operation-schemas.json'
const EPOCH_FIFTEEN_THROUGH_TWENTY_ONE_OPERATION_SCHEMA_ARCHIVE_PATH =
  'vendor/paperclip/source-locks/epoch-15-through-21.operation-schemas.json'
const EPOCH_FIFTEEN_THROUGH_TWENTY_ONE_OPERATION_CATALOG_AUTHORITY_PATH =
  'specs/012-paperclip-product-parity/evidence/epoch-20-core-authority/paperclip-transport-operations.json'
const EPOCH_TWENTY_TWO_THROUGH_TWENTY_THREE_OPERATION_CATALOG_AUTHORITY_PATH =
  'specs/012-paperclip-product-parity/evidence/epoch-23-core-authority/paperclip-transport-operations.json'
const EPOCH_TWENTY_TWO_THROUGH_TWENTY_THREE_OPERATION_SCHEMA_AUTHORITY_PATH =
  'specs/012-paperclip-product-parity/evidence/epoch-23-core-authority/paperclip-transport-schemas.json'
const CORE_AUTHORITY_ARTIFACT_KINDS = Object.freeze([
  'iife',
  'stylesheet',
  'profile',
  'operation-catalog',
  'operation-schema-registry',
  'projector',
  'ui-callsite-closure',
  'server-route-closure',
  'sbom',
  'license'
])
const EPOCH_ONE_RAW_SHA256 = '78bacaf54d9ef5e084c93de5bf54ec59902ebb5778d2bd12cf2905689a294ce6'
const EPOCH_TWO_RAW_SHA256 = '0772284fb9e87f77a038e8db41bf1c8aba58f4d77a75384bab29dd9ad0b49695'
const EPOCH_THREE_RAW_SHA256 = '49f89aaab6fc2cd26b9dcee7bb65043a34e2c8ef54efeb587674058606b71f9f'
const EPOCH_FOUR_RAW_SHA256 = '56cb7b8ff520716ffa403dbac1edce2d4dacbd3a37cce33967d2ae39a59b32b2'
const EPOCH_FIVE_RAW_SHA256 = 'e1ac09026a585a1c27acd9a98eca84983c2d9dec26c6c3fc8849a25cfc6e06f2'
const EPOCH_SIX_RAW_SHA256 = '574be0c70cef4627039347b6e9107437c52974d91ea6d6899f7540078cfbda1d'
const EPOCH_SEVEN_RAW_SHA256 = '2399de6c55e440436aaf1b0893565df866ccbaf462a2af23a11c3a235c61eec7'
const EPOCH_EIGHT_RAW_SHA256 = '40d7075efbae14d466323776c14895f563680b489818b1ff4d89ed9e897bd843'
const EPOCH_NINE_RAW_SHA256 = '77472556fdd6c6f5afa491739caf5121b149fd7e72e92d9dc4e1b6806ab8a1b7'
const EPOCH_TEN_RAW_SHA256 = '0119050224ee6bad741ab50597cd70b9f48ffe3b9a8c33f9422ec23ae6b5a6cf'
const EPOCH_ELEVEN_RAW_SHA256 = '319c2602ffa6a3db6a727a001233a1d6f35bba67fbc3dbac94f942ef66c90a83'
const EPOCH_TWELVE_RAW_SHA256 = '2a75d4b03edb29b10d0292cad9fba432892d3b09926ace21e9beb072af250388'
const EPOCH_THIRTEEN_RAW_SHA256 = '45428030de061a82bc50488e808af13dd91501856d9bdb84bc4c6d6cccdb1380'
const EPOCH_FOURTEEN_RAW_SHA256 = '5c1e0465f2f12b778827885b95f297231aa0c9668dcf50ad3a924a17fbf8811f'
const EPOCH_FIFTEEN_RAW_SHA256 = 'dd9c5aa7e801ed8fd177c2070bf98d18ededebbe729e19c9e0011ecea17c7c20'
const EPOCH_SIXTEEN_RAW_SHA256 = '77349ce8c47fa10349de8ea72c9a9b71dd65bd2e0c44fb170a0cefb84cef4730'
const EPOCH_SEVENTEEN_RAW_SHA256 = 'd696035437325dfb3309a98be25ca9850124fe2e2869f91b55aa615661e4a7e3'
const EPOCH_EIGHTEEN_RAW_SHA256 = '0103e0c49ff298943a957992ebdd30599bde9af338cf72a4bba19a8219ac41fa'
const EPOCH_NINETEEN_RAW_SHA256 = 'f764de4247207e4880f98fb91db371152b6e118bae188ce70ca2e80ac3bdc152'
const EPOCH_TWENTY_RAW_SHA256 = '4d4f776a3356fcb989069c4c0eaab2f81d30301a154f70fea7ee11ed0b55dcc1'
const EPOCH_TWENTY_ONE_RAW_SHA256 = '2cd72fc0569de93cc37505a8f1df622fba96a5216daea11388f2ae5558effc3e'
const EPOCH_TWENTY_TWO_RAW_SHA256 = '8d31ba9bd25b61db746fc39ddfe54d46001a353b213636946c0e403181c99ca0'
const EPOCH_TWENTY_THREE_RAW_SHA256 = '2665c4de5dff446cb1977351657fc988a3c0fe7a126d9eb20f2bb8f4dbe01e71'
const EPOCH_TWENTY_FOUR_RAW_SHA256 = '1eee82b7d7cc02bfb6460c152afce3cdec805425dc5f13b6f3bb30328c3a1ce9'
const EPOCH_TWENTY_FIVE_RAW_SHA256 = '198488816ddd4a8d26a0b40ece4cd37d599ec516a9e71e4648dec6e2533e7f26'
const EPOCH_TWENTY_SIX_RAW_SHA256 = '11ccb8b85e5ee19b2bf282dd657e7a95f931ecf19e5ca93b2f5640523265a42b'
const EPOCH_TWENTY_SEVEN_RAW_SHA256 = '4e5df8192dc0ac648b42af6a2906b54b245986e4245b35edee9b2cde1e3f401a'
const EPOCH_TWENTY_EIGHT_RAW_SHA256 = '6b611ba7e4f97bb1d3eb9709ca32012e78d9b3efce031b1956c0d09e3c4515f6'
const EPOCH_TWENTY_NINE_RAW_SHA256 = '77ff2d04fb1f8098b51d2303938c3673afc4e8eaf5e5c1a82d5eca4afa8f56a8'
const ALLOWED_SOURCE_LOCK_PATHS = new Set([
  EPOCH_ONE_SOURCE_LOCK_PATH,
  EPOCH_TWO_SOURCE_LOCK_PATH,
  EPOCH_THREE_SOURCE_LOCK_PATH,
  EPOCH_FOUR_SOURCE_LOCK_PATH,
  EPOCH_FIVE_SOURCE_LOCK_PATH,
  EPOCH_SIX_SOURCE_LOCK_PATH,
  EPOCH_SEVEN_SOURCE_LOCK_PATH,
  EPOCH_EIGHT_SOURCE_LOCK_PATH,
  EPOCH_NINE_SOURCE_LOCK_PATH,
  EPOCH_TEN_SOURCE_LOCK_PATH,
  EPOCH_ELEVEN_SOURCE_LOCK_PATH,
  EPOCH_TWELVE_SOURCE_LOCK_PATH,
  EPOCH_THIRTEEN_SOURCE_LOCK_PATH,
  EPOCH_FOURTEEN_SOURCE_LOCK_PATH,
  EPOCH_FIFTEEN_SOURCE_LOCK_PATH,
  EPOCH_SIXTEEN_SOURCE_LOCK_PATH,
  EPOCH_SEVENTEEN_SOURCE_LOCK_PATH,
  EPOCH_EIGHTEEN_SOURCE_LOCK_PATH,
  EPOCH_NINETEEN_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH,
  EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH,
  EPOCH_THIRTY_SOURCE_LOCK_PATH
])
const COMMON_LOCK_KEYS = Object.freeze([
  'license',
  'pristine',
  'schemaVersion',
  'source',
  'state',
  'toolchain'
])
const EPOCH_TWO_COMMON_LOCK_KEYS = Object.freeze([...COMMON_LOCK_KEYS, 'lockEpoch', 'predecessor'])

class SourceLockError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'SourceLockError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new SourceLockError(code, message, report)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0
}

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function assertExactKeys(value, expectedKeys, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const expected = [...expectedKeys].sort(compareCodePoints)
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(code, `${label} has unknown or missing keys`)
  }
}

function requireRepositoryRelativePath(value, code, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    fail(code, `${label} must be a repository-relative POSIX path`)
  }
  const normalized = path.posix.normalize(value)
  if (normalized !== value || normalized === '..' || normalized.startsWith('../')) {
    fail(code, `${label} must not escape the repository`)
  }
  return normalized
}

function resolveWithin(root, relativePath, code, label) {
  const normalized = requireRepositoryRelativePath(relativePath, code, label)
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(resolvedRoot, ...normalized.split('/'))
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    fail(code, `${label} escaped the repository`)
  }
  return resolved
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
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
  fail('INVALID_SOURCE_LOCK', 'Source lock contains a non-canonical JSON value')
}

export function canonicalSourceLockDigest(lock) {
  return sha256Bytes(canonicalJson(lock))
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('INVALID_ARGUMENTS', 'Arguments must be an array of strings')
  }
  const sourceLockArguments = argv.filter((argument) => argument.startsWith('--source-lock='))
  if (sourceLockArguments.length > 1) {
    fail('INVALID_ARGUMENTS', 'Source-lock path must be supplied at most once')
  }
  if (sourceLockArguments.length === 1) {
    const sourceLockPath = sourceLockArguments[0].slice('--source-lock='.length)
    if (!ALLOWED_SOURCE_LOCK_PATHS.has(sourceLockPath)) {
      fail('INVALID_ARGUMENTS', 'Source-lock path is not in the fixed epoch allowlist')
    }
    const remaining = argv.filter((argument) => argument !== sourceLockArguments[0])
    const selection = parseArguments(remaining)
    return { ...selection, sourceLockPath }
  }
  if (argv.length === 0) return { mode: 'default', through: null }
  if (argv.length === 1 && argv[0] === '--mode=acquisition') {
    return { mode: 'acquisition', through: null }
  }
  if (argv.length === 1 && argv[0] === '--mode=release') {
    return { mode: 'release', through: null }
  }
  if (argv.length === 2 && argv[0] === '--mode=patch-prefix' && argv[1].startsWith('--through=')) {
    const through = argv[1].slice('--through='.length)
    if (!PATCH_BASENAME_PATTERN.test(through)) {
      fail('INVALID_ARGUMENTS', 'Patch-prefix mode requires an exact patch basename')
    }
    return { mode: 'patch-prefix', through }
  }
  fail(
    'INVALID_ARGUMENTS',
    'Use default, --mode=acquisition, --mode=patch-prefix --through=<patch>, or --mode=release'
  )
}

function isEpochTwoLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 2 && lock.lockEpoch === 2
}

function isEpochThreeLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 3 && lock.lockEpoch === 3
}

function isEpochFourLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 4 && lock.lockEpoch === 4
}

function isEpochFiveLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 5 && lock.lockEpoch === 5
}

function isEpochSixLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 6 && lock.lockEpoch === 6
}

function isEpochSevenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 7 && lock.lockEpoch === 7
}

function isEpochEightLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 8 && lock.lockEpoch === 8
}

function isEpochNineLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 9 && lock.lockEpoch === 9
}

function isEpochTenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 10 && lock.lockEpoch === 10
}

function isEpochElevenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 11 && lock.lockEpoch === 11
}

function isEpochTwelveLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 12 && lock.lockEpoch === 12
}

function isEpochThirteenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 13 && lock.lockEpoch === 13
}

function isEpochFourteenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 14 && lock.lockEpoch === 14
}

function isEpochFifteenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 15 && lock.lockEpoch === 15
}

function isEpochSixteenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 16 && lock.lockEpoch === 16
}

function isEpochSeventeenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 17 && lock.lockEpoch === 17
}

function isEpochEighteenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 18 && lock.lockEpoch === 18
}

function isEpochNineteenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 19 && lock.lockEpoch === 19
}

function isEpochTwentyLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 20 && lock.lockEpoch === 20
}

function isEpochTwentyOneLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 21 && lock.lockEpoch === 21
}

function isEpochTwentyTwoLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 22 && lock.lockEpoch === 22
}

function isEpochTwentyThreeLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 23 && lock.lockEpoch === 23
}

function isEpochTwentyFourLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 24 && lock.lockEpoch === 24
}

function isEpochTwentyFiveLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 25 && lock.lockEpoch === 25
}

function isEpochTwentySixLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 26 && lock.lockEpoch === 26
}

function isEpochTwentySevenLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 27 && lock.lockEpoch === 27
}

function isEpochTwentyEightLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 28 && lock.lockEpoch === 28
}

function isEpochTwentyNineLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 29 && lock.lockEpoch === 29
}

function isEpochThirtyLock(lock) {
  return isPlainObject(lock) && lock.schemaVersion === 30 && lock.lockEpoch === 30
}

function isSuccessorLock(lock) {
  return (
    isEpochTwoLock(lock) ||
    isEpochThreeLock(lock) ||
    isEpochFourLock(lock) ||
    isEpochFiveLock(lock) ||
    isEpochSixLock(lock) ||
    isEpochSevenLock(lock) ||
    isEpochEightLock(lock) ||
    isEpochNineLock(lock) ||
    isEpochTenLock(lock) ||
    isEpochElevenLock(lock) ||
    isEpochTwelveLock(lock) ||
    isEpochThirteenLock(lock) ||
    isEpochFourteenLock(lock) ||
    isEpochFifteenLock(lock) ||
    isEpochSixteenLock(lock) ||
    isEpochSeventeenLock(lock) ||
    isEpochEighteenLock(lock) ||
    isEpochNineteenLock(lock) ||
    isEpochTwentyLock(lock) ||
    isEpochTwentyOneLock(lock) ||
    isEpochTwentyTwoLock(lock) ||
    isEpochTwentyThreeLock(lock) ||
    isEpochTwentyFourLock(lock) ||
    isEpochTwentyFiveLock(lock) ||
    isEpochTwentySixLock(lock) ||
    isEpochTwentySevenLock(lock) ||
    isEpochTwentyEightLock(lock) ||
    isEpochTwentyNineLock(lock) ||
    isEpochThirtyLock(lock)
  )
}

function patchBasenamesForLock(lock) {
  if (isEpochThirtyLock(lock)) return EPOCH_THIRTY_PATCH_BASENAMES
  if (isEpochTwentyNineLock(lock)) return EPOCH_TWENTY_NINE_PATCH_BASENAMES
  if (isEpochTwentyEightLock(lock)) return EPOCH_TWENTY_EIGHT_PATCH_BASENAMES
  if (isEpochTwentySevenLock(lock)) return EPOCH_TWENTY_SEVEN_PATCH_BASENAMES
  if (isEpochTwentySixLock(lock)) return EPOCH_TWENTY_SIX_PATCH_BASENAMES
  if (isEpochTwentyFiveLock(lock)) return EPOCH_TWENTY_FIVE_PATCH_BASENAMES
  if (isEpochTwentyFourLock(lock)) return EPOCH_TWENTY_FOUR_PATCH_BASENAMES
  if (isEpochTwentyThreeLock(lock)) return EPOCH_TWENTY_THREE_PATCH_BASENAMES
  if (isEpochTwentyTwoLock(lock)) return EPOCH_TWENTY_TWO_PATCH_BASENAMES
  if (isEpochTwentyOneLock(lock)) return EPOCH_TWENTY_ONE_PATCH_BASENAMES
  if (isEpochTwentyLock(lock)) return EPOCH_TWENTY_PATCH_BASENAMES
  if (isEpochNineteenLock(lock)) return EPOCH_NINETEEN_PATCH_BASENAMES
  if (isEpochEighteenLock(lock)) return EPOCH_EIGHTEEN_PATCH_BASENAMES
  if (isEpochSeventeenLock(lock)) return EPOCH_SEVENTEEN_PATCH_BASENAMES
  if (isEpochSixteenLock(lock)) return EPOCH_SIXTEEN_PATCH_BASENAMES
  if (isEpochFifteenLock(lock)) return EPOCH_FIFTEEN_PATCH_BASENAMES
  if (isEpochFourteenLock(lock)) return EPOCH_FOURTEEN_PATCH_BASENAMES
  if (isEpochThirteenLock(lock)) return EPOCH_THIRTEEN_PATCH_BASENAMES
  if (isEpochTwelveLock(lock)) return EPOCH_TWELVE_PATCH_BASENAMES
  if (isEpochElevenLock(lock)) return EPOCH_ELEVEN_PATCH_BASENAMES
  if (isEpochTenLock(lock)) return EPOCH_TEN_PATCH_BASENAMES
  if (isEpochNineLock(lock)) return EPOCH_NINE_PATCH_BASENAMES
  if (isEpochEightLock(lock)) return EPOCH_EIGHT_PATCH_BASENAMES
  if (isEpochSevenLock(lock)) return EPOCH_SEVEN_PATCH_BASENAMES
  if (isEpochSixLock(lock)) return EPOCH_SIX_PATCH_BASENAMES
  if (isEpochFiveLock(lock)) return EPOCH_FIVE_PATCH_BASENAMES
  if (isEpochFourLock(lock)) return EPOCH_FOUR_PATCH_BASENAMES
  if (isEpochThreeLock(lock)) return EPOCH_THREE_PATCH_BASENAMES
  return isEpochTwoLock(lock) ? EPOCH_TWO_PATCH_BASENAMES : EPOCH_ONE_PATCH_BASENAMES
}

function collectPristineFiles(pristineRoot) {
  const files = []

  function visit(directory, prefix = '') {
    let entries
    try {
      entries = fs
        .readdirSync(directory, { withFileTypes: true })
        .sort((left, right) => compareCodePoints(left.name, right.name))
    } catch {
      fail('PRISTINE_DIGEST_MISMATCH', 'Pristine source tree is unavailable')
    }
    for (const entry of entries) {
      const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(absolutePath, relativePath)
        continue
      }
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(absolutePath)
        const resolvedTarget = path.resolve(path.dirname(absolutePath), target)
        if (
          target.length === 0 ||
          target.includes('\0') ||
          target.includes('\\') ||
          path.isAbsolute(target) ||
          (resolvedTarget !== pristineRoot &&
            !resolvedTarget.startsWith(`${pristineRoot}${path.sep}`))
        ) {
          fail(
            'PRISTINE_DIGEST_MISMATCH',
            `Pristine symlink escaped the source tree: ${relativePath}`
          )
        }
        files.push({ path: relativePath, target, type: 'symlink' })
        continue
      }
      if (!entry.isFile()) {
        fail('PRISTINE_DIGEST_MISMATCH', `Pristine entry is not a regular file: ${relativePath}`)
      }
      const bytes = fs.readFileSync(absolutePath)
      const stats = fs.lstatSync(absolutePath)
      files.push({
        executable: (stats.mode & 0o111) !== 0,
        path: relativePath,
        sha256: sha256Bytes(bytes),
        size: bytes.length,
        type: 'file'
      })
    }
  }

  visit(pristineRoot)
  return files.sort((left, right) => compareCodePoints(left.path, right.path))
}

function digestPristineBytes(pristineRoot, files) {
  const digest = crypto.createHash('sha256')
  for (const file of files) {
    digest.update(file.path, 'utf8')
    digest.update('\0')
    digest.update(file.type, 'utf8')
    digest.update('\0')
    if (file.type === 'symlink') {
      digest.update(file.target, 'utf8')
    } else {
      digest.update(file.executable ? 'executable' : 'non-executable', 'utf8')
      digest.update('\0')
      digest.update(String(file.size), 'utf8')
      digest.update('\0')
      digest.update(fs.readFileSync(path.join(pristineRoot, ...file.path.split('/'))))
    }
    digest.update('\0')
  }
  return digest.digest('hex')
}

export function createPristineEvidence(pristineRoot, { rootPath } = {}) {
  if (typeof pristineRoot !== 'string' || pristineRoot.length === 0) {
    fail('INVALID_ARGUMENTS', 'pristineRoot is required')
  }
  const normalizedRootPath = requireRepositoryRelativePath(
    rootPath,
    'INVALID_ARGUMENTS',
    'rootPath'
  )
  const absoluteRoot = path.resolve(pristineRoot)
  let stats
  try {
    stats = fs.lstatSync(absoluteRoot)
  } catch {
    fail('PRISTINE_DIGEST_MISMATCH', 'Pristine source root does not exist')
  }
  if (!stats.isDirectory()) {
    fail('PRISTINE_DIGEST_MISMATCH', 'Pristine source root is not a directory')
  }
  const files = collectPristineFiles(absoluteRoot)
  if (files.length === 0) {
    fail('PRISTINE_DIGEST_MISMATCH', 'Pristine source tree is empty')
  }
  return {
    algorithm: 'sha256-canonical-tree-v1',
    digest: digestPristineBytes(absoluteRoot, files),
    fileManifestSha256: sha256Bytes(canonicalJson(files)),
    files,
    root: normalizedRootPath
  }
}

function patchingLocksExecutablePluginPolicy(lock) {
  return (
    Array.isArray(lock?.patches) &&
    lock.patches.some(
      (record) =>
        isPlainObject(record) &&
        record.file === 'vendor/paperclip/patches/0006-executable-plugin-policy.patch'
    )
  )
}

function patchingLocksOperationTransport(lock) {
  return (
    Array.isArray(lock?.patches) &&
    lock.patches.some(
      (record) =>
        isPlainObject(record) &&
        record.file === `vendor/paperclip/patches/${LOCKED_OPERATION_TRANSPORT_PATCH}`
    )
  )
}

function expectedRootKeys(state, lock) {
  const commonKeys = isSuccessorLock(lock) ? EPOCH_TWO_COMMON_LOCK_KEYS : COMMON_LOCK_KEYS
  if (state === 'acquiring') return commonKeys
  if (state === 'patching') {
    const keys = patchingLocksExecutablePluginPolicy(lock)
      ? [...commonKeys, 'coreExecutablePlugins', 'patches']
      : [...commonKeys, 'patches']
    if (Object.prototype.hasOwnProperty.call(lock, 'operationCatalog')) {
      keys.push('operationCatalog')
    }
    if (Object.prototype.hasOwnProperty.call(lock, 'operationSchemaRegistry')) {
      keys.push('operationSchemaRegistry')
    }
    return keys
  }
  if (state === 'complete') {
    const keys = [
      ...commonKeys,
      'anchorManifest',
      'coreExecutablePlugins',
      'operationCatalog',
      'patches',
      'skillImport'
    ]
    if (isSuccessorLock(lock)) keys.push('operationSchemaRegistry')
    if (
      isEpochFifteenLock(lock) ||
      isEpochSixteenLock(lock) ||
      isEpochSeventeenLock(lock) ||
      isEpochEighteenLock(lock) ||
      isEpochNineteenLock(lock) ||
      isEpochTwentyLock(lock) ||
      isEpochTwentyOneLock(lock) ||
      isEpochTwentyTwoLock(lock) ||
      isEpochTwentyThreeLock(lock) ||
      isEpochTwentyFourLock(lock) ||
      isEpochTwentyFiveLock(lock) ||
      isEpochTwentySixLock(lock) ||
      isEpochTwentySevenLock(lock) ||
      isEpochTwentyEightLock(lock) ||
      isEpochTwentyNineLock(lock) ||
      isEpochThirtyLock(lock)
    ) {
      keys.push('coreAuthority')
    }
    return keys
  }
  return null
}

function validateStateShape(lock) {
  const validVersion =
    isPlainObject(lock) &&
    (lock.schemaVersion === 1 ||
      isEpochTwoLock(lock) ||
      isEpochThreeLock(lock) ||
      isEpochFourLock(lock) ||
      isEpochFiveLock(lock) ||
      isEpochSixLock(lock) ||
      isEpochSevenLock(lock) ||
      isEpochEightLock(lock) ||
      isEpochNineLock(lock) ||
      isEpochTenLock(lock) ||
      isEpochElevenLock(lock) ||
      isEpochTwelveLock(lock) ||
      isEpochThirteenLock(lock) ||
      isEpochFourteenLock(lock) ||
      isEpochFifteenLock(lock) ||
      isEpochSixteenLock(lock) ||
      isEpochSeventeenLock(lock) ||
      isEpochEighteenLock(lock) ||
      isEpochNineteenLock(lock) ||
      isEpochTwentyLock(lock) ||
      isEpochTwentyOneLock(lock) ||
      isEpochTwentyTwoLock(lock) ||
      isEpochTwentyThreeLock(lock) ||
      isEpochTwentyFourLock(lock) ||
      isEpochTwentyFiveLock(lock) ||
      isEpochTwentySixLock(lock) ||
      isEpochTwentySevenLock(lock) ||
      isEpochTwentyEightLock(lock) ||
      isEpochTwentyNineLock(lock) ||
      isEpochThirtyLock(lock))
  if (!validVersion || !SOURCE_STATES.has(lock.state)) {
    fail('INVALID_SOURCE_LOCK', 'Source lock state or schema version is invalid')
  }
  if (lock.schemaVersion === 1 && lock.state === 'acquiring') {
    const keys = Object.keys(lock).sort(compareCodePoints)
    const acquisitionKeys = ['schemaVersion', 'source', 'state', 'toolchain']
    if (
      keys.length === acquisitionKeys.length &&
      keys.every((key, index) => key === acquisitionKeys[index])
    ) {
      return { pristinePending: true }
    }
  }
  const executablePluginPolicyLocked =
    lock.state === 'patching' && patchingLocksExecutablePluginPolicy(lock)
  if (
    executablePluginPolicyLocked &&
    !Object.prototype.hasOwnProperty.call(lock, 'coreExecutablePlugins')
  ) {
    fail(
      'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST',
      'Executable plugin allowlist is required once patch 0006 is locked'
    )
  }
  if (
    isSuccessorLock(lock) &&
    patchingLocksOperationTransport(lock) &&
    (!Object.prototype.hasOwnProperty.call(lock, 'operationCatalog') ||
      !Object.prototype.hasOwnProperty.call(lock, 'operationSchemaRegistry'))
  ) {
    fail(
      'INVALID_SOURCE_LOCK',
      'Successor operation transport requires catalog and schema-registry bindings'
    )
  }
  assertExactKeys(lock, expectedRootKeys(lock.state, lock), 'INVALID_SOURCE_LOCK', 'source lock')
  if (executablePluginPolicyLocked) validateExecutablePlugins(lock.coreExecutablePlugins)
  return { pristinePending: false }
}

function validatePredecessor(lock, repositoryRoot, sourceLockPath) {
  if (!isSuccessorLock(lock)) return null
  const expected = isEpochThirtyLock(lock)
    ? {
        sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_NINE_RAW_SHA256,
        predecessorSchemaVersion: 29,
        predecessorLockEpoch: 29,
        label: 'Epoch-30'
      }
    : isEpochTwentyNineLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_EIGHT_RAW_SHA256,
        predecessorSchemaVersion: 28,
        predecessorLockEpoch: 28,
        label: 'Epoch-29'
      }
    : isEpochTwentyEightLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_SEVEN_RAW_SHA256,
        predecessorSchemaVersion: 27,
        predecessorLockEpoch: 27,
        label: 'Epoch-28'
      }
    : isEpochTwentySevenLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_SIX_RAW_SHA256,
        predecessorSchemaVersion: 26,
        predecessorLockEpoch: 26,
        label: 'Epoch-27'
      }
    : isEpochTwentySixLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_FIVE_RAW_SHA256,
        predecessorSchemaVersion: 25,
        predecessorLockEpoch: 25,
        label: 'Epoch-26'
      }
    : isEpochTwentyFiveLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_FOUR_RAW_SHA256,
        predecessorSchemaVersion: 24,
        predecessorLockEpoch: 24,
        label: 'Epoch-25'
      }
    : isEpochTwentyFourLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_THREE_RAW_SHA256,
        predecessorSchemaVersion: 23,
        predecessorLockEpoch: 23,
        label: 'Epoch-24'
      }
    : isEpochTwentyThreeLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_TWO_RAW_SHA256,
        predecessorSchemaVersion: 22,
        predecessorLockEpoch: 22,
        label: 'Epoch-23'
      }
    : isEpochTwentyTwoLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_ONE_RAW_SHA256,
        predecessorSchemaVersion: 21,
        predecessorLockEpoch: 21,
        label: 'Epoch-22'
      }
    : isEpochTwentyOneLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_TWENTY_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_TWENTY_RAW_SHA256,
        predecessorSchemaVersion: 20,
        predecessorLockEpoch: 20,
        label: 'Epoch-21'
      }
    : isEpochTwentyLock(lock)
    ? {
        sourceLockPath: EPOCH_TWENTY_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_NINETEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_NINETEEN_RAW_SHA256,
        predecessorSchemaVersion: 19,
        predecessorLockEpoch: 19,
        label: 'Epoch-20'
      }
    : isEpochNineteenLock(lock)
    ? {
        sourceLockPath: EPOCH_NINETEEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_EIGHTEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_EIGHTEEN_RAW_SHA256,
        predecessorSchemaVersion: 18,
        predecessorLockEpoch: 18,
        label: 'Epoch-19'
      }
    : isEpochEighteenLock(lock)
    ? {
        sourceLockPath: EPOCH_EIGHTEEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_SEVENTEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_SEVENTEEN_RAW_SHA256,
        predecessorSchemaVersion: 17,
        predecessorLockEpoch: 17,
        label: 'Epoch-18'
      }
    : isEpochSeventeenLock(lock)
    ? {
        sourceLockPath: EPOCH_SEVENTEEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_SIXTEEN_RAW_SHA256,
        predecessorSchemaVersion: 16,
        predecessorLockEpoch: 16,
        label: 'Epoch-17'
      }
    : isEpochSixteenLock(lock)
    ? {
        sourceLockPath: EPOCH_SIXTEEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_FIFTEEN_RAW_SHA256,
        predecessorSchemaVersion: 15,
        predecessorLockEpoch: 15,
        label: 'Epoch-16'
      }
    : isEpochFifteenLock(lock)
    ? {
        sourceLockPath: EPOCH_FIFTEEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_FOURTEEN_RAW_SHA256,
        predecessorSchemaVersion: 14,
        predecessorLockEpoch: 14,
        label: 'Epoch-15'
      }
    : isEpochFourteenLock(lock)
    ? {
        sourceLockPath: EPOCH_FOURTEEN_SOURCE_LOCK_PATH,
        predecessorPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH,
        predecessorSha256: EPOCH_THIRTEEN_RAW_SHA256,
        predecessorSchemaVersion: 13,
        predecessorLockEpoch: 13,
        label: 'Epoch-14'
      }
    : isEpochThirteenLock(lock)
      ? {
          sourceLockPath: EPOCH_THIRTEEN_SOURCE_LOCK_PATH,
          predecessorPath: EPOCH_TWELVE_SOURCE_LOCK_PATH,
          predecessorSha256: EPOCH_TWELVE_RAW_SHA256,
          predecessorSchemaVersion: 12,
          predecessorLockEpoch: 12,
          label: 'Epoch-13'
        }
      : isEpochTwelveLock(lock)
        ? {
            sourceLockPath: EPOCH_TWELVE_SOURCE_LOCK_PATH,
            predecessorPath: EPOCH_ELEVEN_SOURCE_LOCK_PATH,
            predecessorSha256: EPOCH_ELEVEN_RAW_SHA256,
            predecessorSchemaVersion: 11,
            predecessorLockEpoch: 11,
            label: 'Epoch-12'
          }
        : isEpochElevenLock(lock)
          ? {
              sourceLockPath: EPOCH_ELEVEN_SOURCE_LOCK_PATH,
              predecessorPath: EPOCH_TEN_SOURCE_LOCK_PATH,
              predecessorSha256: EPOCH_TEN_RAW_SHA256,
              predecessorSchemaVersion: 10,
              predecessorLockEpoch: 10,
              label: 'Epoch-11'
            }
          : isEpochTenLock(lock)
            ? {
                sourceLockPath: EPOCH_TEN_SOURCE_LOCK_PATH,
                predecessorPath: EPOCH_NINE_SOURCE_LOCK_PATH,
                predecessorSha256: EPOCH_NINE_RAW_SHA256,
                predecessorSchemaVersion: 9,
                predecessorLockEpoch: 9,
                label: 'Epoch-10'
              }
            : isEpochNineLock(lock)
              ? {
                  sourceLockPath: EPOCH_NINE_SOURCE_LOCK_PATH,
                  predecessorPath: EPOCH_EIGHT_SOURCE_LOCK_PATH,
                  predecessorSha256: EPOCH_EIGHT_RAW_SHA256,
                  predecessorSchemaVersion: 8,
                  predecessorLockEpoch: 8,
                  label: 'Epoch-9'
                }
              : isEpochEightLock(lock)
                ? {
                    sourceLockPath: EPOCH_EIGHT_SOURCE_LOCK_PATH,
                    predecessorPath: EPOCH_SEVEN_SOURCE_LOCK_PATH,
                    predecessorSha256: EPOCH_SEVEN_RAW_SHA256,
                    predecessorSchemaVersion: 7,
                    predecessorLockEpoch: 7,
                    label: 'Epoch-8'
                  }
                : isEpochSevenLock(lock)
                  ? {
                      sourceLockPath: EPOCH_SEVEN_SOURCE_LOCK_PATH,
                      predecessorPath: EPOCH_SIX_SOURCE_LOCK_PATH,
                      predecessorSha256: EPOCH_SIX_RAW_SHA256,
                      predecessorSchemaVersion: 6,
                      predecessorLockEpoch: 6,
                      label: 'Epoch-7'
                    }
                  : isEpochSixLock(lock)
                    ? {
                        sourceLockPath: EPOCH_SIX_SOURCE_LOCK_PATH,
                        predecessorPath: EPOCH_FIVE_SOURCE_LOCK_PATH,
                        predecessorSha256: EPOCH_FIVE_RAW_SHA256,
                        predecessorSchemaVersion: 5,
                        predecessorLockEpoch: 5,
                        label: 'Epoch-6'
                      }
                    : isEpochFiveLock(lock)
                      ? {
                          sourceLockPath: EPOCH_FIVE_SOURCE_LOCK_PATH,
                          predecessorPath: EPOCH_FOUR_SOURCE_LOCK_PATH,
                          predecessorSha256: EPOCH_FOUR_RAW_SHA256,
                          predecessorSchemaVersion: 4,
                          predecessorLockEpoch: 4,
                          label: 'Epoch-5'
                        }
                      : isEpochFourLock(lock)
                        ? {
                            sourceLockPath: EPOCH_FOUR_SOURCE_LOCK_PATH,
                            predecessorPath: EPOCH_THREE_SOURCE_LOCK_PATH,
                            predecessorSha256: EPOCH_THREE_RAW_SHA256,
                            predecessorSchemaVersion: 3,
                            predecessorLockEpoch: 3,
                            label: 'Epoch-4'
                          }
                        : isEpochThreeLock(lock)
                          ? {
                              sourceLockPath: EPOCH_THREE_SOURCE_LOCK_PATH,
                              predecessorPath: EPOCH_TWO_SOURCE_LOCK_PATH,
                              predecessorSha256: EPOCH_TWO_RAW_SHA256,
                              predecessorSchemaVersion: 2,
                              predecessorLockEpoch: 2,
                              label: 'Epoch-3'
                            }
                          : {
                              sourceLockPath: EPOCH_TWO_SOURCE_LOCK_PATH,
                              predecessorPath: EPOCH_ONE_SOURCE_LOCK_PATH,
                              predecessorSha256: EPOCH_ONE_RAW_SHA256,
                              predecessorSchemaVersion: 1,
                              predecessorLockEpoch: undefined,
                              label: 'Epoch-2'
                            }
  if (sourceLockPath !== expected.sourceLockPath) {
    fail('INVALID_ARGUMENTS', `${expected.label} validation requires its fixed source-lock path`)
  }
  assertExactKeys(
    lock.predecessor,
    ['path', 'sha256'],
    'INVALID_SOURCE_LOCK',
    'source-lock predecessor'
  )
  if (
    lock.predecessor.path !== expected.predecessorPath ||
    lock.predecessor.sha256 !== expected.predecessorSha256
  ) {
    fail('SOURCE_LOCK_PREDECESSOR_MISMATCH', `${expected.label} predecessor identity is not exact`)
  }
  const predecessorPath = resolveWithin(
    repositoryRoot,
    lock.predecessor.path,
    'INVALID_SOURCE_LOCK',
    'source-lock predecessor path'
  )
  let stats
  let bytes
  try {
    stats = fs.lstatSync(predecessorPath)
    bytes = fs.readFileSync(predecessorPath)
  } catch {
    fail('SOURCE_LOCK_PREDECESSOR_MISMATCH', `${expected.label} predecessor is unavailable`)
  }
  if (!stats.isFile() || stats.isSymbolicLink() || sha256Bytes(bytes) !== lock.predecessor.sha256) {
    fail('SOURCE_LOCK_PREDECESSOR_MISMATCH', `${expected.label} predecessor bytes drifted`)
  }
  let predecessor
  try {
    predecessor = JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('SOURCE_LOCK_PREDECESSOR_MISMATCH', `${expected.label} predecessor is not valid JSON`)
  }
  if (
    predecessor.schemaVersion !== expected.predecessorSchemaVersion ||
    predecessor.lockEpoch !== expected.predecessorLockEpoch ||
    predecessor.state !== 'complete'
  ) {
    fail(
      'SOURCE_LOCK_PREDECESSOR_MISMATCH',
      `${expected.label} predecessor is not the exact complete prior epoch`
    )
  }
  return { ...lock.predecessor }
}

function validateSourceIdentity(lock) {
  assertExactKeys(
    lock.source,
    ['commit', 'remote', 'tree'],
    'INVALID_SOURCE_LOCK',
    'source identity'
  )
  if (
    lock.source.remote !== PAPERCLIP_REMOTE ||
    lock.source.commit !== PAPERCLIP_COMMIT ||
    lock.source.tree !== PAPERCLIP_TREE
  ) {
    fail('INVALID_SOURCE_IDENTITY', 'Paperclip source identity is not the locked commit and tree')
  }
  assertExactKeys(lock.toolchain, ['node', 'pnpm'], 'INVALID_SOURCE_LOCK', 'source toolchain')
  if (lock.toolchain.node !== PINNED_NODE_RANGE || lock.toolchain.pnpm !== PINNED_PNPM_VERSION) {
    fail('INVALID_SOURCE_LOCK', 'Paperclip source toolchain is not exact')
  }
}

function validatePristineRecord(pristine) {
  assertExactKeys(
    pristine,
    ['algorithm', 'digest', 'fileManifestSha256', 'files', 'root'],
    'INVALID_SOURCE_LOCK',
    'pristine evidence'
  )
  if (
    pristine.algorithm !== 'sha256-canonical-tree-v1' ||
    !SHA256_PATTERN.test(pristine.digest) ||
    !SHA256_PATTERN.test(pristine.fileManifestSha256) ||
    !Array.isArray(pristine.files) ||
    pristine.files.length === 0
  ) {
    fail('INVALID_SOURCE_LOCK', 'Pristine evidence is incomplete')
  }
  requireRepositoryRelativePath(pristine.root, 'INVALID_SOURCE_LOCK', 'pristine root')
  let previousPath = null
  for (const file of pristine.files) {
    if (!isPlainObject(file) || !['file', 'symlink'].includes(file.type)) {
      fail('INVALID_SOURCE_LOCK', 'Pristine file manifest entry type is invalid')
    }
    assertExactKeys(
      file,
      file.type === 'file'
        ? ['executable', 'path', 'sha256', 'size', 'type']
        : ['path', 'target', 'type'],
      'INVALID_SOURCE_LOCK',
      'pristine file record'
    )
    const filePath = requireRepositoryRelativePath(
      file.path,
      'INVALID_SOURCE_LOCK',
      'pristine file path'
    )
    const invalidFile =
      file.type === 'file' &&
      (typeof file.executable !== 'boolean' ||
        !SHA256_PATTERN.test(file.sha256) ||
        !isNonNegativeInteger(file.size))
    const invalidSymlink =
      file.type === 'symlink' &&
      (typeof file.target !== 'string' ||
        file.target.length === 0 ||
        file.target.includes('\0') ||
        file.target.includes('\\') ||
        path.isAbsolute(file.target))
    if (
      invalidFile ||
      invalidSymlink ||
      (previousPath !== null && compareCodePoints(previousPath, filePath) >= 0)
    ) {
      fail('INVALID_SOURCE_LOCK', 'Pristine file manifest is not canonical')
    }
    previousPath = filePath
  }
}

function validateLicense(lock, repositoryRoot) {
  assertExactKeys(lock.license, ['path', 'sha256', 'spdx'], 'INVALID_SOURCE_LOCK', 'license record')
  if (
    lock.license.spdx !== 'MIT' ||
    !SHA256_PATTERN.test(lock.license.sha256) ||
    lock.license.path !== `${lock.pristine.root}/LICENSE`
  ) {
    fail('INVALID_SOURCE_LOCK', 'Paperclip MIT license record is not exact')
  }
  const licensePath = resolveWithin(
    repositoryRoot,
    lock.license.path,
    'INVALID_SOURCE_LOCK',
    'license path'
  )
  let bytes
  try {
    bytes = fs.readFileSync(licensePath)
  } catch {
    fail('PRISTINE_DIGEST_MISMATCH', 'Paperclip license bytes are unavailable')
  }
  const text = bytes.toString('utf8')
  if (
    sha256Bytes(bytes) !== lock.license.sha256 ||
    !text.startsWith('MIT License') ||
    !text.includes('Permission is hereby granted')
  ) {
    fail('PRISTINE_DIGEST_MISMATCH', 'Paperclip MIT license bytes drifted')
  }
}

function verifyPristine(lock, repositoryRoot) {
  validatePristineRecord(lock.pristine)
  const pristineRoot = resolveWithin(
    repositoryRoot,
    lock.pristine.root,
    'INVALID_SOURCE_LOCK',
    'pristine root'
  )
  const actual = createPristineEvidence(pristineRoot, { rootPath: lock.pristine.root })
  if (canonicalJson(actual) !== canonicalJson(lock.pristine)) {
    fail('PRISTINE_DIGEST_MISMATCH', 'Pristine source bytes do not match the source lock')
  }
  validateLicense(lock, repositoryRoot)
  return actual
}

function validatePatchRecords(patches, state, lock) {
  if (!Array.isArray(patches)) {
    fail('INVALID_PATCH_PREFIX', 'Patch prefix must be an ordered array')
  }
  const allowedPatchBasenames = patchBasenamesForLock(lock)
  const epochTwo = isEpochTwoLock(lock)
  const epochThree = isEpochThreeLock(lock)
  const epochFour = isEpochFourLock(lock)
  const epochFive = isEpochFiveLock(lock)
  const epochSix = isEpochSixLock(lock)
  const epochSeven = isEpochSevenLock(lock)
  const epochEight = isEpochEightLock(lock)
  const epochNine = isEpochNineLock(lock)
  const epochTen = isEpochTenLock(lock)
  const epochEleven = isEpochElevenLock(lock)
  const epochTwelve = isEpochTwelveLock(lock)
  const epochThirteen = isEpochThirteenLock(lock)
  const epochFourteen = isEpochFourteenLock(lock)
  const epochFifteen = isEpochFifteenLock(lock)
  const epochSixteen = isEpochSixteenLock(lock)
  const epochSeventeen = isEpochSeventeenLock(lock)
  const epochTwenty = isEpochTwentyLock(lock)
  const epochTwentyOne = isEpochTwentyOneLock(lock)
  const epochTwentyTwo = isEpochTwentyTwoLock(lock)
  const epochTwentyThree = isEpochTwentyThreeLock(lock)
  const epochTwentyFour = isEpochTwentyFourLock(lock)
  const epochTwentyFive = isEpochTwentyFiveLock(lock)
  const epochTwentySix = isEpochTwentySixLock(lock)
  const epochTwentySeven = isEpochTwentySevenLock(lock)
  const epochTwentyEight = isEpochTwentyEightLock(lock)
  const epochTwentyNine = isEpochTwentyNineLock(lock)
  const epochThirty = isEpochThirtyLock(lock)
  const invalidEpochTwoLength =
    epochTwo &&
    ((state === 'patching' &&
      ![EPOCH_ONE_PATCH_BASENAMES.length, EPOCH_TWO_PATCH_BASENAMES.length].includes(
        patches.length
      )) ||
      (state === 'complete' && patches.length !== EPOCH_TWO_PATCH_BASENAMES.length))
  const invalidEpochThreeLength =
    epochThree &&
    ((state === 'patching' && patches.length !== EPOCH_TWO_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_THREE_PATCH_BASENAMES.length))
  const invalidEpochFourLength =
    epochFour &&
    ((state === 'patching' && patches.length !== EPOCH_THREE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_FOUR_PATCH_BASENAMES.length))
  const invalidEpochFiveLength =
    epochFive &&
    ((state === 'patching' && patches.length !== EPOCH_FOUR_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_FIVE_PATCH_BASENAMES.length))
  const invalidEpochSixLength =
    epochSix &&
    ((state === 'patching' && patches.length !== EPOCH_FIVE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_SIX_PATCH_BASENAMES.length))
  const invalidEpochSevenLength =
    epochSeven &&
    ((state === 'patching' && patches.length !== EPOCH_SIX_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_SEVEN_PATCH_BASENAMES.length))
  const invalidEpochEightLength =
    epochEight &&
    ((state === 'patching' && patches.length !== EPOCH_SEVEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_EIGHT_PATCH_BASENAMES.length))
  const invalidEpochNineLength =
    epochNine &&
    ((state === 'patching' && patches.length !== EPOCH_EIGHT_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_NINE_PATCH_BASENAMES.length))
  const invalidEpochTenLength =
    epochTen &&
    ((state === 'patching' && patches.length !== EPOCH_NINE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TEN_PATCH_BASENAMES.length))
  const invalidEpochElevenLength =
    epochEleven &&
    ((state === 'patching' && patches.length !== EPOCH_TEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_ELEVEN_PATCH_BASENAMES.length))
  const invalidEpochTwelveLength =
    epochTwelve &&
    ((state === 'patching' && patches.length !== EPOCH_ELEVEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWELVE_PATCH_BASENAMES.length))
  const invalidEpochThirteenLength =
    epochThirteen &&
    ((state === 'patching' && patches.length !== EPOCH_TWELVE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_THIRTEEN_PATCH_BASENAMES.length))
  const invalidEpochFourteenLength =
    epochFourteen &&
    ((state === 'patching' && patches.length !== EPOCH_FOURTEEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_FOURTEEN_PATCH_BASENAMES.length))
  const invalidEpochFifteenLength =
    epochFifteen &&
    ((state === 'patching' && patches.length !== EPOCH_FIFTEEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_FIFTEEN_PATCH_BASENAMES.length))
  const invalidEpochSixteenLength =
    epochSixteen &&
    ((state === 'patching' && patches.length !== EPOCH_SIXTEEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_SIXTEEN_PATCH_BASENAMES.length))
  const invalidEpochSeventeenLength =
    epochSeventeen &&
    ((state === 'patching' && patches.length !== EPOCH_SEVENTEEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_SEVENTEEN_PATCH_BASENAMES.length))
  const invalidEpochTwentyLength =
    epochTwenty &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_PATCH_BASENAMES.length))
  const invalidEpochTwentyOneLength =
    epochTwentyOne &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_ONE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_ONE_PATCH_BASENAMES.length))
  const invalidEpochTwentyTwoLength =
    epochTwentyTwo &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_TWO_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_TWO_PATCH_BASENAMES.length))
  const invalidEpochTwentyThreeLength =
    epochTwentyThree &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_THREE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_THREE_PATCH_BASENAMES.length))
  const invalidEpochTwentyFourLength =
    epochTwentyFour &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_FOUR_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_FOUR_PATCH_BASENAMES.length))
  const invalidEpochTwentyFiveLength =
    epochTwentyFive &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_FIVE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_FIVE_PATCH_BASENAMES.length))
  const invalidEpochTwentySixLength =
    epochTwentySix &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_SIX_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_SIX_PATCH_BASENAMES.length))
  const invalidEpochTwentySevenLength =
    epochTwentySeven &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_SEVEN_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_SEVEN_PATCH_BASENAMES.length))
  const invalidEpochTwentyEightLength =
    epochTwentyEight &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_EIGHT_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_EIGHT_PATCH_BASENAMES.length))
  const invalidEpochTwentyNineLength =
    epochTwentyNine &&
    ((state === 'patching' && patches.length !== EPOCH_TWENTY_NINE_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_TWENTY_NINE_PATCH_BASENAMES.length))
  const invalidEpochThirtyLength =
    epochThirty &&
    ((state === 'patching' && patches.length !== EPOCH_THIRTY_PATCH_BASENAMES.length) ||
      (state === 'complete' && patches.length !== EPOCH_THIRTY_PATCH_BASENAMES.length))
  if (
    patches.length > allowedPatchBasenames.length ||
    (!epochTwo &&
      !epochThree &&
      !epochFour &&
      !epochFive &&
      !epochSix &&
      !epochSeven &&
      !epochEight &&
      !epochNine &&
      !epochTen &&
      !epochEleven &&
      !epochTwelve &&
      !epochThirteen &&
      !epochFourteen &&
      !epochFifteen &&
      !epochSixteen &&
      !epochSeventeen &&
      !epochTwenty &&
      !epochTwentyOne &&
      !epochTwentyTwo &&
      !epochTwentyThree &&
      !epochTwentyFour &&
      !epochTwentyFive &&
      !epochTwentySix &&
      !epochTwentySeven &&
      !epochTwentyEight &&
      !epochTwentyNine &&
      !epochThirty &&
      state === 'complete' &&
      patches.length < 7) ||
    invalidEpochTwoLength ||
    invalidEpochThreeLength ||
    invalidEpochFourLength ||
    invalidEpochFiveLength ||
    invalidEpochSixLength ||
    invalidEpochSevenLength ||
    invalidEpochEightLength ||
    invalidEpochNineLength ||
    invalidEpochTenLength ||
    invalidEpochElevenLength ||
    invalidEpochTwelveLength ||
    invalidEpochThirteenLength ||
    invalidEpochFourteenLength ||
    invalidEpochFifteenLength ||
    invalidEpochSixteenLength ||
    invalidEpochSeventeenLength ||
    invalidEpochTwentyLength ||
    invalidEpochTwentyOneLength ||
    invalidEpochTwentyTwoLength ||
    invalidEpochTwentyThreeLength ||
    invalidEpochTwentyFourLength ||
    invalidEpochTwentyFiveLength ||
    invalidEpochTwentySixLength ||
    invalidEpochTwentySevenLength ||
    invalidEpochTwentyEightLength ||
    invalidEpochTwentyNineLength ||
    invalidEpochThirtyLength
  ) {
    fail('INVALID_PATCH_PREFIX', 'Patch stack length is invalid')
  }
  for (const [index, patch] of patches.entries()) {
    assertExactKeys(patch, ['file', 'sha256'], 'INVALID_PATCH_PREFIX', 'patch record')
    const file = requireRepositoryRelativePath(patch.file, 'INVALID_PATCH_PREFIX', 'patch path')
    if (
      path.posix.basename(file) !== allowedPatchBasenames[index] ||
      file !== `vendor/paperclip/patches/${allowedPatchBasenames[index]}` ||
      !SHA256_PATTERN.test(patch.sha256)
    ) {
      fail('INVALID_PATCH_PREFIX', 'Patch stack is duplicated, reordered, skipped, or unknown')
    }
  }
  return patches
}

function verifyPatchBytes(patches, repositoryRoot) {
  return patches.map((patch) => {
    const patchPath = resolveWithin(
      repositoryRoot,
      patch.file,
      'INVALID_PATCH_PREFIX',
      'patch path'
    )
    let actualDigest
    try {
      actualDigest = sha256File(patchPath)
    } catch {
      fail('PATCH_DIGEST_MISMATCH', `Locked patch is missing: ${patch.file}`)
    }
    if (actualDigest !== patch.sha256) {
      fail('PATCH_DIGEST_MISMATCH', `Locked patch bytes drifted: ${patch.file}`)
    }
    return { file: patch.file, sha256: actualDigest }
  })
}

function verifyExactReleasePatchDirectory(lock, repositoryRoot) {
  const patchDirectory = resolveWithin(
    repositoryRoot,
    'vendor/paperclip/patches',
    'INVALID_PATCH_PREFIX',
    'patch directory'
  )
  let basenames
  try {
    basenames = fs
      .readdirSync(patchDirectory, { withFileTypes: true })
      .filter((entry) => entry.name.endsWith('.patch'))
      .map((entry) => {
        if (!entry.isFile()) {
          fail('INVALID_PATCH_PREFIX', 'Release patch stack contains a non-file entry')
        }
        return entry.name
      })
      .sort(compareCodePoints)
  } catch (error) {
    if (error instanceof SourceLockError) throw error
    fail('INVALID_PATCH_PREFIX', 'Release patch directory is unavailable')
  }
  const locked = lock.patches.map((patch) => path.posix.basename(patch.file))
  const allowed = isEpochNineLock(lock)
    ? [locked]
    : isEpochEightLock(lock)
      ? [locked]
      : isEpochSevenLock(lock)
        ? [locked]
        : isEpochSixLock(lock)
          ? [locked, [...locked, LITERAL_OPERATION_CALLSITES_PATCH]]
          : isEpochFiveLock(lock)
            ? [
                locked,
                [...locked, WORKSPACE_ROUTE_ISOLATION_PATCH],
                [...locked, WORKSPACE_ROUTE_ISOLATION_PATCH, LITERAL_OPERATION_CALLSITES_PATCH]
              ]
            : isEpochFourLock(lock)
              ? [
                  locked,
                  [...locked, EMBEDDED_WORKSPACE_UI_PATCH],
                  [...locked, EMBEDDED_WORKSPACE_UI_PATCH, WORKSPACE_ROUTE_ISOLATION_PATCH],
                  [
                    ...locked,
                    EMBEDDED_WORKSPACE_UI_PATCH,
                    WORKSPACE_ROUTE_ISOLATION_PATCH,
                    LITERAL_OPERATION_CALLSITES_PATCH
                  ]
                ]
              : isEpochThreeLock(lock)
                ? [
                    locked,
                    [...locked, WORLD_ROUTER_ISOLATION_PATCH],
                    [...locked, WORLD_ROUTER_ISOLATION_PATCH, EMBEDDED_WORKSPACE_UI_PATCH],
                    [
                      ...locked,
                      WORLD_ROUTER_ISOLATION_PATCH,
                      EMBEDDED_WORKSPACE_UI_PATCH,
                      WORKSPACE_ROUTE_ISOLATION_PATCH
                    ],
                    [
                      ...locked,
                      WORLD_ROUTER_ISOLATION_PATCH,
                      EMBEDDED_WORKSPACE_UI_PATCH,
                      WORKSPACE_ROUTE_ISOLATION_PATCH,
                      LITERAL_OPERATION_CALLSITES_PATCH
                    ]
                  ]
                : isEpochTwoLock(lock)
                  ? [
                      locked,
                      [...locked, WORLD_LIFECYCLE_ADAPTER_PATCH],
                      [...locked, WORLD_LIFECYCLE_ADAPTER_PATCH, WORLD_ROUTER_ISOLATION_PATCH],
                      [
                        ...locked,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH,
                        EMBEDDED_WORKSPACE_UI_PATCH
                      ],
                      [
                        ...locked,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH,
                        EMBEDDED_WORKSPACE_UI_PATCH,
                        WORKSPACE_ROUTE_ISOLATION_PATCH
                      ],
                      [
                        ...locked,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH,
                        EMBEDDED_WORKSPACE_UI_PATCH,
                        WORKSPACE_ROUTE_ISOLATION_PATCH,
                        LITERAL_OPERATION_CALLSITES_PATCH
                      ]
                    ]
                  : [
                      locked,
                      [...locked, LOCKED_OPERATION_TRANSPORT_PATCH],
                      [...locked, LOCKED_OPERATION_TRANSPORT_PATCH, WORLD_LIFECYCLE_ADAPTER_PATCH],
                      [
                        ...locked,
                        LOCKED_OPERATION_TRANSPORT_PATCH,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH
                      ],
                      [
                        ...locked,
                        LOCKED_OPERATION_TRANSPORT_PATCH,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH,
                        EMBEDDED_WORKSPACE_UI_PATCH
                      ],
                      [
                        ...locked,
                        LOCKED_OPERATION_TRANSPORT_PATCH,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH,
                        EMBEDDED_WORKSPACE_UI_PATCH,
                        WORKSPACE_ROUTE_ISOLATION_PATCH
                      ],
                      [
                        ...locked,
                        LOCKED_OPERATION_TRANSPORT_PATCH,
                        WORLD_LIFECYCLE_ADAPTER_PATCH,
                        WORLD_ROUTER_ISOLATION_PATCH,
                        EMBEDDED_WORKSPACE_UI_PATCH,
                        WORKSPACE_ROUTE_ISOLATION_PATCH,
                        LITERAL_OPERATION_CALLSITES_PATCH
                      ]
                    ]
  const embeddedManagedEngineAwareAllowed = [
    ...allowed,
    ...allowed
      .filter((expected) => expected.at(-1) === LITERAL_OPERATION_CALLSITES_PATCH)
      .map((expected) => [...expected, EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH])
  ]
  const successorAwareAllowed = [
    ...embeddedManagedEngineAwareAllowed,
    ...embeddedManagedEngineAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH)
      .map((expected) => [...expected, VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH])
  ]
  const continuityAwareAllowed = [
    ...successorAwareAllowed,
    ...successorAwareAllowed
      .filter((expected) => expected.at(-1) === VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH)
      .map((expected) => [...expected, MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH])
  ]
  const heldCustodyAwareAllowed = [
    ...continuityAwareAllowed,
    ...continuityAwareAllowed
      .filter((expected) => expected.at(-1) === MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH)
      .map((expected) => [...expected, HELD_CLI_SPAWN_CUSTODY_PATCH])
  ]
  const environmentProbeCustodyAwareAllowed = [
    ...heldCustodyAwareAllowed,
    ...heldCustodyAwareAllowed
      .filter((expected) => expected.at(-1) === HELD_CLI_SPAWN_CUSTODY_PATCH)
      .map((expected) => [...expected, HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH])
  ]
  const custodyBasenameAwareAllowed = [
    ...environmentProbeCustodyAwareAllowed,
    ...environmentProbeCustodyAwareAllowed
      .filter((expected) => expected.at(-1) === HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH)
      .map((expected) => [...expected, HELD_CLI_CUSTODY_BASENAME_PATCH])
  ]
  const epochFourteenAwareAllowed = [
    ...custodyBasenameAwareAllowed,
    ...custodyBasenameAwareAllowed
      .filter((expected) => expected.at(-1) === HELD_CLI_CUSTODY_BASENAME_PATCH)
      .map((expected) => [
        ...expected,
        UPSTREAM_APP_RESTORE_PATCH,
        TRUSTED_BOOTSTRAP_CONTEXT_PATCH,
        EMBEDDED_API_ADAPTER_PATCH,
        EMBEDDED_QUERY_SEMANTICS_PATCH,
        EMBEDDED_CAPABILITY_PROFILE_PATCH,
        EMBEDDED_FIRST_USE_PATCH,
        EMBEDDED_CORE_I18N_PATCH,
        EMBEDDED_THEME_BRIDGE_PATCH,
        EMBEDDED_ISSUES_CORE_CLOSURE_PATCH,
        EMBEDDED_ISSUES_OPERATION_AUTHORITY_PATCH,
        EMBEDDED_CORE_VIEWS_CLOSURE_PATCH
      ])
  ]
  const epochFifteenAwareAllowed = [
    ...epochFourteenAwareAllowed,
    ...epochFourteenAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_CORE_VIEWS_CLOSURE_PATCH)
      .map((expected) => [
        ...expected,
        '1024-core-remediation.patch',
        '1025-embedded-surface-remediation.patch'
      ])
  ]
  const epochSeventeenAwareAllowed = [
    ...epochFifteenAwareAllowed,
    ...epochFifteenAwareAllowed
      .filter((expected) => expected.at(-1) === '1025-embedded-surface-remediation.patch')
      .map((expected) => [...expected, EMBEDDED_LOCALE_FALLBACK_PATCH])
  ]
  const epochTwentyAwareAllowed = [
    ...epochSeventeenAwareAllowed,
    ...epochSeventeenAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_LOCALE_FALLBACK_PATCH)
      .map((expected) => [...expected, EMBEDDED_ISSUE_DIALOG_CLOSE_PATCH])
  ]
  const epochTwentyOneAwareAllowed = [
    ...epochTwentyAwareAllowed,
    ...epochTwentyAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_ISSUE_DIALOG_CLOSE_PATCH)
      .map((expected) => [...expected, EMBEDDED_CLAUDE_STRICT_TOOL_SURFACE_PATCH])
  ]
  const epochTwentyThreeAwareAllowed = [
    ...epochTwentyOneAwareAllowed,
    ...epochTwentyOneAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_CLAUDE_STRICT_TOOL_SURFACE_PATCH)
      .map((expected) => [...expected, EMBEDDED_CORE_UX_POLISH_PATCH])
  ]
  const epochTwentyFourAwareAllowed = [
    ...epochTwentyThreeAwareAllowed,
    ...epochTwentyThreeAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_CORE_UX_POLISH_PATCH)
      .map((expected) => [
        ...expected,
        EMBEDDED_PRODUCTION_CORE_PATCH,
        EMBEDDED_CORE_VISUAL_SYSTEM_PATCH
      ])
  ]
  const epochTwentyFiveAwareAllowed = [
    ...epochTwentyFourAwareAllowed,
    ...epochTwentyFourAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_CORE_VISUAL_SYSTEM_PATCH)
      .map((expected) => [...expected, EMBEDDED_DUAL_MODE_SHELL_PATCH])
  ]
  const epochTwentySixAwareAllowed = [
    ...epochTwentyFiveAwareAllowed,
    ...epochTwentyFiveAwareAllowed
      .filter((expected) => expected.at(-1) === EMBEDDED_DUAL_MODE_SHELL_PATCH)
      .map((expected) => [...expected, EMBEDDED_NATIVE_PROFESSIONAL_MODE_PATCH])
  ]
  if (
    !epochTwentySixAwareAllowed.some(
      (expected) => canonicalJson(basenames) === canonicalJson(expected)
    )
  ) {
    fail('INVALID_PATCH_PREFIX', 'Release patch directory contains undeclared or missing patches')
  }
}

function verifyExactFileDigest(record, repositoryRoot, label) {
  assertExactKeys(record, ['path', 'sha256'], 'INVALID_SOURCE_LOCK', label)
  if (!SHA256_PATTERN.test(record.sha256)) {
    fail('INVALID_SOURCE_LOCK', `${label} digest is invalid`)
  }
  const file = resolveWithin(repositoryRoot, record.path, 'INVALID_SOURCE_LOCK', `${label} path`)
  let digest
  try {
    digest = sha256File(file)
  } catch {
    fail('COMPLETE_LOCK_EVIDENCE_MISMATCH', `${label} is unavailable`)
  }
  if (digest !== record.sha256) {
    fail('COMPLETE_LOCK_EVIDENCE_MISMATCH', `${label} bytes drifted`)
  }
}

function validateModuleRecord(module) {
  assertExactKeys(
    module,
    ['dependencies', 'moduleId', 'sha256', 'size'],
    'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST',
    'plugin module'
  )
  if (
    typeof module.moduleId !== 'string' ||
    module.moduleId.length === 0 ||
    !SHA256_PATTERN.test(module.sha256) ||
    !isPositiveInteger(module.size) ||
    !Array.isArray(module.dependencies) ||
    module.dependencies.some((dependency) => typeof dependency !== 'string')
  ) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Plugin module closure is incomplete')
  }
}

function validateExecutablePlugin(plugin) {
  assertExactKeys(
    plugin,
    ['closure', 'executionSurface', 'id', 'license', 'provenance', 'sourceSha256', 'version'],
    'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST',
    'executable plugin'
  )
  if (
    plugin.executionSurface !== 'server' ||
    typeof plugin.id !== 'string' ||
    !/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(plugin.id) ||
    typeof plugin.version !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(plugin.version) ||
    !SHA256_PATTERN.test(plugin.sourceSha256)
  ) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin identity is invalid')
  }
  assertExactKeys(plugin.license, ['spdx'], 'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'plugin license')
  if (typeof plugin.license.spdx !== 'string' || plugin.license.spdx.length === 0) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin license is missing')
  }
  assertExactKeys(
    plugin.provenance,
    ['digest', 'source', 'type'],
    'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST',
    'plugin provenance'
  )
  if (
    typeof plugin.provenance.type !== 'string' ||
    plugin.provenance.type.length === 0 ||
    typeof plugin.provenance.source !== 'string' ||
    plugin.provenance.source.length === 0 ||
    !SHA256_PATTERN.test(plugin.provenance.digest)
  ) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin provenance is incomplete')
  }
  if (!isPlainObject(plugin.closure)) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin closure is missing')
  }
  const isSingleFile = plugin.closure.format === 'single-file-esm-v1'
  const isModuleGraph = plugin.closure.format === 'module-graph-v1'
  assertExactKeys(
    plugin.closure,
    isSingleFile ? ['digest', 'format', 'modules'] : ['digest', 'format', 'loader', 'modules'],
    'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST',
    'plugin closure'
  )
  if (
    (!isSingleFile && !isModuleGraph) ||
    !SHA256_PATTERN.test(plugin.closure.digest) ||
    !Array.isArray(plugin.closure.modules) ||
    plugin.closure.modules.length === 0
  ) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin closure format is invalid')
  }
  plugin.closure.modules.forEach(validateModuleRecord)
  const moduleIds = plugin.closure.modules.map((module) => module.moduleId)
  if (new Set(moduleIds).size !== moduleIds.length) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin module IDs are duplicated')
  }
  const moduleIdSet = new Set(moduleIds)
  for (const module of plugin.closure.modules) {
    if (module.dependencies.some((dependency) => !moduleIdSet.has(dependency))) {
      fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin dependency escaped closure')
    }
  }
  if (
    isSingleFile &&
    (plugin.closure.modules.length !== 1 || plugin.closure.modules[0].dependencies.length !== 0)
  ) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Single-file plugin closure is not self-contained')
  }
  if (isModuleGraph) {
    assertExactKeys(
      plugin.closure.loader,
      ['sha256', 'version'],
      'INVALID_EXECUTABLE_PLUGIN_ALLOWLIST',
      'content-addressed loader'
    )
    if (
      typeof plugin.closure.loader.version !== 'string' ||
      plugin.closure.loader.version.length === 0 ||
      !SHA256_PATTERN.test(plugin.closure.loader.sha256)
    ) {
      fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Content-addressed loader is not locked')
    }
  }
}

function validateExecutablePlugins(plugins) {
  if (!Array.isArray(plugins)) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin allowlist must be an array')
  }
  plugins.forEach(validateExecutablePlugin)
  const identities = plugins.map((plugin) => `${plugin.id}@${plugin.version}`)
  if (new Set(identities).size !== identities.length) {
    fail('INVALID_EXECUTABLE_PLUGIN_ALLOWLIST', 'Executable plugin identity is duplicated')
  }
}

function readExactAuthorityFile(repositoryRoot, record, label) {
  assertExactKeys(
    record,
    ['path', 'sha256'],
    'CORE_AUTHORITY_EVIDENCE_MISMATCH',
    label
  )
  if (!SHA256_PATTERN.test(record.sha256)) {
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', `${label} digest is invalid`)
  }
  const filePath = resolveWithin(
    repositoryRoot,
    record.path,
    'CORE_AUTHORITY_EVIDENCE_MISMATCH',
    `${label} path`
  )
  let bytes
  try {
    const stats = fs.lstatSync(filePath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', `${label} is not a regular file`)
    }
    bytes = fs.readFileSync(filePath)
  } catch (error) {
    if (error instanceof SourceLockError) throw error
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', `${label} is unavailable`)
  }
  if (sha256Bytes(bytes) !== record.sha256) {
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', `${label} bytes drifted`)
  }
  return bytes
}

export function validateCoreAuthorityEvidence({
  expectedCoverageDigest,
  record,
  repositoryRoot
} = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    !SHA256_PATTERN.test(expectedCoverageDigest)
  ) {
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', 'Core authority validation input is incomplete')
  }
  const manifestBytes = readExactAuthorityFile(repositoryRoot, record, 'Core authority manifest')
  let manifest
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'))
  } catch {
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', 'Core authority manifest is not valid JSON')
  }
  assertExactKeys(
    manifest,
    ['artifacts', 'coverageEvidence', 'schemaVersion', 'sourceTree'],
    'CORE_AUTHORITY_EVIDENCE_MISMATCH',
    'Core authority manifest'
  )
  if (
    manifest.schemaVersion !== 1 ||
    manifest.sourceTree !== PAPERCLIP_TREE ||
    !Array.isArray(manifest.artifacts) ||
    manifest.artifacts.length !== CORE_AUTHORITY_ARTIFACT_KINDS.length
  ) {
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', 'Core authority manifest identity is invalid')
  }
  const seenKinds = new Set()
  const seenPaths = new Set()
  for (const [index, artifact] of manifest.artifacts.entries()) {
    assertExactKeys(
      artifact,
      ['kind', 'path', 'sha256'],
      'CORE_AUTHORITY_EVIDENCE_MISMATCH',
      'Core authority artifact'
    )
    if (
      artifact.kind !== CORE_AUTHORITY_ARTIFACT_KINDS[index] ||
      seenKinds.has(artifact.kind) ||
      seenPaths.has(artifact.path)
    ) {
      fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', 'Core authority artifacts are not exact')
    }
    seenKinds.add(artifact.kind)
    seenPaths.add(artifact.path)
    readExactAuthorityFile(
      repositoryRoot,
      { path: artifact.path, sha256: artifact.sha256 },
      `Core authority artifact ${artifact.kind}`
    )
  }
  const coverageBytes = readExactAuthorityFile(
    repositoryRoot,
    manifest.coverageEvidence,
    'Core coverage evidence'
  )
  const coverageEvidenceDigest = sha256Bytes(coverageBytes)
  if (
    seenPaths.has(manifest.coverageEvidence.path) ||
    coverageEvidenceDigest !== expectedCoverageDigest
  ) {
    fail('CORE_AUTHORITY_EVIDENCE_MISMATCH', 'Core coverage evidence binding drifted')
  }
  return {
    artifactCount: manifest.artifacts.length,
    coverageEvidenceDigest
  }
}

export function resolveOperationCatalogAuthorityPath({ record, sourceLockPath } = {}) {
  if (!isPlainObject(record) || record.path !== 'config/paperclip-transport-operations.json') {
    fail('INVALID_ARGUMENTS', 'Operation catalog authority record is not exact')
  }
  if (sourceLockPath === EPOCH_ONE_SOURCE_LOCK_PATH) {
    return EPOCH_ONE_OPERATION_CATALOG_ARCHIVE_PATH
  }
  if (
    sourceLockPath === EPOCH_TWO_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_THREE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_FOUR_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_FIVE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SIX_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SEVEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_EIGHT_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_NINE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_ELEVEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWELVE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_THIRTEEN_SOURCE_LOCK_PATH
  ) {
    return EPOCH_TWO_THROUGH_THIRTEEN_OPERATION_CATALOG_ARCHIVE_PATH
  }
  if (sourceLockPath === EPOCH_FOURTEEN_SOURCE_LOCK_PATH) {
    return EPOCH_FOURTEEN_OPERATION_CATALOG_ARCHIVE_PATH
  }
  if (
    sourceLockPath === EPOCH_FIFTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SIXTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SEVENTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_EIGHTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_NINETEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH
  ) {
    return EPOCH_FIFTEEN_THROUGH_TWENTY_ONE_OPERATION_CATALOG_AUTHORITY_PATH
  }
  if (
    sourceLockPath === EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
  ) {
    return EPOCH_TWENTY_TWO_THROUGH_TWENTY_THREE_OPERATION_CATALOG_AUTHORITY_PATH
  }
  if (
    sourceLockPath === EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_THIRTY_SOURCE_LOCK_PATH
  ) {
    return record.path
  }
  fail('INVALID_ARGUMENTS', 'Operation catalog authority requires an exact epoch source-lock path')
}

export function validateOperationCatalogBinding(record, repositoryRoot, sourceLockPath) {
  assertExactKeys(
    record,
    ['canonicalSha256', 'catalogVersion', 'coverageEvidenceDigest', 'path'],
    'INVALID_SOURCE_LOCK',
    'operation catalog binding'
  )
  if (
    !isPositiveInteger(record.catalogVersion) ||
    !SHA256_PATTERN.test(record.canonicalSha256) ||
    !SHA256_PATTERN.test(record.coverageEvidenceDigest) ||
    record.path !== 'config/paperclip-transport-operations.json'
  ) {
    fail('INVALID_SOURCE_LOCK', 'Operation catalog binding is incomplete')
  }
  const authorityPath =
    sourceLockPath === undefined
      ? record.path
      : resolveOperationCatalogAuthorityPath({ record, sourceLockPath })
  const catalogPath = resolveWithin(
    repositoryRoot,
    authorityPath,
    'INVALID_SOURCE_LOCK',
    'operation catalog path'
  )
  let catalog
  try {
    const stats = fs.lstatSync(catalogPath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      fail('SOURCE_LOCK_CATALOG_MISMATCH', 'Operation catalog authority is not a regular file')
    }
    catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
  } catch (error) {
    if (error instanceof SourceLockError) throw error
    fail('SOURCE_LOCK_CATALOG_MISMATCH', 'Operation catalog is unavailable')
  }
  if (
    catalog?.catalogVersion !== record.catalogVersion ||
    sha256Bytes(`${canonicalJson(catalog)}\n`) !== record.canonicalSha256
  ) {
    fail('SOURCE_LOCK_CATALOG_MISMATCH', 'Operation catalog binding drifted')
  }
  return {
    ...record,
    authorityPath
  }
}

function resolveOperationSchemaAuthorityPath(sourceLockPath) {
  if (
    sourceLockPath === EPOCH_TWO_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_THREE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_FOUR_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_FIVE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SIX_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SEVEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_EIGHT_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_NINE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_ELEVEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWELVE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_THIRTEEN_SOURCE_LOCK_PATH
  ) {
    return EPOCH_TWO_THROUGH_THIRTEEN_OPERATION_SCHEMA_ARCHIVE_PATH
  }
  if (sourceLockPath === EPOCH_FOURTEEN_SOURCE_LOCK_PATH) {
    return EPOCH_FOURTEEN_OPERATION_SCHEMA_ARCHIVE_PATH
  }
  if (
    sourceLockPath === EPOCH_FIFTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SIXTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_SEVENTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_EIGHTEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_NINETEEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_ONE_SOURCE_LOCK_PATH
  ) {
    return EPOCH_FIFTEEN_THROUGH_TWENTY_ONE_OPERATION_SCHEMA_ARCHIVE_PATH
  }
  if (
    sourceLockPath === EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_THREE_SOURCE_LOCK_PATH
  ) {
    return EPOCH_TWENTY_TWO_THROUGH_TWENTY_THREE_OPERATION_SCHEMA_AUTHORITY_PATH
  }
  if (
    sourceLockPath === EPOCH_TWENTY_FOUR_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_FIVE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_SIX_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_SEVEN_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_EIGHT_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH ||
    sourceLockPath === EPOCH_THIRTY_SOURCE_LOCK_PATH ||
    sourceLockPath === undefined
  ) {
    return 'config/paperclip-transport-schemas.json'
  }
  fail('INVALID_ARGUMENTS', 'Operation schema authority requires an exact epoch source-lock path')
}

function validateOperationSchemaRegistry(record, repositoryRoot, sourceLockPath) {
  assertExactKeys(
    record,
    ['canonicalSha256', 'catalogVersion', 'path', 'schemaVersion'],
    'INVALID_SOURCE_LOCK',
    'operation schema registry binding'
  )
  if (
    record.schemaVersion !== 1 ||
    record.catalogVersion !== 2 ||
    !SHA256_PATTERN.test(record.canonicalSha256) ||
    record.path !== 'config/paperclip-transport-schemas.json'
  ) {
    fail('INVALID_SOURCE_LOCK', 'Operation schema registry binding is incomplete')
  }
  const registryPath = resolveWithin(
    repositoryRoot,
    resolveOperationSchemaAuthorityPath(sourceLockPath),
    'INVALID_SOURCE_LOCK',
    'operation schema registry path'
  )
  let registry
  try {
    const stats = fs.lstatSync(registryPath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      fail(
        'SOURCE_LOCK_SCHEMA_REGISTRY_MISMATCH',
        'Operation schema registry authority is not a regular file'
      )
    }
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  } catch {
    fail('SOURCE_LOCK_SCHEMA_REGISTRY_MISMATCH', 'Operation schema registry is unavailable')
  }
  if (
    registry?.schemaVersion !== record.schemaVersion ||
    registry?.catalogVersion !== record.catalogVersion ||
    sha256Bytes(`${canonicalJson(registry)}\n`) !== record.canonicalSha256
  ) {
    fail('SOURCE_LOCK_SCHEMA_REGISTRY_MISMATCH', 'Operation schema registry binding drifted')
  }
}

function validateSkillImport(record, patches, repositoryRoot) {
  if (!isPlainObject(record) || record.patch !== OPTIONAL_SKILL_PATCH) {
    fail('INVALID_SOURCE_LOCK', 'Skill import decision is not closed')
  }
  const hasSkillPatch = patches.some(
    (patch) => path.posix.basename(patch.file) === OPTIONAL_SKILL_PATCH
  )
  if (hasSkillPatch) {
    assertExactKeys(record, ['mode', 'patch'], 'INVALID_SOURCE_LOCK', 'skill import')
    if (record.mode !== 'patch') {
      fail('INVALID_SOURCE_LOCK', 'Skill import patch decision does not match the stack')
    }
    return
  }
  assertExactKeys(
    record,
    ['evidencePath', 'evidenceSha256', 'mode', 'patch'],
    'INVALID_SOURCE_LOCK',
    'skill import no-patch evidence'
  )
  if (record.mode !== 'no-patch' || !SHA256_PATTERN.test(record.evidenceSha256)) {
    fail('INVALID_SOURCE_LOCK', 'Skill import no-patch evidence is incomplete')
  }
  const evidencePath = resolveWithin(
    repositoryRoot,
    record.evidencePath,
    'INVALID_SOURCE_LOCK',
    'skill import evidence path'
  )
  let evidence
  let digest
  try {
    const bytes = fs.readFileSync(evidencePath)
    digest = sha256Bytes(bytes)
    evidence = JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('COMPLETE_LOCK_EVIDENCE_MISMATCH', 'Skill import no-patch evidence is unavailable')
  }
  if (
    digest !== record.evidenceSha256 ||
    evidence?.patch !== OPTIONAL_SKILL_PATCH ||
    evidence?.status !== 'not-required'
  ) {
    fail('COMPLETE_LOCK_EVIDENCE_MISMATCH', 'Skill import no-patch evidence drifted')
  }
}

function validateCompleteLock(lock, repositoryRoot, sourceLockPath) {
  const patches = validatePatchRecords(lock.patches, lock.state, lock)
  if (!isSuccessorLock(lock) && patches.length !== 7 && patches.length !== 8) {
    fail('INVALID_PATCH_PREFIX', 'Complete lock must contain 0001 through 0007 and optional 0008')
  }
  verifyExactReleasePatchDirectory(lock, repositoryRoot)
  const verifiedPatches = verifyPatchBytes(patches, repositoryRoot)
  verifyExactFileDigest(lock.anchorManifest, repositoryRoot, 'anchor manifest')
  validateOperationCatalogBinding(lock.operationCatalog, repositoryRoot, sourceLockPath)
  if (isSuccessorLock(lock)) {
    if (lock.operationCatalog.catalogVersion !== 2) {
      fail('INVALID_SOURCE_LOCK', 'Successor operation catalog must use catalog version 2')
    }
    validateOperationSchemaRegistry(lock.operationSchemaRegistry, repositoryRoot, sourceLockPath)
  }
  validateExecutablePlugins(lock.coreExecutablePlugins)
  validateSkillImport(lock.skillImport, patches, repositoryRoot)
  if (
    isEpochFifteenLock(lock) ||
    isEpochSixteenLock(lock) ||
    isEpochSeventeenLock(lock) ||
    isEpochEighteenLock(lock) ||
    isEpochNineteenLock(lock) ||
    isEpochTwentyLock(lock) ||
    isEpochTwentyOneLock(lock) ||
    isEpochTwentyTwoLock(lock) ||
    isEpochTwentyThreeLock(lock) ||
    isEpochTwentyFourLock(lock) ||
    isEpochTwentyFiveLock(lock) ||
    isEpochTwentySixLock(lock) ||
    isEpochTwentySevenLock(lock) ||
    isEpochTwentyEightLock(lock) ||
    isEpochTwentyNineLock(lock) ||
    isEpochThirtyLock(lock)
  ) {
    validateCoreAuthorityEvidence({
      expectedCoverageDigest: lock.operationCatalog.coverageEvidenceDigest,
      record: lock.coreAuthority,
      repositoryRoot
    })
  }
  return verifiedPatches
}

export function validateSourceLock({ lock, mode, repositoryRoot, sourceLockPath, through } = {}) {
  if (
    !['acquisition', 'patch-prefix', 'default', 'release'].includes(mode) ||
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    (mode === 'patch-prefix' ? typeof through !== 'string' : through !== null)
  ) {
    fail('INVALID_ARGUMENTS', 'Source lock validation mode is incomplete')
  }
  const stateShape = validateStateShape(lock)
  const predecessor = validatePredecessor(lock, path.resolve(repositoryRoot), sourceLockPath)
  validateSourceIdentity(lock)
  if (stateShape.pristinePending) {
    fail(
      'PRISTINE_DIGEST_MISSING',
      'Acquiring source lock cannot pass until actual pristine evidence is recorded'
    )
  }
  const pristine = verifyPristine(lock, path.resolve(repositoryRoot))
  let patches = []

  if (mode === 'patch-prefix') {
    if (lock.state === 'acquiring') {
      fail('SOURCE_LOCK_INCOMPLETE', 'Acquiring source lock has no patch prefix')
    }
    const records = validatePatchRecords(lock.patches, lock.state, lock)
    if (records.length === 0 || path.posix.basename(records.at(-1).file) !== through) {
      fail('PATCH_PREFIX_MISMATCH', 'Requested through patch is not the exact lock tail')
    }
    patches = verifyPatchBytes(records, repositoryRoot)
    if (Object.prototype.hasOwnProperty.call(lock, 'operationCatalog')) {
      validateOperationCatalogBinding(lock.operationCatalog, repositoryRoot, sourceLockPath)
    }
    if (Object.prototype.hasOwnProperty.call(lock, 'operationSchemaRegistry')) {
      validateOperationSchemaRegistry(lock.operationSchemaRegistry, repositoryRoot, sourceLockPath)
    }
  } else if (mode === 'default' || mode === 'release') {
    if (lock.state !== 'complete') {
      fail('SOURCE_LOCK_INCOMPLETE', 'Default and release modes require a complete source lock')
    }
    patches = validateCompleteLock(lock, repositoryRoot, sourceLockPath)
  }

  return {
    schemaVersion: 1,
    lockSchemaVersion: lock.schemaVersion,
    lockEpoch: lock.lockEpoch ?? 1,
    predecessor,
    status: 'pass',
    mode,
    state: lock.state,
    source: { ...lock.source },
    pristine: {
      digest: pristine.digest,
      fileCount: pristine.files.length,
      fileManifestSha256: pristine.fileManifestSha256
    },
    patches,
    coreExecutablePlugins:
      mode === 'default' ||
      mode === 'release' ||
      (mode === 'patch-prefix' && patchingLocksExecutablePluginPolicy(lock))
        ? lock.coreExecutablePlugins
        : null,
    operationCatalog:
      mode === 'default' ||
      mode === 'release' ||
      (mode === 'patch-prefix' && Object.prototype.hasOwnProperty.call(lock, 'operationCatalog'))
        ? lock.operationCatalog
        : null,
    operationSchemaRegistry:
      isSuccessorLock(lock) &&
      (mode === 'default' ||
        mode === 'release' ||
        (mode === 'patch-prefix' &&
          Object.prototype.hasOwnProperty.call(lock, 'operationSchemaRegistry')))
        ? lock.operationSchemaRegistry
        : null,
    sourceLockDigest: canonicalSourceLockDigest(lock)
  }
}

export function loadSourceLock(sourceLockPath) {
  if (typeof sourceLockPath !== 'string' || sourceLockPath.length === 0) {
    fail('INVALID_ARGUMENTS', 'sourceLockPath is required')
  }
  try {
    return JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  } catch {
    fail('INVALID_SOURCE_LOCK', 'Paperclip source lock is unavailable or invalid JSON')
  }
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  try {
    const selection = parseArguments(process.argv.slice(2))
    const sourceLockPath = selection.sourceLockPath ?? EPOCH_THIRTY_SOURCE_LOCK_PATH
    const lock = loadSourceLock(path.join(repositoryRoot, sourceLockPath))
    const report = validateSourceLock({
      lock,
      mode: selection.mode,
      repositoryRoot,
      sourceLockPath,
      through: selection.through
    })
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_SOURCE_LOCK_ERROR'
    const report = error?.report ?? {
      schemaVersion: 1,
      status: 'fail',
      code,
      message: error?.message ?? 'Unexpected source lock validation failure'
    }
    process.stderr.write(`${JSON.stringify(report)}\n`)
    process.exitCode = code === 'INVALID_ARGUMENTS' ? 2 : 1
  }
}
