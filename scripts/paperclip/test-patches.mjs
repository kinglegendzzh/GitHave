#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { resolveVerifiedPnpmStore } from './acquire-upstream.mjs'
import {
  canonicalSourceLockDigest,
  createPristineEvidence,
  loadSourceLock,
  validateSourceLock
} from './verify-source-lock.mjs'
import { validateAnchorManifest } from './verify-upstream.mjs'

export const PINNED_PNPM_VERSION = '9.15.4'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const TEST_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PATCH_BASENAME_PATTERN = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.patch$/
const SOURCE_STATES = new Set(['patching', 'complete'])
export const ACTIVE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const PREDECESSOR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-29.json'
const ANCHOR_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-1.json'
const ANCHOR_MANIFEST_PATH = 'vendor/paperclip/paperclip.anchor-manifest.json'
const PRISTINE_ROOT = 'vendor/paperclip/upstream'
const PATCH_VITEST_CONFIG = '.githave-paperclip-patch-vitest.config.mjs'
const EMBEDDED_ISSUE_DIALOG_CLOSE_PATCH_PATH =
  'vendor/paperclip/patches/1027-embedded-issue-dialog-close.patch'
const EMBEDDED_CLAUDE_STRICT_TOOL_SURFACE_PATCH_PATH =
  'vendor/paperclip/patches/1028-embedded-claude-strict-tool-surface.patch'
const EMBEDDED_CORE_UX_POLISH_PATCH_PATH =
  'vendor/paperclip/patches/1029-embedded-core-ux-polish.patch'
const EMBEDDED_PRODUCTION_CORE_PATCH_PATH =
  'vendor/paperclip/patches/1030-embedded-production-core.patch'
const EMBEDDED_CORE_VISUAL_SYSTEM_PATCH_PATH =
  'vendor/paperclip/patches/1031-embedded-core-visual-system.patch'
const EMBEDDED_DUAL_MODE_SHELL_PATCH_PATH =
  'vendor/paperclip/patches/1032-embedded-dual-mode-shell.patch'
const EMBEDDED_NATIVE_PROFESSIONAL_MODE_PATCH_PATH =
  'vendor/paperclip/patches/1033-embedded-native-professional-mode.patch'
const PROFESSIONAL_UI_LOCALE_BOOTSTRAP_PATCH_PATH =
  'vendor/paperclip/patches/1034-professional-ui-locale-bootstrap.patch'
const EMBEDDED_SIMPLE_MODE_HARDENING_PATCH_PATH =
  'vendor/paperclip/patches/1035-embedded-simple-mode-hardening.patch'
const EMBEDDED_SIMPLE_MODE_ISOLATION_PATCH_PATH =
  'vendor/paperclip/patches/1036-embedded-simple-mode-isolation.patch'
const EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V4_PATCH_PATH =
  'vendor/paperclip/patches/1037-embedded-simple-mode-visual-system-v4.patch'
const EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V5_PATCH_PATH =
  'vendor/paperclip/patches/1038-embedded-simple-mode-visual-system-v5.patch'
const EMBEDDED_SIMPLE_DASHBOARD_I18N_V6_PATCH_PATH =
  'vendor/paperclip/patches/1039-embedded-simple-dashboard-i18n-v6.patch'
