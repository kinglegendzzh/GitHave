import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'),
    'utf8'
  )
)
const capabilityPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1017-embedded-capability-profile.patch'
)
const cacheRoot = os.tmpdir()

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

function read(root, relativePath) {
  return fs.readFileSync(path.join(root, ...relativePath.split('/')), 'utf8')
}

function transpile(source, fileName) {
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true
    },
    fileName,
    reportDiagnostics: true
  }).outputText
}

test('limits the embedded App to the default-deny Core route and action profile', async () => {
  assert.equal(
    fs.existsSync(capabilityPatch),
    true,
    'T021 RED: 1017-embedded-capability-profile.patch is not implemented'
  )
  const patchStats = fs.lstatSync(capabilityPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-capability-profile-'))
  const compiledRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-capability-profile-modules-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }

    const profileSource = read(scratchRoot, 'ui/src/embed/core-capability-profile.ts')
    const contextSource = read(scratchRoot, 'ui/src/context/EmbeddedCapabilityContext.tsx')
    const appSource = read(scratchRoot, 'ui/src/App.tsx')
    const entrySource = read(scratchRoot, 'ui/src/embed.tsx')
    const layoutSource = read(scratchRoot, 'ui/src/components/EmbeddedLayout.tsx')

    const profileModulePath = path.join(compiledRoot, 'core-capability-profile.mjs')
    fs.writeFileSync(profileModulePath, transpile(profileSource, 'core-capability-profile.ts'))
    const profileModule = await import(pathToFileURL(profileModulePath).href)
    const { CORE_EMBEDDED_CAPABILITY_PROFILE, allowsEmbeddedAction, allowsEmbeddedRoute } = profileModule

    assert.equal(CORE_EMBEDDED_CAPABILITY_PROFILE.kind, 'githave-paperclip-core-v1')
    assert.equal(Object.isFrozen(CORE_EMBEDDED_CAPABILITY_PROFILE), true)

    for (const route of [
      '/issues',
      '/issues/issue-1',
      '/projects',
      '/projects/project-1',
      '/agents/all',
      '/agents/agent-1',
      '/approvals/pending',
      '/approvals/approval-1'
    ]) {
      assert.equal(allowsEmbeddedRoute(CORE_EMBEDDED_CAPABILITY_PROFILE, route), true, route)
    }

    for (const route of [
      '/',
      '/dashboard',
      '/goals',
      '/costs',
      '/activity',
      '/routines',
      '/artifacts',
      '/decisions',
      '/inbox',
      '/skills',
      '/org',
      '/apps',
      '/company/settings',
      '/company/settings/secrets',
      '/company/settings/instance/plugins',
      '/company/settings/instance/experimental',
      '/cloud',
      '/plugins/plugin-1',
      '/unknown'
    ]) {
      assert.equal(allowsEmbeddedRoute(CORE_EMBEDDED_CAPABILITY_PROFILE, route), false, route)
    }

    for (const action of ['issue.create', 'issue.update', 'issue.comment']) {
      assert.equal(allowsEmbeddedAction(CORE_EMBEDDED_CAPABILITY_PROFILE, action), true, action)
    }
    for (const action of [
      'admin.manage',
      'cloud.connect',
      'company.create',
      'plugin.invoke',
      'secret.read',
      'terminal.open',
      'unknown'
    ]) {
      assert.equal(allowsEmbeddedAction(CORE_EMBEDDED_CAPABILITY_PROFILE, action), false, action)
    }

    assert.match(contextSource, /EmbeddedCapabilityProvider/)
    assert.match(contextSource, /allowsEmbeddedRoute/)
    assert.match(contextSource, /allowsEmbeddedAction/)
    assert.match(contextSource, /return false/)
    assert.match(appSource, /embeddedBoardRoutes/)
    assert.match(appSource, /EmbeddedUnsupportedRoute/)
    assert.match(entrySource, /<EmbeddedCapabilityProvider profile=\{CORE_EMBEDDED_CAPABILITY_PROFILE\}>/)
    assert.match(layoutSource, /SidebarNavItem/)
    assert.match(layoutSource, /NewIssueDialog/)
    assert.doesNotMatch(layoutSource, /SidebarCompanyMenu|PluginSlot|StandaloneBrowserControls/)
  } finally {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
