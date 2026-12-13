import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'),
    'utf8'
  )
)
const trustedContextPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1014-trusted-bootstrap-context.patch'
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

test('resolves trusted bootstrap IDs through the official unprefixed Core route', () => {
  assert.equal(
    fs.existsSync(trustedContextPatch),
    true,
    'T010 RED: 1014-trusted-bootstrap-context.patch is not implemented'
  )
  const patchStats = fs.lstatSync(trustedContextPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-trusted-bootstrap-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }

    const entrySource = read(scratchRoot, 'ui/src/embed.tsx')
    const companyContextSource = read(scratchRoot, 'ui/src/context/CompanyContext.tsx')
    const appSource = read(scratchRoot, 'ui/src/App.tsx')

    assert.match(entrySource, /if \(location\.view === "tasks"\)[\s\S]*?"\/issues"/)
    assert.match(entrySource, /bootstrapCompanyId:\s*initialLocation\.entityIds\.companyId/)
    assert.match(entrySource, /bootstrapProjectId:\s*initialLocation\.entityIds\.projectId/)
    assert.match(entrySource, /<CompanyProvider\s+bootstrapCompanyId=\{input\.bootstrapCompanyId\}>/)
    assert.doesNotMatch(entrySource, /bootstrap(?:Company)?Prefix|initialPath|routeId/)
    assert.doesNotMatch(entrySource, /<EmbeddedWorkspaceApp\b/)

    assert.match(companyContextSource, /bootstrapCompanyId:\s*string\s*\|\s*null/)
    assert.match(
      companyContextSource,
      /if \(input\.bootstrapCompanyId && selectableCompanies\.some\([\s\S]*?return input\.bootstrapCompanyId;/
    )
    assert.match(appSource, /<Route path="issues" element=\{<UnprefixedBoardRedirect \/>\}/)
    assert.match(
      appSource,
      /`\/\$\{targetCompany\.issuePrefix\}\$\{location\.pathname\}\$\{location\.search\}\$\{location\.hash\}`/
    )
  } finally {
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