export const PATCH_TEST_METADATA = Object.freeze({
  'board-chat-policy': Object.freeze({
    path: 'tests/paperclip-patches/board-chat-policy.test.ts',
    runner: 'vitest'
  }),
  'embedded-guard': Object.freeze({
    path: 'tests/paperclip-patches/embedded-guard.test.ts',
    runner: 'vitest'
  }),
  'embedded-managed-cli-engine-policy': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/board-chat-policy.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-policy.test.ts',
        runner: 'vitest'
      })
    ])
  }),
  'embedded-policy': Object.freeze({
    path: 'tests/paperclip-patches/embedded-policy.test.ts',
    runner: 'vitest'
  }),
  'embedded-workspace-ui': Object.freeze({
    path: 'tests/paperclip-patches/embedded-workspace-ui.test.tsx',
    runner: 'vitest'
  }),
  'executable-plugin-policy': Object.freeze({
    path: 'tests/paperclip-patches/executable-plugin-policy.test.ts',
    runner: 'vitest'
  }),
  'locked-operation-transport': Object.freeze({
    path: 'tests/paperclip-patches/locked-operation-transport.test.mjs',
    runner: 'node'
  }),
  'literal-operation-callsites': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-workspace-ui.test.tsx',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/literal-operation-callsites.test.mjs',
        runner: 'node'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/locked-operation-transport.test.mjs',
        runner: 'node'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/operation-catalog-coverage.test.mjs',
        runner: 'node'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/workspace-route-isolation.test.mjs',
        runner: 'node'
      })
    ]),
    support: Object.freeze([
      'scripts/paperclip/verify-operation-catalog.mjs',
      'scripts/paperclip/verify-source-lock.mjs',
      'config/paperclip-transport-operations.json',
      'config/paperclip-transport-schemas.json'
    ])
  }),
  'no-auto-workspace-triggers': Object.freeze({
    path: 'tests/paperclip-patches/no-auto-workspace-triggers.test.ts',
    runner: 'vitest'
  }),
  'operation-catalog-coverage': Object.freeze({
    path: 'tests/paperclip-patches/operation-catalog-coverage.test.mjs',
    runner: 'node',
    support: Object.freeze([
      'scripts/paperclip/verify-operation-catalog.mjs',
      'scripts/paperclip/verify-source-lock.mjs',
      'config/paperclip-transport-operations.json',
      'config/paperclip-transport-schemas.json'
    ])
  }),
  'skill-import-copy': Object.freeze({
    path: 'tests/paperclip-patches/skill-import-copy.test.tsx',
    runner: 'vitest'
  }),
  'trusted-bootstrap-context': Object.freeze({
    path: 'tests/paperclip-patches/world-lifecycle-adapter.test.mjs',
    runner: 'node'
  }),
  'ui-embed-entry': Object.freeze({
    path: 'tests/paperclip-patches/ui-embed-entry.test.tsx',
    runner: 'vitest'
  }),
  'ui-host-adapters': Object.freeze({
    path: 'tests/paperclip-patches/ui-host-adapters.test.tsx',
    runner: 'vitest'
  }),
  'upstream-app-restore': Object.freeze({
    path: 'tests/paperclip-patches/world-lifecycle-adapter.test.mjs',
    runner: 'node'
  }),
  'verified-cli-executable-authority': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
        runner: 'vitest'
      })
    ])
  }),
  'managed-workspace-session-continuity': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
        runner: 'vitest'
      })
    ])
  }),
  'held-cli-spawn-custody': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/managed-workspace-session-continuity.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
        runner: 'vitest'
      })
    ])
  }),
  'held-cli-environment-probe-custody': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
        runner: 'vitest'
      })
    ])
  }),
  'held-cli-custody-basename': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-managed-cli-engine-policy.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/held-cli-custody-basename.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/held-cli-environment-probe-custody.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/held-cli-spawn-custody.test.ts',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/verified-cli-executable-authority.test.ts',
        runner: 'vitest'
      })
    ])
  }),
  'workspace-route-isolation': Object.freeze({
    tests: Object.freeze([
      Object.freeze({
        path: 'tests/paperclip-patches/embedded-workspace-ui.test.tsx',
        runner: 'vitest'
      }),
      Object.freeze({
        path: 'tests/paperclip-patches/workspace-route-isolation.test.mjs',
        runner: 'node'
      })
    ])
  }),
  'world-lifecycle-adapter': Object.freeze({
    path: 'tests/paperclip-patches/world-lifecycle-adapter.test.mjs',
    runner: 'node'
  }),
  'world-router-isolation': Object.freeze({
    path: 'tests/paperclip-patches/world-router-isolation.test.mjs',
    runner: 'node'
  })
})
export const SUPPORTED_PATCH_TESTS = Object.freeze(
  Object.keys(PATCH_TEST_METADATA).sort(compareCodePoints)
)
const EPOCH_TWO_PATCH_ORDER = Object.freeze([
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
const EPOCH_THREE_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWO_PATCH_ORDER,
  '1002-world-lifecycle-adapter.patch'
])
const EPOCH_FOUR_PATCH_ORDER = Object.freeze([
  ...EPOCH_THREE_PATCH_ORDER,
  '1003-world-router-isolation.patch'
])
const EPOCH_FIVE_PATCH_ORDER = Object.freeze([
  ...EPOCH_FOUR_PATCH_ORDER,
  '1004-embedded-workspace-ui.patch'
])
const EPOCH_SIX_PATCH_ORDER = Object.freeze([
  ...EPOCH_FIVE_PATCH_ORDER,
  '1005-workspace-route-isolation.patch'
])
const EPOCH_SEVEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_SIX_PATCH_ORDER,
  '1006-literal-operation-callsites.patch'
])
const EPOCH_EIGHT_PATCH_ORDER = Object.freeze([
  ...EPOCH_SEVEN_PATCH_ORDER,
  '1007-embedded-managed-cli-engine-policy.patch'
])
const EPOCH_NINE_PATCH_ORDER = Object.freeze([
  ...EPOCH_EIGHT_PATCH_ORDER,
  '1008-verified-cli-executable-authority.patch'
])
const EPOCH_TEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_NINE_PATCH_ORDER,
  '1009-managed-workspace-session-continuity.patch'
])
const EPOCH_ELEVEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_TEN_PATCH_ORDER,
  '1010-held-cli-spawn-custody.patch'
])
const EPOCH_TWELVE_PATCH_ORDER = Object.freeze([
  ...EPOCH_ELEVEN_PATCH_ORDER,
  '1011-held-cli-environment-probe-custody.patch'
])
const EPOCH_THIRTEEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWELVE_PATCH_ORDER,
  '1012-held-cli-custody-basename.patch'
])
const EPOCH_FOURTEEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_THIRTEEN_PATCH_ORDER,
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
  '1023-embedded-core-views-closure.patch'
])
const EPOCH_FIFTEEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_FOURTEEN_PATCH_ORDER,
  '1024-core-remediation.patch',
  '1025-embedded-surface-remediation.patch'
])
const EPOCH_SIXTEEN_PATCH_ORDER = EPOCH_FIFTEEN_PATCH_ORDER
const EPOCH_SEVENTEEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_SIXTEEN_PATCH_ORDER,
  '1026-embedded-locale-fallback.patch'
])
const EPOCH_EIGHTEEN_PATCH_ORDER = EPOCH_SEVENTEEN_PATCH_ORDER
const EPOCH_NINETEEN_PATCH_ORDER = EPOCH_EIGHTEEN_PATCH_ORDER
const EPOCH_TWENTY_PATCH_ORDER = Object.freeze([
  ...EPOCH_NINETEEN_PATCH_ORDER,
  path.basename(EMBEDDED_ISSUE_DIALOG_CLOSE_PATCH_PATH)
])
const EPOCH_TWENTY_TWO_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_PATCH_ORDER,
  path.basename(EMBEDDED_CLAUDE_STRICT_TOOL_SURFACE_PATCH_PATH)
])
const EPOCH_TWENTY_THREE_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_TWO_PATCH_ORDER,
  path.basename(EMBEDDED_CORE_UX_POLISH_PATCH_PATH)
])
const EPOCH_TWENTY_FOUR_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_THREE_PATCH_ORDER,
  path.basename(EMBEDDED_PRODUCTION_CORE_PATCH_PATH),
  path.basename(EMBEDDED_CORE_VISUAL_SYSTEM_PATCH_PATH)
])
const EPOCH_TWENTY_FIVE_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_FOUR_PATCH_ORDER,
  path.basename(EMBEDDED_DUAL_MODE_SHELL_PATCH_PATH)
])
const EPOCH_TWENTY_SIX_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_FIVE_PATCH_ORDER,
  path.basename(EMBEDDED_NATIVE_PROFESSIONAL_MODE_PATCH_PATH)
])
const EPOCH_TWENTY_SEVEN_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_SIX_PATCH_ORDER,
  path.basename(PROFESSIONAL_UI_LOCALE_BOOTSTRAP_PATCH_PATH),
  path.basename(EMBEDDED_SIMPLE_MODE_HARDENING_PATCH_PATH),
  path.basename(EMBEDDED_SIMPLE_MODE_ISOLATION_PATCH_PATH)
])
const EPOCH_TWENTY_EIGHT_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_SEVEN_PATCH_ORDER,
  path.basename(EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V4_PATCH_PATH)
])
const EPOCH_TWENTY_NINE_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_EIGHT_PATCH_ORDER,
  path.basename(EMBEDDED_SIMPLE_MODE_VISUAL_SYSTEM_V5_PATCH_PATH)
])
const EPOCH_THIRTY_PATCH_ORDER = Object.freeze([
  ...EPOCH_TWENTY_NINE_PATCH_ORDER,
  path.basename(EMBEDDED_SIMPLE_DASHBOARD_I18N_V6_PATCH_PATH)
])

