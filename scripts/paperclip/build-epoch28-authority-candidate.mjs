#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildOfflineReplayCopyOptions,
  resolveVerifiedPnpmStore
} from './acquire-upstream.mjs'
import { buildCoreAuthorityCandidate } from './build-embed.mjs'
import { createRuntimeSourceProfiles } from './runtime-source-profiles.mjs'
import {
  canonicalSourceLockDigest,
  validateSourceLock
} from './verify-source-lock.mjs'

const SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-28.json'
const APPROVED_EXTERNAL_ROOT =
  '/Volumes/Lenovo/tmp/githave/codex-feat-paperclip-agent-workspace'

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function parseRoot(argv) {
  if (argv.length !== 1 || !argv[0].startsWith('--root=')) {
    fail('EPOCH28_CANDIDATE_ARGUMENTS_INVALID', 'Use one absolute --root path')
  }
  const root = path.resolve(argv[0].slice('--root='.length))
  if (
    !path.isAbsolute(root) ||
    root === APPROVED_EXTERNAL_ROOT ||
    !root.startsWith(`${APPROVED_EXTERNAL_ROOT}${path.sep}`)
  ) {
    fail('EPOCH28_CANDIDATE_ARGUMENTS_INVALID', 'Candidate root escaped the approved external disk')
  }
  return root
}

function run(command, args, options) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
    ...options
  })
  if (result.error !== undefined || result.status !== 0) {
    fail(
      'EPOCH28_CANDIDATE_COMMAND_FAILED',
      `${command} ${args.join(' ')} failed: ${result.stderr || result.stdout || result.error?.message}`
    )
  }
  return result
}

async function main() {
  const candidateRoot = parseRoot(process.argv.slice(2))
  if (fs.existsSync(candidateRoot)) {
    fail('EPOCH28_CANDIDATE_OUTPUT_EXISTS', 'Epoch28 candidate root already exists')
  }
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const sourceLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, SOURCE_LOCK_PATH), 'utf8')
  )
  validateSourceLock({
    lock: sourceLock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: SOURCE_LOCK_PATH,
    through: '1037-embedded-simple-mode-visual-system-v4.patch'
  })
  const sourceProfiles = createRuntimeSourceProfiles({
    repositoryRoot,
    sourceLock,
    sourceLockPath: SOURCE_LOCK_PATH
  })
  const patchedRoot = path.join(candidateRoot, 'patched-source')
  const pristineRoot = path.join(candidateRoot, 'pristine-source')
  const embedRoot = path.join(candidateRoot, 'embed-build')
  fs.mkdirSync(candidateRoot, { recursive: false, mode: 0o755 })
  fs.cpSync(sourceProfiles.embedded.sourceRoot, patchedRoot, {
    ...buildOfflineReplayCopyOptions(),
    recursive: true
  })
  fs.cpSync(sourceProfiles.professional.sourceRoot, pristineRoot, {
    ...buildOfflineReplayCopyOptions(),
    recursive: true
  })
  for (const patchRecord of sourceProfiles.embedded.patchRecords) {
    run(
      'git',
      [
        'apply',
        '--whitespace=nowarn',
        path.join(repositoryRoot, ...patchRecord.file.split('/'))
      ],
      { cwd: patchedRoot }
    )
  }

  const storePath = resolveVerifiedPnpmStore({
    cacheRoot: path.join(repositoryRoot, '.cache/paperclip'),
    repositoryRoot,
    sourceLockPath: SOURCE_LOCK_PATH
  }).storePath
  for (const workspaceRoot of [patchedRoot, pristineRoot]) {
    run(
      process.execPath,
      [
        path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
        '--mode=offline',
        '--',
        '--dir',
        workspaceRoot,
        'install',
        '--offline',
        '--frozen-lockfile',
        '--side-effects-cache=false',
        '--package-import-method=copy',
        '--store-dir',
        storePath
      ],
      { cwd: repositoryRoot }
    )
  }
  run(
    process.execPath,
    [
      path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
      '--mode=offline',
      '--',
      '--dir',
      pristineRoot,
      '--filter',
      '@paperclipai/ui',
      'run',
      'build'
    ],
    { cwd: repositoryRoot }
  )
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  const embed = buildCoreAuthorityCandidate({
    outputRoot: embedRoot,
    patchedSource: {
      schemaVersion: 1,
      sourceLockDigest,
      status: 'verified',
      workspaceRoot: patchedRoot
    },
    repositoryRoot,
    sourceLock
  })
  process.stdout.write(
    `${JSON.stringify({
      embed,
      fullUiIndex: path.join(pristineRoot, 'ui/dist/index.html'),
      patchedRoot,
      pristineRoot,
      professionalProfile: sourceProfiles.professional.id,
      sourceLockDigest,
      status: 'verified',
      storePath
    })}\n`
  )
}

main().catch((error) => {
  process.stderr.write(
    `${JSON.stringify({
      code: error?.code ?? 'EPOCH28_CANDIDATE_FAILED',
      message: error?.message
    })}\n`
  )
  process.exitCode = 1
})
