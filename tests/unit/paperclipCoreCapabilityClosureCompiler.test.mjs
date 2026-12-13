import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const compilerPath = path.join(
  repositoryRoot,
  'scripts/paperclip/build-core-capability-closure.mjs'
)
const profilePath = path.join(repositoryRoot, 'config/paperclip-core-profile.json')
const cacheRoot = os.tmpdir()

function readSourceLock(epoch) {
  const lockPath = path.join(repositoryRoot, `vendor/paperclip/source-locks/epoch-${epoch}.json`)
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  assert.equal(lock.lockEpoch, epoch)
  return lock
}

function readFrozenProfile(lock, authorityEpoch) {
  const root = `specs/012-paperclip-product-parity/evidence/epoch-${authorityEpoch}-core-authority`
  const readVerified = (record, name) => {
    assert.equal(record.path, `${root}/${name}`)
    const bytes = fs.readFileSync(path.join(repositoryRoot, record.path))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256)
    return JSON.parse(bytes.toString('utf8'))
  }
  const manifest = readVerified(lock.coreAuthority, 'core-authority.json')
  assert.equal(manifest.sourceTree, lock.source.tree)
  const profiles = manifest.artifacts.filter(({ kind }) => kind === 'profile')
  assert.equal(profiles.length, 1)
  return readVerified(profiles[0], 'paperclip-core-profile.json')
}