class PatchRunnerError extends Error {
  constructor(code, message, report) {
    super(message)
    this.name = 'PatchRunnerError'
    this.code = code
    if (report !== undefined) this.report = report
  }
}

function fail(code, message, report) {
  throw new PatchRunnerError(code, message, report)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactObject(value, keys) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const expected = [...keys].sort(compareCodePoints)
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function requireRepoRelativePath(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    fail('INVALID_PLAN', `${label} must be a repository-relative POSIX path`)
  }
  const normalized = path.posix.normalize(value)
  if (normalized !== value || normalized === '..' || normalized.startsWith('../')) {
    fail('INVALID_PLAN', `${label} must not escape the repository`)
  }
  return normalized
}

function resolveWithin(root, relativePath, label) {
  const normalized = requireRepoRelativePath(relativePath, label)
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(resolvedRoot, ...normalized.split('/'))
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    fail('INVALID_PLAN', `${label} escaped its declared root`)
  }
  return resolved
}

function readSingleOption(argv, prefix) {
  const matches = argv.filter((argument) => argument.startsWith(prefix))
  if (matches.length > 1) fail('INVALID_ARGUMENTS', `Duplicate option: ${prefix}`)
  if (matches.length === 0) return null
  const value = matches[0].slice(prefix.length)
  if (value.length === 0) fail('INVALID_ARGUMENTS', `Missing value for ${prefix}`)
  return value
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('INVALID_ARGUMENTS', 'Arguments must be an array of strings')
  }
  if (argv.length === 0) return { mode: 'default' }

  const known = argv.every(
    (argument) =>
      argument === '--release' ||
      argument === '--self-check' ||
      argument === '--offline' ||
      argument.startsWith('--test=') ||
      argument.startsWith('--candidate=') ||
      argument.startsWith('--through=') ||
      argument.startsWith('--source-lock=')
  )
  if (!known || new Set(argv).size !== argv.length) {
    fail('INVALID_ARGUMENTS', 'Unknown or duplicate patch runner option')
  }

  const hasRelease = argv.includes('--release')
  const hasSelfCheck = argv.includes('--self-check')
  const hasOffline = argv.includes('--offline')
  const testId = readSingleOption(argv, '--test=')
  const candidate = readSingleOption(argv, '--candidate=')
  const through = readSingleOption(argv, '--through=')
  const sourceLockPath = readSingleOption(argv, '--source-lock=')
  if (sourceLockPath !== null && sourceLockPath !== ACTIVE_SOURCE_LOCK_PATH) {
    fail('INVALID_ARGUMENTS', 'Patch runner source lock is not the fixed active epoch')
  }
  const sourceSelection = sourceLockPath === null ? {} : { sourceLockPath }

  if (hasSelfCheck) {
    if (argv.length !== 2 || !hasOffline || sourceLockPath !== null) {
      fail('INVALID_ARGUMENTS', 'Self-check requires exactly --self-check --offline')
    }
    return { mode: 'self-check', offline: true }
  }
  if (hasRelease) {
    if (argv.length !== (sourceLockPath === null ? 1 : 2))
      fail('INVALID_ARGUMENTS', 'Release mode cannot be combined with other options')
    return { mode: 'release', ...sourceSelection }
  }
  if (hasOffline || testId === null || !TEST_ID_PATTERN.test(testId)) {
    fail('INVALID_ARGUMENTS', 'Development mode requires one closed --test identifier')
  }
  if (candidate === null && through === null && argv.length === (sourceLockPath === null ? 1 : 2)) {
    return { mode: 'locked', ...sourceSelection, test: testId }
  }
  if (
    candidate === null ||
    through === null ||
    argv.length !== (sourceLockPath === null ? 3 : 4) ||
    path.posix.basename(candidate) !== through ||
    !PATCH_BASENAME_PATTERN.test(through)
  ) {
    fail('INVALID_ARGUMENTS', 'Candidate mode requires matching --candidate and --through values')
  }
  requireRepoRelativePath(candidate, 'candidate')
  return { candidate, mode: 'candidate', ...sourceSelection, test: testId, through }
}

export function digestPristineTree(root) {
  if (typeof root !== 'string' || root.length === 0 || !fs.statSync(root).isDirectory()) {
    fail('INVALID_PRISTINE_ROOT', 'Pristine root must be an existing directory')
  }
  return createPristineEvidence(path.resolve(root), { rootPath: PRISTINE_ROOT }).digest
}

function normalizeBootstrapResult(result) {
  if (
    !isPlainObject(result) ||
    !Number.isInteger(result.exitCode) ||
    typeof result.stdout !== 'string' ||
    typeof result.stderr !== 'string'
  ) {
    fail('INVALID_BOOTSTRAP_RESULT', 'Bootstrap driver returned an invalid result')
  }
  return {
    exitCode: result.exitCode,
    stderr: result.stderr,
    stdout: result.stdout
  }
}

function defaultBootstrapDriver(invocation) {
  const child = spawnSync(invocation.command, invocation.args, invocation.options)
  return {
    exitCode: Number.isInteger(child.status) ? child.status : 1,
    stderr: child.stderr ?? child.error?.message ?? '',
    stdout: child.stdout ?? ''
  }
}

function buildBootstrapInvocation(
  repositoryRoot,
  cwd,
  offline,
  forwardedArgv,
  denyNetwork = false
) {
  const options = {
    cwd,
    encoding: 'utf8',
    shell: false
  }
  if (denyNetwork) {
    const guardPath = path.join(repositoryRoot, 'scripts/paperclip/deny-build-network.mjs')
    let guardStats
    try {
      guardStats = fs.lstatSync(guardPath)
    } catch {
      fail('INVALID_PLAN', 'Offline build network guard is unavailable')
    }
    if (!guardStats.isFile() || guardStats.isSymbolicLink()) {
      fail('INVALID_PLAN', 'Offline build network guard must be a regular file')
    }
    options.env = {
      ...process.env,
      NODE_OPTIONS: `--import=${pathToFileURL(guardPath).href}`
    }
  }
  return {
    args: [
      path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
      `--mode=${offline ? 'offline' : 'online'}`,
      ...forwardedArgv
    ],
    command: process.execPath,
    options
  }
}

function runGit(cwd, args) {
  const child = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    shell: false
  })
  return {
    exitCode: Number.isInteger(child.status) ? child.status : 1,
    stderr: child.stderr ?? child.error?.message ?? '',
    stdout: child.stdout ?? ''
  }
}

