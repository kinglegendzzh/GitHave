import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { syncBuiltinESMExports } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const runtimeNodePath = path.join(runtimeRoot, 'bin/node')
const runtimeManifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
const servicePath = path.join(runtimeRoot, 'server/dist/services/company-skills.js')
const runtimeDbPath = path.join(
  runtimeRoot,
  'server/node_modules/@paperclipai/db/dist/index.js'
)
const cacheRoot = path.join(repositoryRoot, '.cache')
const WORKER_ENV = 'GITHAVE_P6_SKILL_WORKFLOW_WORKER'
const TASK_ROOT_ENV = 'GITHAVE_P6_SKILL_WORKFLOW_ROOT'
const RECEIPT_PREFIX = 'GITHAVE_P6_SKILL_WORKFLOW:'
const pinnedCommit = '4'.repeat(40)

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function createTaskRoot() {
  try {
    return fs.mkdtempSync(path.join(cacheRoot, 'p6-15-skill-workflow-'))
  } catch (error) {
    if (error?.code !== 'EPERM') throw error
    return fs.mkdtempSync(path.join(os.tmpdir(), 'p6-15-skill-workflow-'))
  }
}

function parseWorkerReceipt(stdout) {
  const line = stdout
    .split('\n')
    .find((candidate) => candidate.startsWith(RECEIPT_PREFIX))
  assert.ok(line, `missing worker receipt\n${stdout}`)
  return JSON.parse(line.slice(RECEIPT_PREFIX.length))
}

function installNoChildProcessCanary() {
  const methods = ['exec', 'execFile', 'execFileSync', 'execSync', 'spawn', 'spawnSync']
  const originals = new Map()
  const calls = []
  for (const method of methods) {
    originals.set(method, childProcess[method])
    childProcess[method] = (...args) => {
      calls.push({ method, firstArgument: typeof args[0] === 'string' ? args[0] : null })
      throw new Error(`unexpected child process call: ${method}`)
    }
  }
  syncBuiltinESMExports()
  return Object.freeze({
    calls,
    restore() {
      for (const [method, implementation] of originals) childProcess[method] = implementation
      syncBuiltinESMExports()
    }
  })
}

function assertRuntimeModuleIdentity() {
  const manifestBytes = fs.readFileSync(runtimeManifestPath)
  const manifest = JSON.parse(manifestBytes)
  const relativePath = 'server/dist/services/company-skills.js'
  const entry = manifest.files.find((candidate) => candidate.path === relativePath)
  assert.ok(entry)
  const bytes = fs.readFileSync(servicePath)
  assert.equal(entry.sha256, sha256(bytes))
  assert.equal(entry.size, bytes.length)
  assert.equal(manifest.sourceLockDigest, 'aeec5b085744a14dae477a4cd48ced4f06ff24c3992c742b917a12a67a6288eb')
  return Object.freeze({
    arch: manifest.arch,
    manifestDigest: sha256(manifestBytes),
    moduleDigest: entry.sha256,
    platform: manifest.platform,
    sourceLockDigest: manifest.sourceLockDigest
  })
}