function applyPatch(root, patchPath) {
  const result = spawnSync('git', ['apply', '--whitespace=nowarn', patchPath], {
    cwd: root,
    encoding: 'utf8',
    shell: false
  })
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(patchPath)}: ${result.stderr || result.stdout}`
  )
}

function hasObjectKey(value, key) {
  if (Array.isArray(value)) return value.some((entry) => hasObjectKey(entry, key))
  if (value === null || typeof value !== 'object') return false
  return Object.hasOwn(value, key) || Object.values(value).some((entry) => hasObjectKey(entry, key))
}

function assertCandidateCli(expected) {
  const temporaryRoot = fs.mkdtempSync(path.join(cacheRoot, 'paperclip-closure-cli-'))
  const run = (args, extraEnv = {}) =>
    spawnSync(process.execPath, [compilerPath, ...args], {
      cwd: temporaryRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        TMPDIR: temporaryRoot,
        TMP: temporaryRoot,
        TEMP: temporaryRoot,
        ...extraEnv
      },
      maxBuffer: 16 * 1024 * 1024,
      shell: false
    })
  try {
    const invalid = run(['--mode=candidate', '--source-root=.'])
    assert.equal(invalid.status, 1)
    assert.equal(invalid.stdout, '')
    assert.equal(JSON.parse(invalid.stderr).code, 'INVALID_ARGUMENTS')
    assert.deepEqual(fs.readdirSync(temporaryRoot), [])

    const success = run(['--mode=candidate'])
    assert.equal(success.status, 0, success.stderr || success.error?.message)
    assert.deepEqual(JSON.parse(success.stdout), expected)
    assert.deepEqual(fs.readdirSync(temporaryRoot), [])

    const unavailableGit = run(['--mode=candidate'], { PATH: temporaryRoot })
    assert.equal(unavailableGit.status, 1)
    assert.equal(unavailableGit.stdout, '')
    assert.equal(JSON.parse(unavailableGit.stderr).code, 'PATCH_APPLY_FAILED')
    assert.deepEqual(fs.readdirSync(temporaryRoot), [])
  } finally {
    fs.rmSync(temporaryRoot, { force: true, recursive: true })
  }
}

test('compiles candidate-only Core UI callsite and server route closure', async () => {
  assert.equal(
    fs.existsSync(compilerPath),
    true,
    'T015 RED: repo-local Core capability closure compiler does not exist'
  )
  assert.equal(
    fs.existsSync(profilePath),
    true,
    'T015 RED: fixed Core capability profile does not exist'
  )

  const compiler = await import(pathToFileURL(compilerPath).href)
  const historicalLock = readSourceLock(14)
  const firstAuthorityLock = readSourceLock(15)
  const sourceLock = readSourceLock(30)
  assert.equal(firstAuthorityLock.predecessor.path, 'vendor/paperclip/source-locks/epoch-14.json')
  assert.deepEqual(
    sourceLock.patches.slice(0, historicalLock.patches.length),
    historicalLock.patches
  )
  const historicalProfile = readFrozenProfile(firstAuthorityLock, 15)
  assert.deepEqual(compiler.validateCoreProfile(historicalProfile), historicalProfile)
  assert.equal(historicalProfile.sourceTree, historicalLock.source.tree)
  const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'))
  assert.deepEqual(profile, readFrozenProfile(sourceLock, 27))
  assert.deepEqual(compiler.validateCoreProfile(profile), profile)
  assert.deepEqual(Object.keys(profile).sort(), [
    'authority',
    'families',
    'kind',
    'schemaVersion',
    'sourceTree'
  ])
  assert.equal(profile.authority, 'candidate-roots-only')
  assert.equal(profile.kind, 'paperclip-core-capability-profile')
  assert.equal(profile.sourceTree, sourceLock.source.tree)
  assert.deepEqual(
    profile.families.map(({ family }) => family),
    ['companies', 'issues', 'projects', 'agents', 'approvals']
  )

  assert.throws(
    () => compiler.validateCoreProfile({ ...profile, runtimeOperation: '/api/*' }),
    (error) => error?.code === 'INVALID_CORE_PROFILE'
  )
  assert.throws(
    () =>
      compiler.validateCoreProfile({
        ...profile,
        families: [...profile.families, profile.families[0]]
      }),
    (error) => error?.code === 'INVALID_CORE_PROFILE'
  )

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-core-closure-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      filter: (source) =>
        !/^(?:\.env(?:\..*)?|secrets|.*\.(?:pem|key))$/u.test(path.basename(source)),
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of historicalLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }
    assertCandidateClosure({
      compiler,
      profile: historicalProfile,
      scratchRoot,
      sourceLock: historicalLock
    })
    assert.throws(
      () => compiler.buildCoreCapabilityClosure({ profile, sourceRoot: scratchRoot }),
      (error) =>
        error?.code === 'CORE_PROFILE_ENTRY_MISSING' &&
        error.message.endsWith('EmbeddedCoreEntityDetail.tsx')
    )

    for (const patch of sourceLock.patches.slice(historicalLock.patches.length)) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }
    assertCandidateCli(assertCandidateClosure({ compiler, profile, scratchRoot, sourceLock }))
  } finally {
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})

function assertCandidateClosure({ compiler, profile, scratchRoot, sourceLock }) {
  const report = compiler.buildCoreCapabilityClosure({
    profile,
    sourceRoot: scratchRoot
  })
  assert.deepEqual(Object.keys(report).sort(), [
    'authority',
    'disabled',
    'matches',
    'profileFamilies',
    'reachableUiFiles',
    'schemaVersion',
    'serverRoutes',
    'sourceTree',
    'uiCallsites'
  ])
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.authority, 'candidate-only')
  assert.equal(report.sourceTree, sourceLock.source.tree)
  assert.deepEqual(report.profileFamilies, [
    'companies',
    'issues',
    'projects',
    'agents',
    'approvals'
  ])
  assert.ok(report.reachableUiFiles.length > profile.families.length)
  assert.ok(report.uiCallsites.length > 0, 'Core UI callsites must not collect zero')
  assert.ok(report.serverRoutes.length > 0, 'Core server routes must not collect zero')
  assert.ok(report.matches.length > 0, 'fixed method-template matches must not collect zero')

  const disabledKeys = new Set(
    report.disabled.map(({ surface, anchor }) => `${surface}\0${anchor}`)
  )
  const matchedUi = new Set(report.matches.map(({ uiAnchor }) => uiAnchor))
  const matchedServer = new Set(report.matches.map(({ serverAnchor }) => serverAnchor))
  for (const callsite of report.uiCallsites) {
    assert.equal(
      matchedUi.has(callsite.anchor) || disabledKeys.has(`ui-callsite\0${callsite.anchor}`),
      true,
      `UI callsite is neither matched nor explicitly disabled: ${callsite.anchor}`
    )
  }
  for (const route of report.serverRoutes) {
    assert.equal(
      matchedServer.has(route.anchor) || disabledKeys.has(`server-route\0${route.anchor}`),
      true,
      `server route is neither matched nor explicitly disabled: ${route.anchor}`
    )
  }
  assert.equal(
    report.disabled.some(
      ({ surface, reason }) => surface === 'ui-callsite' && reason === 'dynamic-ui-callsite'
    ),
    true,
    'dynamic or unresolved UI paths must be explicitly disabled'
  )
  assert.equal(
    hasObjectKey(report, 'operationId'),
    false,
    'candidate closure must not become runtime operation authority'
  )
  return report
}