function validatePatchDescriptor(patch, label) {
  if (!isPlainObject(patch)) fail('INVALID_PLAN', `${label} must be an object`)
  requireRepoRelativePath(patch.file, `${label}.file`)
  if (!SHA256_PATTERN.test(patch.sha256)) {
    fail('INVALID_PLAN', `${label}.sha256 must be an exact SHA-256 digest`)
  }
  const basename = path.posix.basename(patch.file)
  const match = basename.match(PATCH_BASENAME_PATTERN)
  if (match === null) fail('INVALID_PLAN', `${label}.file must use a numbered patch basename`)
  return Number.parseInt(match[1], 10)
}

export function validateEpochPatchOrder({ candidateBasename, lockEpoch, lockedBasenames } = {}) {
  const expectedOrder =
    lockEpoch === 2
      ? EPOCH_TWO_PATCH_ORDER
      : lockEpoch === 3
        ? EPOCH_THREE_PATCH_ORDER
        : lockEpoch === 4
          ? EPOCH_FOUR_PATCH_ORDER
          : lockEpoch === 5
            ? EPOCH_FIVE_PATCH_ORDER
            : lockEpoch === 6
              ? EPOCH_SIX_PATCH_ORDER
              : lockEpoch === 7
                ? EPOCH_SEVEN_PATCH_ORDER
                : lockEpoch === 8
                  ? EPOCH_EIGHT_PATCH_ORDER
                  : lockEpoch === 9
                    ? EPOCH_NINE_PATCH_ORDER
                    : lockEpoch === 10
                      ? EPOCH_TEN_PATCH_ORDER
                      : lockEpoch === 11
                        ? EPOCH_ELEVEN_PATCH_ORDER
                        : lockEpoch === 12
                          ? EPOCH_TWELVE_PATCH_ORDER
                          : lockEpoch === 13
                            ? EPOCH_THIRTEEN_PATCH_ORDER
                            : lockEpoch === 14
                              ? EPOCH_FOURTEEN_PATCH_ORDER
                              : lockEpoch === 15
                                ? EPOCH_FIFTEEN_PATCH_ORDER
                                : lockEpoch === 16
                                  ? EPOCH_SIXTEEN_PATCH_ORDER
                                  : lockEpoch === 17
                                    ? EPOCH_SEVENTEEN_PATCH_ORDER
                                    : lockEpoch === 18 || lockEpoch === 19
                                      ? EPOCH_SEVENTEEN_PATCH_ORDER
                                      : lockEpoch === 20
                                        ? EPOCH_TWENTY_PATCH_ORDER
                                        : lockEpoch === 21 || lockEpoch === 22
                                          ? EPOCH_TWENTY_TWO_PATCH_ORDER
                                          : lockEpoch === 23
                                            ? EPOCH_TWENTY_THREE_PATCH_ORDER
                                            : lockEpoch === 24
                                              ? EPOCH_TWENTY_FOUR_PATCH_ORDER
                                              : lockEpoch === 25
                                                ? EPOCH_TWENTY_FIVE_PATCH_ORDER
                                                : lockEpoch === 26
                                                  ? EPOCH_TWENTY_SIX_PATCH_ORDER
                                                  : lockEpoch === 27
                                                    ? EPOCH_TWENTY_SEVEN_PATCH_ORDER
                                                    : lockEpoch === 28
                                                      ? EPOCH_TWENTY_EIGHT_PATCH_ORDER
                                                      : lockEpoch === 29
                                                        ? EPOCH_TWENTY_NINE_PATCH_ORDER
                                                        : lockEpoch === 30
                                                          ? EPOCH_THIRTY_PATCH_ORDER
                                    : null
  if (
    expectedOrder === null ||
    !Array.isArray(lockedBasenames) ||
    lockedBasenames.length !== expectedOrder.length - 1 ||
    lockedBasenames.some((basename, index) => basename !== expectedOrder[index]) ||
    candidateBasename !== expectedOrder.at(-1)
  ) {
    fail('INVALID_CANDIDATE_TAIL', 'Candidate is not the exact epoch-defined successor')
  }
  return [...lockedBasenames, candidateBasename]
}

export function buildPatchTestInvocations(testIds) {
  if (
    !Array.isArray(testIds) ||
    testIds.length === 0 ||
    testIds.some((testId) => typeof testId !== 'string') ||
    new Set(testIds).size !== testIds.length ||
    testIds.some((testId) => !Object.hasOwn(PATCH_TEST_METADATA, testId))
  ) {
    fail('UNKNOWN_PATCH_TEST', 'Patch test selection must be a unique non-empty closed set')
  }
  const selected = uniquePatchTestEntries(testIds)
  const vitestPaths = selected
    .filter(({ runner }) => runner === 'vitest')
    .map(({ path: testPath }) => testPath)
  const nodePaths = selected
    .filter(({ runner }) => runner === 'node')
    .map(({ path: testPath }) => testPath)
  if (vitestPaths.length + nodePaths.length !== selected.length) {
    fail('UNKNOWN_PATCH_TEST', 'Patch test runner kind is not closed')
  }
  return [
    ...(vitestPaths.length === 0
      ? []
      : [
          [
            'exec',
            'vitest',
            'run',
            '--config',
            PATCH_VITEST_CONFIG,
            '--reporter=default',
            ...vitestPaths
          ]
        ]),
    ...(nodePaths.length === 0
      ? []
      : [['exec', process.execPath, '--test', '--test-reporter=spec', ...nodePaths]])
  ]
}

function uniquePatchTestEntries(testIds) {
  const entries = testIds.flatMap((testId) => {
    const metadata = PATCH_TEST_METADATA[testId]
    return Array.isArray(metadata.tests)
      ? metadata.tests
      : [{ path: metadata.path, runner: metadata.runner }]
  })
  if (
    entries.some(
      (entry) =>
        !exactObject(entry, ['path', 'runner']) ||
        typeof entry.path !== 'string' ||
        !['node', 'vitest'].includes(entry.runner)
    )
  ) {
    fail('UNKNOWN_PATCH_TEST', 'Patch test metadata must use closed path and runner records')
  }
  return [...new Map(entries.map((entry) => [`${entry.runner}\0${entry.path}`, entry])).values()].sort(
    (left, right) => compareCodePoints(left.path, right.path)
  )
}