async function runWorker() {
  const taskRoot = process.env[TASK_ROOT_ENV]
  assert.equal(typeof taskRoot, 'string')
  fs.mkdirSync(taskRoot, { recursive: true })
  const homeRoot = path.join(taskRoot, 'paperclip-home')
  const localSkillRoot = path.join(taskRoot, 'local-skill')
  const shellSentinel = path.join(taskRoot, 'shell-must-not-run')
  fs.mkdirSync(homeRoot, { recursive: true })
  fs.mkdirSync(localSkillRoot, { recursive: true })
  fs.writeFileSync(
    path.join(localSkillRoot, 'SKILL.md'),
    '---\nname: Local Proof\nslug: local-proof\n---\n\n# Local Proof\n'
  )
  process.env.PAPERCLIP_HOME = homeRoot
  process.env.PAPERCLIP_INSTANCE_ID = 'p6-skill-workflow'

  const runtimeIdentity = assertRuntimeModuleIdentity()
  const serviceSource = fs.readFileSync(servicePath, 'utf8')
  assert.doesNotMatch(serviceSource, /node:child_process|shell\s*:\s*true/)
  const skills = await import(pathToFileURL(servicePath).href)
  const parseCanary = installNoChildProcessCanary()
  let parsed
  try {
    parsed = {
      github: skills.parseSkillImportSourceInput(
        'https://www.github.com/Acme/Skills/tree/main/skills/Remote-Review'
      ),
      local: skills.parseSkillImportSourceInput(localSkillRoot),
      npx: skills.parseSkillImportSourceInput(
        `npx skills add https://github.com/acme/skills --skill remote-review ; /usr/bin/touch ${shellSentinel}`
      ),
      skillsSh: skills.parseSkillImportSourceInput(
        'https://skills.sh/acme/skills/remote-review'
      ),
      url: skills.parseSkillImportSourceInput('https://skills.example.test/url-review.md')
    }
  } finally {
    parseCanary.restore()
  }
  assert.deepEqual(parsed.npx, {
    originalSkillsShUrl: null,
    requestedSkillSlug: 'remote-review',
    resolvedSource: 'https://github.com/acme/skills',
    warnings: []
  })
  assert.deepEqual(parsed.skillsSh, {
    originalSkillsShUrl: 'https://skills.sh/acme/skills/remote-review',
    requestedSkillSlug: 'remote-review',
    resolvedSource: 'https://github.com/acme/skills',
    warnings: []
  })
  assert.equal(parsed.github.resolvedSource, 'https://github.com/acme/skills/tree/main/skills/Remote-Review')
  assert.equal(parsed.url.resolvedSource, 'https://skills.example.test/url-review.md')
  assert.equal(parsed.local.resolvedSource, localSkillRoot)
  assert.deepEqual(parseCanary.calls, [])
  assert.equal(fs.existsSync(shellSentinel), false)

  const dbModule = await import(pathToFileURL(runtimeDbPath).href)
  let database = null
  let temporaryDatabase = null
  const originalFetch = globalThis.fetch
  const requestedUrls = []
  try {
    temporaryDatabase = await dbModule.startEmbeddedPostgresTestDatabase(
      'githave-p6-skill-workflow-'
    )
    database = dbModule.createDb(temporaryDatabase.connectionString)
    const service = skills.companySkillService(database)
    const companyId = crypto.randomUUID()
    const agentId = crypto.randomUUID()
    await database.insert(dbModule.companies).values({
      id: companyId,
      issuePrefix: `P${companyId.replaceAll('-', '').slice(0, 6).toUpperCase()}`,
      name: 'P6 Skill Workflow',
      requireBoardApprovalForNewAgents: false
    })

    const localImport = await skills.readLocalSkillImportFromDirectory(
      companyId,
      localSkillRoot
    )
    assert.equal(localImport.sourceType, 'local_path')
    assert.equal(localImport.slug, 'local-proof')
    assert.deepEqual(localImport.fileInventory, [{ kind: 'skill', path: 'SKILL.md' }])

    const created = await service.createLocalSkill(
      companyId,
      {
        description: 'Created by the actual epoch-8 service',
        markdown: '---\nname: Managed Review\n---\n\n# Managed Review\n',
        name: 'Managed Review',
        slug: 'managed-review'
      },
      { type: 'user', userId: 'board-user' }
    )
    assert.equal(created.sourceType, 'local_path')
    assert.equal(created.currentVersionId !== null, true)

    const editedMarkdown = [
      '---',
      'name: Managed Review',
      '---',
      '',
      '# Managed Review',
      '',
      'Edited through the actual service.',
      ''
    ].join('\n')
    await service.updateFile(
      companyId,
      created.id,
      'SKILL.md',
      editedMarkdown,
      { type: 'user', userId: 'board-user' }
    )
    const versions = await service.listVersions(companyId, created.id)
    assert.equal(versions.length, 2)
    assert.equal(versions[0].revisionNumber, 2)
    assert.equal(versions[0].authorUserId, 'board-user')
    assert.equal(
      versions[0].fileInventory.find((entry) => entry.path === 'SKILL.md')?.content,
      editedMarkdown
    )

    await database.insert(dbModule.agents).values({
      adapterConfig: {
        paperclipSkillSync: { desiredSkills: [created.key] }
      },
      adapterType: 'codex_local',
      companyId,
      id: agentId,
      name: 'Bound Codex Agent',
      role: 'engineer'
    })
    const precheck = await service.forkPrecheck(
      companyId,
      created.id,
      { type: 'user', userId: 'board-user' }
    )
    assert.equal(precheck.agentUsageCount, 1)
    const forked = await service.forkSkill(
      companyId,
      created.id,
      { reassignAgentIds: [agentId], slug: 'managed-review-fork' },
      { type: 'user', userId: 'board-user' }
    )
    assert.deepEqual(forked.reassignments, [{
      agentId,
      nextSkillKey: forked.skill.key,
      previousSkillKey: created.key
    }])
    const agent = (await database.select().from(dbModule.agents))
      .find((candidate) => candidate.id === agentId)
    assert.deepEqual(agent.adapterConfig.paperclipSkillSync.desiredSkills, [forked.skill.key])
    const forkVersions = await service.listVersions(companyId, forked.skill.id)
    assert.equal(forkVersions.length, 1)
    assert.equal(forkVersions[0].authorUserId, 'board-user')

    globalThis.fetch = async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      if (url === 'https://api.github.com/repos/acme/skills/commits/main') {
        return new Response(JSON.stringify({ sha: pinnedCommit }), {
          headers: { 'content-type': 'application/json' },
          status: 200
        })
      }
      if (url === `https://api.github.com/repos/acme/skills/git/trees/${pinnedCommit}?recursive=1`) {
        return new Response(JSON.stringify({
          tree: [
            { path: 'skills/Remote-Review/SKILL.md', type: 'blob' },
            { path: 'skills/Remote-Review/references/checklist.md', type: 'blob' }
          ]
        }), {
          headers: { 'content-type': 'application/json' },
          status: 200
        })
      }
      if (url === `https://raw.githubusercontent.com/acme/skills/${pinnedCommit}/skills/Remote-Review/SKILL.md`) {
        return new Response(
          '---\nname: Remote Review\nslug: remote-review\n---\n\n# Remote Review\n',
          { status: 200 }
        )
      }
      if (url === 'https://skills.example.test/url-review.md') {
        return new Response(
          '---\nname: URL Review\nslug: url-review\n---\n\n# URL Review\n',
          { status: 200 }
        )
      }
      throw new Error(`unexpected network request: ${url}`)
    }

    const githubImport = await service.importFromSource(
      companyId,
      'https://github.com/acme/skills/tree/main/skills/Remote-Review'
    )
    assert.equal(githubImport.imported.length, 1)
    assert.equal(githubImport.imported[0].sourceType, 'github')
    assert.equal(githubImport.imported[0].sourceRef, pinnedCommit)
    assert.deepEqual(
      {
        owner: githubImport.imported[0].metadata.owner,
        ref: githubImport.imported[0].metadata.ref,
        repo: githubImport.imported[0].metadata.repo,
        repoSkillDir: githubImport.imported[0].metadata.repoSkillDir,
        trackingRef: githubImport.imported[0].metadata.trackingRef
      },
      {
        owner: 'acme',
        ref: pinnedCommit,
        repo: 'skills',
        repoSkillDir: 'skills/Remote-Review',
        trackingRef: 'main'
      }
    )

    const urlImport = await service.importFromSource(
      companyId,
      'https://skills.example.test/url-review.md'
    )
    assert.equal(urlImport.imported.length, 1)
    assert.equal(urlImport.imported[0].sourceType, 'url')
    assert.equal(urlImport.imported[0].sourceRef, null)

    return Object.freeze({
      agentBinding: Object.freeze({
        agentId,
        skillKey: forked.skill.key
      }),
      commitProvenance: pinnedCommit,
      createdSkillId: created.id,
      editedRevisionCount: versions.length,
      forkedSkillId: forked.skill.id,
      noShellSpawn: parseCanary.calls.length === 0 && !fs.existsSync(shellSentinel),
      parsedSourceKinds: Object.freeze(['github', 'local', 'npx', 'skills.sh', 'url']),
      requestedUrls: Object.freeze([...requestedUrls]),
      runtimeIdentity
    })
  } finally {
    globalThis.fetch = originalFetch
    if (typeof database?.$client?.end === 'function') await database.$client.end()
    await temporaryDatabase?.cleanup()
  }
}