export function buildExternalSupportFiles(testIds) {
  if (
    !Array.isArray(testIds) ||
    testIds.length === 0 ||
    testIds.some((testId) => typeof testId !== 'string') ||
    new Set(testIds).size !== testIds.length ||
    testIds.some((testId) => !Object.hasOwn(PATCH_TEST_METADATA, testId))
  ) {
    fail('UNKNOWN_PATCH_TEST', 'Patch support selection must be a unique non-empty closed set')
  }
  const supportPaths = testIds.flatMap((testId) => {
    const support = PATCH_TEST_METADATA[testId].support ?? []
    if (!Array.isArray(support) || support.some((supportPath) => typeof supportPath !== 'string')) {
      fail('UNKNOWN_PATCH_TEST', 'Patch support metadata must be a closed path array')
    }
    return support
  })
  return [...new Set(supportPaths)].sort(compareCodePoints).map((supportPath) => ({
    destination: supportPath,
    source: supportPath
  }))
}

function validatePlan(plan, bootstrapDriver) {
  if (!isPlainObject(plan) || typeof bootstrapDriver !== 'function') {
    fail('INVALID_PLAN', 'Patch plan and bootstrap driver are required')
  }
  if (typeof plan.repositoryRoot !== 'string' || plan.repositoryRoot.length === 0) {
    fail('INVALID_PLAN', 'repositoryRoot is required')
  }
  requireRepoRelativePath(plan.pristineRoot, 'pristineRoot')
  if (!SHA256_PATTERN.test(plan.expectedPristineDigest)) {
    fail('INVALID_PLAN', 'expectedPristineDigest must be an exact SHA-256 digest')
  }
  if (!Array.isArray(plan.lockedPatches)) fail('INVALID_PLAN', 'lockedPatches must be an array')
  if (!Array.isArray(plan.externalTests) || plan.externalTests.length === 0) {
    fail('INVALID_PLAN', 'At least one exact external test is required')
  }
  if (!Array.isArray(plan.externalSupportFiles)) {
    fail('INVALID_PLAN', 'externalSupportFiles must be an explicit array')
  }
  for (const field of ['installArgv', 'buildArgv']) {
    if (
      !Array.isArray(plan[field]) ||
      plan[field].length === 0 ||
      plan[field].some((item) => typeof item !== 'string')
    ) {
      fail('INVALID_PLAN', `${field} must be a non-empty argv array`)
    }
  }
  if (
    !Array.isArray(plan.testArgvList) ||
    plan.testArgvList.length === 0 ||
    plan.testArgvList.some(
      (argv) =>
        !Array.isArray(argv) || argv.length === 0 || argv.some((item) => typeof item !== 'string')
    ) ||
    new Set(plan.testArgvList.map((argv) => JSON.stringify(argv))).size !== plan.testArgvList.length
  ) {
    fail('INVALID_PLAN', 'testArgvList must contain unique non-empty argv arrays')
  }
  if (typeof plan.offline !== 'boolean') fail('INVALID_PLAN', 'offline must be explicit')
  if (typeof plan.denyNetworkDuringBuild !== 'boolean') {
    fail('INVALID_PLAN', 'denyNetworkDuringBuild must be explicit')
  }

  let expectedPatchNumber = 1
  const lockedFiles = new Set()
  for (const [index, patch] of plan.lockedPatches.entries()) {
    const patchNumber = validatePatchDescriptor(patch, `lockedPatches[${index}]`)
    const basename = path.posix.basename(patch.file)
    const expectedBasename = Array.isArray(plan.patchOrder) ? plan.patchOrder[index] : null
    if (
      (expectedBasename === null
        ? patchNumber !== expectedPatchNumber
        : basename !== expectedBasename) ||
      lockedFiles.has(patch.file)
    ) {
      fail(
        'INVALID_PATCH_PREFIX',
        'Locked patches must be a unique continuous prefix starting at 0001'
      )
    }
    lockedFiles.add(patch.file)
    expectedPatchNumber += 1
  }

  if (plan.mode === 'candidate') {
    if (plan.sourceState !== 'patching') {
      fail('CANDIDATE_REQUIRES_PATCHING', 'Candidate patches require source state patching')
    }
    const candidateNumber = validatePatchDescriptor(plan.candidatePatch, 'candidatePatch')
    const candidateBasename = path.posix.basename(plan.candidatePatch.file)
    if (path.posix.basename(plan.candidatePatch.file) !== plan.through) {
      fail('CANDIDATE_THROUGH_MISMATCH', 'Candidate basename must exactly equal through')
    }
    if (Array.isArray(plan.patchOrder)) {
      validateEpochPatchOrder({
        candidateBasename,
        lockEpoch: plan.lockEpoch,
        lockedBasenames: plan.lockedPatches.map((patch) => path.posix.basename(patch.file))
      })
    }
    if (
      (Array.isArray(plan.patchOrder)
        ? plan.patchOrder.at(-1) !== candidateBasename
        : candidateNumber !== expectedPatchNumber) ||
      lockedFiles.has(plan.candidatePatch.file)
    ) {
      fail(
        'INVALID_CANDIDATE_TAIL',
        'Candidate must be the single next patch after the locked prefix'
      )
    }
  } else {
    if (plan.candidatePatch !== null && plan.candidatePatch !== undefined) {
      fail('INVALID_PLAN', 'Non-candidate modes cannot include a candidate patch')
    }
    if (plan.through !== null && plan.through !== undefined) {
      fail('INVALID_PLAN', 'Non-candidate modes cannot include through')
    }
    if (plan.mode === 'locked' && !SOURCE_STATES.has(plan.sourceState)) {
      fail('INVALID_SOURCE_STATE', 'Locked-prefix development requires patching or complete state')
    }
    if ((plan.mode === 'default' || plan.mode === 'release') && plan.sourceState !== 'complete') {
      fail('INVALID_SOURCE_STATE', 'Default and release modes require complete state')
    }
    if (!new Set(['locked', 'default', 'release']).has(plan.mode)) {
      fail('INVALID_PLAN', `Unknown patch plan mode: ${plan.mode}`)
    }
  }

  const destinations = new Set()
  for (const [index, externalTest] of plan.externalTests.entries()) {
    if (!isPlainObject(externalTest))
      fail('INVALID_PLAN', `externalTests[${index}] must be an object`)
    requireRepoRelativePath(externalTest.source, `externalTests[${index}].source`)
    requireRepoRelativePath(externalTest.destination, `externalTests[${index}].destination`)
    if (destinations.has(externalTest.destination))
      fail('INVALID_PLAN', 'External test destinations must be unique')
    destinations.add(externalTest.destination)
  }
  for (const [index, externalSupport] of plan.externalSupportFiles.entries()) {
    if (!exactObject(externalSupport, ['destination', 'source'])) {
      fail('INVALID_PLAN', `externalSupportFiles[${index}] must be a closed object`)
    }
    requireRepoRelativePath(externalSupport.source, `externalSupportFiles[${index}].source`)
    requireRepoRelativePath(
      externalSupport.destination,
      `externalSupportFiles[${index}].destination`
    )
    if (
      externalSupport.source !== externalSupport.destination ||
      destinations.has(externalSupport.destination)
    ) {
      fail('INVALID_PLAN', 'External support paths must be same-path and globally unique')
    }
    destinations.add(externalSupport.destination)
  }
}