if (process.env[WORKER_ENV] === '1') {
  try {
    const receipt = await runWorker()
    process.stdout.write(`${RECEIPT_PREFIX}${JSON.stringify(receipt)}\n`)
  } catch (error) {
    process.stderr.write(`${error?.stack ?? String(error)}\n`)
    process.exitCode = 1
  }
} else {
  test(
    'runs actual create, edit, fork, import, provenance, and Agent binding without shell execution',
    { timeout: 90_000 },
    () => {
      assert.equal(fs.existsSync(runtimeNodePath), true)
      assert.equal(fs.existsSync(runtimeManifestPath), true)
      assert.equal(fs.existsSync(servicePath), true)
      const taskRoot = createTaskRoot()
      fs.mkdirSync(path.join(taskRoot, 'home'), { recursive: true })
      fs.mkdirSync(path.join(taskRoot, 'tmp'), { recursive: true })
      try {
        const child = childProcess.spawnSync(runtimeNodePath, [import.meta.filename], {
          cwd: repositoryRoot,
          encoding: 'utf8',
          env: {
            GITHAVE_P6_SKILL_WORKFLOW_ROOT: taskRoot,
            GITHAVE_P6_SKILL_WORKFLOW_WORKER: '1',
            HOME: path.join(taskRoot, 'home'),
            LANG: 'C',
            LC_ALL: 'C',
            PATH: '/usr/bin:/bin',
            TMPDIR: path.join(taskRoot, 'tmp')
          },
          maxBuffer: 16 * 1024 * 1024,
          shell: false,
          timeout: 85_000
        })
        assert.equal(child.error, undefined)
        assert.equal(child.signal, null, child.stderr)
        assert.equal(child.status, 0, child.stderr)
        const receipt = parseWorkerReceipt(child.stdout)
        assert.equal(receipt.noShellSpawn, true)
        assert.equal(receipt.commitProvenance, pinnedCommit)
        assert.equal(receipt.editedRevisionCount, 2)
        assert.deepEqual(receipt.parsedSourceKinds, [
          'github',
          'local',
          'npx',
          'skills.sh',
          'url'
        ])
        assert.equal(receipt.runtimeIdentity.arch, process.arch)
        assert.equal(receipt.runtimeIdentity.platform, 'darwin')
        assert.equal(receipt.requestedUrls.length, 4)
      } finally {
        fs.rmSync(taskRoot, { force: true, recursive: true })
      }
    }
  )
}