function attachReport(error, report) {
  if (error instanceof PatchRunnerError) {
    error.report = report
    return error
  }
  return error
}

export function runSelfCheck(
  { offline, repositoryRoot } = {},
  { bootstrapDriver = defaultBootstrapDriver } = {}
) {
  if (offline !== true || typeof repositoryRoot !== 'string' || repositoryRoot.length === 0) {
    fail('INVALID_ARGUMENTS', 'Production self-check requires repositoryRoot and offline=true')
  }
  const result = normalizeBootstrapResult(
    bootstrapDriver(buildBootstrapInvocation(repositoryRoot, repositoryRoot, true, ['--version']))
  )
  if (result.exitCode !== 0) {
    fail('PNPM_BOOTSTRAP_FAILED', 'Pinned pnpm bootstrap failed')
  }
  const version = result.stdout.trim()
  if (version !== PINNED_PNPM_VERSION) {
    fail('PNPM_VERSION_MISMATCH', `Expected pnpm ${PINNED_PNPM_VERSION}, received ${version}`)
  }
  return {
    bootstrapScript: 'scripts/paperclip/bootstrap-pnpm.mjs',
    mode: 'offline',
    status: 'pass',
    version
  }
}

function loadJson(file, code, message) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    fail(code, message)
  }
}

function validateLockedPrefix(sourceLock, repositoryRoot, sourceLockPath) {
  const through = sourceLock.patches.at(-1)?.file
  if (through === undefined) {
    validateSourceLock({
      lock: sourceLock,
      mode: 'acquisition',
      repositoryRoot,
      sourceLockPath,
      through: null
    })
    return
  }
  validateSourceLock({
    lock: sourceLock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath,
    through: path.posix.basename(through)
  })
}

export function validateVerifiedStoreReport({
  predecessorSourceLock,
  report,
  repositoryRoot,
  sourceLock
} = {}) {
  let predecessorSourceLockDigest
  let sourceLockDigest
  try {
    predecessorSourceLockDigest = canonicalSourceLockDigest(predecessorSourceLock)
    sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  } catch {
    fail('OFFLINE_CACHE_MISS', 'Verified pnpm store report authority is invalid')
  }
  const expectedStorePath = path.join(
    path.resolve(repositoryRoot),
    '.cache/paperclip/pnpm-store',
    sourceLockDigest,
    'store'
  )
  if (
    !exactObject(report, [
      'contentDigest',
      'files',
      'mode',
      'predecessorSourceLockDigest',
      'schemaVersion',
      'sourceLockDigest',
      'status',
      'storePath'
    ]) ||
    report.schemaVersion !== 2 ||
    report.status !== 'pass' ||
    report.mode !== 'offline' ||
    report.sourceLockDigest !== sourceLockDigest ||
    report.predecessorSourceLockDigest !== predecessorSourceLockDigest ||
    !SHA256_PATTERN.test(report.contentDigest) ||
    !Number.isSafeInteger(report.files) ||
    report.files <= 0 ||
    typeof report.storePath !== 'string' ||
    !path.isAbsolute(report.storePath) ||
    path.resolve(report.storePath) !== report.storePath ||
    report.storePath !== expectedStorePath
  ) {
    fail('OFFLINE_CACHE_MISS', 'Verified pnpm store report is invalid')
  }
  return report.storePath
}

export function resolveProductionStore(repositoryRoot, sourceLock, predecessorSourceLock) {
  const report = resolveVerifiedPnpmStore({
    cacheRoot: path.join(path.resolve(repositoryRoot), '.cache/paperclip'),
    repositoryRoot,
    sourceLockPath: ACTIVE_SOURCE_LOCK_PATH
  })
  return validateVerifiedStoreReport({
    predecessorSourceLock,
    report,
    repositoryRoot,
    sourceLock
  })
}

export function buildProductionPlan(options = {}) {
  if (!exactObject(options, ['repositoryRoot', 'selection'])) {
    fail('INVALID_ARGUMENTS', 'Production patch plan input must be closed')
  }
  const { repositoryRoot, selection } = options
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    !isPlainObject(selection)
  ) {
    fail('INVALID_ARGUMENTS', 'Production patch plan input is incomplete')
  }
  const repository = path.resolve(repositoryRoot)
  const sourceLockPath = selection.sourceLockPath ?? ACTIVE_SOURCE_LOCK_PATH
  if (sourceLockPath !== ACTIVE_SOURCE_LOCK_PATH) {
    fail('INVALID_ARGUMENTS', 'Selection did not bind the fixed active source lock')
  }
  const sourceLock = loadSourceLock(path.join(repository, sourceLockPath))
  const predecessorSourceLock = loadSourceLock(path.join(repository, PREDECESSOR_SOURCE_LOCK_PATH))
  const anchorSourceLock = loadSourceLock(path.join(repository, ANCHOR_SOURCE_LOCK_PATH))
  const manifest = loadJson(
    path.join(repository, ANCHOR_MANIFEST_PATH),
    'INVALID_ANCHOR_MANIFEST',
    'Paperclip anchor manifest is unavailable or invalid JSON'
  )
  validateAnchorManifest({
    manifest,
    repositoryRoot: repository,
    sourceLock: anchorSourceLock
  })

  if (selection.mode === 'locked' || selection.mode === 'candidate') {
    validateLockedPrefix(sourceLock, repository, sourceLockPath)
  } else if (selection.mode === 'default' || selection.mode === 'release') {
    validateSourceLock({
      lock: sourceLock,
      mode: 'release',
      repositoryRoot: repository,
      sourceLockPath,
      through: null
    })
  } else {
    fail('INVALID_ARGUMENTS', 'Selection cannot produce a patch replay plan')
  }

  const testIds =
    selection.mode === 'locked' || selection.mode === 'candidate'
      ? [selection.test]
      : Object.keys(PATCH_TEST_METADATA)
  if (testIds.some((testId) => !Object.hasOwn(PATCH_TEST_METADATA, testId))) {
    fail('UNKNOWN_PATCH_TEST', 'Patch test is not in the closed production set')
  }
  const externalTests = uniquePatchTestEntries(testIds).map(({ path: testPath }) => ({
    destination: testPath,
    source: testPath
  }))
  const externalSupportFiles = buildExternalSupportFiles(testIds)
  const lockedPatches = sourceLock.patches.map(({ file, sha256 }) => ({ file, sha256 }))
  let candidatePatch = null
  if (selection.mode === 'candidate') {
    const candidatePath = resolveWithin(repository, selection.candidate, 'candidate')
    let candidateBytes
    try {
      candidateBytes = fs.readFileSync(candidatePath)
    } catch {
      fail('CANDIDATE_PATCH_MISSING', 'Candidate patch is unavailable')
    }
    candidatePatch = {
      file: selection.candidate,
      sha256: sha256Bytes(candidateBytes)
    }
  }
  const buildSuite = manifest.suites.find((suite) => suite.id === 'build')
  const storePath = resolveProductionStore(repository, sourceLock, predecessorSourceLock)
  return {
    buildArgv: [...buildSuite.pnpmArgv],
    candidatePatch,
    denyNetworkDuringBuild: true,
    expectedPristineDigest: sourceLock.pristine.digest,
    externalSupportFiles,
    externalTests,
    installArgv: [
      'install',
      '--offline',
      '--frozen-lockfile',
      '--side-effects-cache=false',
      '--package-import-method=copy',
      '--store-dir',
      storePath
    ],
    lockedPatches,
    lockEpoch: sourceLock.lockEpoch,
    mode: selection.mode,
    offline: true,
    pristineRoot: PRISTINE_ROOT,
    patchOrder: EPOCH_THIRTY_PATCH_ORDER,
    repositoryRoot: repository,
    sourceLockPath,
    sourceState: sourceLock.state,
    testArgvList: buildPatchTestInvocations(testIds),
    through: selection.mode === 'candidate' ? selection.through : null
  }
}

export function runPatchContract(plan, { bootstrapDriver = defaultBootstrapDriver } = {}) {
  validatePlan(plan, bootstrapDriver)
  const repositoryRoot = path.resolve(plan.repositoryRoot)
  const pristineRoot = resolveWithin(repositoryRoot, plan.pristineRoot, 'pristineRoot')
  const beforeDigest = digestPristineTree(pristineRoot)
  const report = {
    bootstrap: {
      calls: 0,
      mode: plan.offline ? 'offline' : 'online',
      script: 'scripts/paperclip/bootstrap-pnpm.mjs',
      version: null
    },
    build: null,
    cleanup: { removed: false },
    externalSupportFiles: [],
    externalTests: [],
    install: null,
    mode: plan.mode,
    patches: [],
    pristine: {
      after: null,
      before: beforeDigest,
      expected: plan.expectedPristineDigest,
      unchanged: false
    },
    schemaVersion: 1,
    sourceState: plan.sourceState,
    test: null
  }
  if (beforeDigest !== plan.expectedPristineDigest) {
    report.pristine.after = beforeDigest
    fail('PRISTINE_DIGEST_MISMATCH', 'Pristine source does not match its locked digest', report)
  }

  let primaryError = null
  let temporaryTree = null
  try {
    const patchWorkRoot = resolveWithin(
      repositoryRoot,
      '.cache/paperclip/patch-work',
      'patch work authority'
    )
    fs.mkdirSync(patchWorkRoot, { recursive: true })
    const patchWorkStats = fs.lstatSync(patchWorkRoot)
    if (!patchWorkStats.isDirectory() || patchWorkStats.isSymbolicLink()) {
      fail('INVALID_PLAN', 'Patch work authority must be a regular directory', report)
    }
    temporaryTree = fs.mkdtempSync(path.join(patchWorkRoot, 'replay-'))
    fs.cpSync(pristineRoot, temporaryTree, {
      errorOnExist: false,
      preserveTimestamps: true,
      recursive: true,
      verbatimSymlinks: true
    })

    const gitInit = runGit(temporaryTree, ['init', '--quiet'])
    if (gitInit.exitCode !== 0)
      fail('GIT_INIT_FAILED', 'Failed to initialize temporary Git tree', report)

    const patches =
      plan.mode === 'candidate'
        ? [
            ...plan.lockedPatches.map((patch) => ({ ...patch, source: 'locked' })),
            { ...plan.candidatePatch, source: 'candidate' }
          ]
        : plan.lockedPatches.map((patch) => ({ ...patch, source: 'locked' }))

    for (const patch of patches) {
      const patchPath = resolveWithin(repositoryRoot, patch.file, 'patch.file')
      const patchBytes = fs.readFileSync(patchPath)
      if (sha256Bytes(patchBytes) !== patch.sha256) {
        fail('PATCH_DIGEST_MISMATCH', `Patch digest mismatch: ${patch.file}`, report)
      }
      const patchReport = {
        applyExit: null,
        checkExit: null,
        file: patch.file,
        sha256: patch.sha256,
        source: patch.source
      }
      report.patches.push(patchReport)
      const check = runGit(temporaryTree, ['apply', '--check', '--', patchPath])
      patchReport.checkExit = check.exitCode
      if (check.exitCode !== 0) {
        fail('PATCH_CHECK_FAILED', `git apply --check failed for ${patch.file}`, report)
      }
      const apply = runGit(temporaryTree, ['apply', '--', patchPath])
      patchReport.applyExit = apply.exitCode
      if (apply.exitCode !== 0)
        fail('PATCH_APPLY_FAILED', `git apply failed for ${patch.file}`, report)
    }

    for (const externalTest of plan.externalTests) {
      const source = resolveWithin(repositoryRoot, externalTest.source, 'externalTest.source')
      if (!fs.statSync(source).isFile())
        fail('EXTERNAL_TEST_MISSING', `Missing external test: ${externalTest.source}`, report)
      const destination = resolveWithin(
        temporaryTree,
        externalTest.destination,
        'externalTest.destination'
      )
      fs.mkdirSync(path.dirname(destination), { recursive: true })
      fs.copyFileSync(source, destination)
      const sourceDigest = sha256Bytes(fs.readFileSync(source))
      if (sha256Bytes(fs.readFileSync(destination)) !== sourceDigest) {
        fail(
          'EXTERNAL_TEST_COPY_MISMATCH',
          `External test copy mismatch: ${externalTest.source}`,
          report
        )
      }
      report.externalTests.push({
        destination: externalTest.destination,
        sha256: sourceDigest,
        source: externalTest.source
      })
    }

    for (const externalSupport of plan.externalSupportFiles) {
      const source = resolveWithin(repositoryRoot, externalSupport.source, 'externalSupport.source')
      let sourceStats
      try {
        sourceStats = fs.lstatSync(source)
      } catch {
        fail(
          'EXTERNAL_SUPPORT_MISSING',
          `Missing external support: ${externalSupport.source}`,
          report
        )
      }
      if (!sourceStats.isFile() || sourceStats.isSymbolicLink()) {
        fail(
          'EXTERNAL_SUPPORT_MISSING',
          `External support must be a regular file: ${externalSupport.source}`,
          report
        )
      }
      const destination = resolveWithin(
        temporaryTree,
        externalSupport.destination,
        'externalSupport.destination'
      )
      if (fs.existsSync(destination)) {
        fail(
          'EXTERNAL_SUPPORT_COLLISION',
          `External support destination already exists: ${externalSupport.destination}`,
          report
        )
      }
      fs.mkdirSync(path.dirname(destination), { recursive: true })
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL)
      const sourceDigest = sha256Bytes(fs.readFileSync(source))
      if (sha256Bytes(fs.readFileSync(destination)) !== sourceDigest) {
        fail(
          'EXTERNAL_SUPPORT_COPY_MISMATCH',
          `External support copy mismatch: ${externalSupport.source}`,
          report
        )
      }
      report.externalSupportFiles.push({
        destination: externalSupport.destination,
        sha256: sourceDigest,
        source: externalSupport.source
      })
    }

    const vitestConfigPath = path.join(temporaryTree, PATCH_VITEST_CONFIG)
    if (fs.existsSync(vitestConfigPath)) {
      fail('EXTERNAL_TEST_CONFIG_COLLISION', 'Temporary Vitest config path already exists', report)
    }
    fs.writeFileSync(
      vitestConfigPath,
      [
        'export default {',
        '  esbuild: {',
        '    tsconfigRaw: {',
        '      compilerOptions: {',
        '        jsx: "react-jsx",',
        '        module: "ESNext",',
        '        moduleResolution: "Bundler",',
        '        target: "ES2022"',
        '      }',
        '    }',
        '  },',
        '  test: {',
        `    include: [${plan.externalTests
          .map(({ destination }) => JSON.stringify(destination))
          .join(', ')}],`,
        '    passWithNoTests: false',
        '  }',
        '}',
        ''
      ].join('\n'),
      { encoding: 'utf8', flag: 'wx' }
    )
    const externalTestTsconfig = resolveWithin(
      temporaryTree,
      'tests/paperclip-patches/tsconfig.json',
      'external test tsconfig'
    )
    if (fs.existsSync(externalTestTsconfig)) {
      fail('EXTERNAL_TEST_CONFIG_COLLISION', 'External test tsconfig path already exists', report)
    }
    fs.writeFileSync(
      externalTestTsconfig,
      `${JSON.stringify(
        {
          compilerOptions: {
            jsx: 'react-jsx',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            target: 'ES2022'
          },
          include: ['*.test.ts', '*.test.tsx']
        },
        null,
        2
      )}\n`,
      { encoding: 'utf8', flag: 'wx' }
    )

    const invokeBootstrap = (forwardedArgv, denyNetwork = false) => {
      report.bootstrap.calls += 1
      return normalizeBootstrapResult(
        bootstrapDriver(
          buildBootstrapInvocation(
            repositoryRoot,
            temporaryTree,
            plan.offline,
            forwardedArgv,
            denyNetwork
          )
        )
      )
    }

    const versionResult = invokeBootstrap(['--version'])
    if (versionResult.exitCode !== 0)
      fail('PNPM_BOOTSTRAP_FAILED', 'Pinned pnpm bootstrap failed', report)
    report.bootstrap.version = versionResult.stdout.trim()
    if (report.bootstrap.version !== PINNED_PNPM_VERSION) {
      fail(
        'PNPM_VERSION_MISMATCH',
        `Expected pnpm ${PINNED_PNPM_VERSION}, received ${report.bootstrap.version}`,
        report
      )
    }

    report.install = invokeBootstrap(['--', ...plan.installArgv])
    if (report.install.exitCode !== 0) {
      fail(
        plan.offline ? 'OFFLINE_CACHE_MISS' : 'DEPENDENCY_INSTALL_FAILED',
        'Pinned pnpm dependency installation failed',
        report
      )
    }
    report.test = []
    for (const testArgv of plan.testArgvList) {
      const testResult = invokeBootstrap(['--', ...testArgv])
      report.test.push(testResult)
      if (testResult.exitCode !== 0) fail('PATCH_TEST_FAILED', 'Patch test failed', report)
    }
    report.build = invokeBootstrap(['--', ...plan.buildArgv], plan.denyNetworkDuringBuild)
    if (report.build.exitCode !== 0) fail('UPSTREAM_BUILD_FAILED', 'Upstream build failed', report)
  } catch (error) {
    primaryError = attachReport(error, report)
  } finally {
    try {
      report.pristine.after = digestPristineTree(pristineRoot)
    } catch {
      report.pristine.after = null
    }
    report.pristine.unchanged =
      report.pristine.after === report.pristine.before &&
      report.pristine.after === report.pristine.expected
    if (temporaryTree !== null) {
      fs.rmSync(temporaryTree, { force: true, recursive: true })
      report.cleanup.removed = !fs.existsSync(temporaryTree)
    }
  }

  if (!report.pristine.unchanged) {
    fail('PRISTINE_MUTATED', 'Pristine source changed while replaying patches', report)
  }
  if (primaryError !== null) throw primaryError
  return report
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  try {
    const selection = parseArguments(process.argv.slice(2))
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    let result
    if (selection.mode === 'self-check') {
      result = runSelfCheck({ offline: true, repositoryRoot })
    } else {
      const plan = buildProductionPlan({ repositoryRoot, selection })
      try {
        result = runPatchContract(plan)
      } finally {
        const sourceLock = loadSourceLock(path.join(repositoryRoot, ACTIVE_SOURCE_LOCK_PATH))
        const predecessorSourceLock = loadSourceLock(
          path.join(repositoryRoot, PREDECESSOR_SOURCE_LOCK_PATH)
        )
        resolveProductionStore(repositoryRoot, sourceLock, predecessorSourceLock)
      }
    }
    process.stdout.write(`${JSON.stringify(result)}\n`)
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_PATCH_RUNNER_ERROR'
    process.stderr.write(
      `${JSON.stringify({ code, message: error?.message, report: error?.report })}\n`
    )
    process.exitCode = 1
  }
}
