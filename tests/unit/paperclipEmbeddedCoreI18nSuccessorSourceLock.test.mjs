import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'), 'utf8')
)
const i18nPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1019-embedded-core-i18n.patch'
)
const cacheRoot = os.tmpdir()

const REACT_KEYS = Object.freeze([
  'embedded.coreDetails.agent',
  'embedded.coreDetails.approval',
  'embedded.coreDetails.approve',
  'embedded.coreDetails.project',
  'embedded.coreDetails.reject',
  'embedded.coreDetails.unavailable',
  'embedded.firstUse.cta',
  'embedded.firstUse.description',
  'embedded.firstUse.eyebrow',
  'embedded.firstUse.hint',
  'embedded.firstUse.step1Description',
  'embedded.firstUse.step1Title',
  'embedded.firstUse.step2Description',
  'embedded.firstUse.step2Title',
  'embedded.firstUse.step3Description',
  'embedded.firstUse.step3Title',
  'embedded.firstUse.title',
  'embedded.nav.agents',
  'embedded.nav.approvals',
  'embedded.nav.label',
  'embedded.nav.newTask',
  'embedded.nav.projects',
  'embedded.nav.tasks',
  'embedded.unsupported.description',
  'embedded.unsupported.title',
  'embedded.unsupportedCapability.description',
  'embedded.unsupportedCapability.title',
  'embedded.workspace.eyebrow',
  'embedded.workspace.title'
])
const SHELL_KEYS = Object.freeze(
  REACT_KEYS.filter((key) => !key.startsWith('embedded.coreDetails.'))
)

const HOST_KEYS = Object.freeze([
  'errorDescription',
  'errorTitle',
  'modeCanvas',
  'modeLabel',
  'modeProfessional',
  'modeSimple',
  'progressEyebrow',
  'progressTitle',
  'retry',
  'stageBoard',
  'stageRuntime',
  'stageWorkspace'
])
// The native professional view replaced the frame, but both dictionaries retain its title.
const HOST_LOCALE_KEYS = Object.freeze([...HOST_KEYS, 'professionalFrameTitle'].sort())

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

function flattenKeys(value, prefix = '') {
  const keys = []
  for (const [key, child] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key
    if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
      keys.push(...flattenKeys(child, next))
    } else {
      assert.equal(typeof child, 'string', `${next} must be a string`)
      assert.notEqual(child.trim(), '', `${next} must not be empty`)
      keys.push(next)
    }
  }
  return keys.sort()
}

function usedTranslationKeys(source) {
  return [...source.matchAll(/\bt\(\s*["']([^"']+)["']/g)].map((match) => match[1]).sort()
}

test('keeps the visible embedded Core shell exact, bilingual, and hot-switchable', () => {
  assert.equal(
    fs.existsSync(i18nPatch),
    true,
    'T025 RED: pinned zh-CN Core coverage and lifecycle locale are not implemented'
  )
  const patchStats = fs.lstatSync(i18nPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-core-i18n-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }

    const en = JSON.parse(read(scratchRoot, 'ui/src/i18n/locales/en.json'))
    const zh = JSON.parse(read(scratchRoot, 'ui/src/i18n/locales/zh-CN.json'))
    const enKeys = flattenKeys({ embedded: en.embedded })
    const zhKeys = flattenKeys({ embedded: zh.embedded })
    assert.deepEqual(enKeys, [...REACT_KEYS])
    assert.deepEqual(zhKeys, [...REACT_KEYS])

    const layoutSource = read(scratchRoot, 'ui/src/components/EmbeddedLayout.tsx')
    const guideSource = read(scratchRoot, 'ui/src/components/EmbeddedFirstUseGuide.tsx')
    const capabilitySource = read(scratchRoot, 'ui/src/context/EmbeddedCapabilityContext.tsx')
    const visibleSources = [layoutSource, guideSource, capabilitySource].join('\n')
    assert.deepEqual(usedTranslationKeys(visibleSources), [...SHELL_KEYS])
    for (const literal of [
      'Agent Workspace',
      'GitHave Core',
      'New Task',
      'Create your first task',
      'Workspace view unavailable',
      'This view is outside the GitHave Agent Workspace capability profile.'
    ]) {
      assert.equal(visibleSources.includes(`>${literal}<`), false, literal)
    }

    const i18nSource = read(scratchRoot, 'ui/src/i18n/index.ts')
    const embedSource = read(scratchRoot, 'ui/src/embed.tsx')
    assert.match(i18nSource, /EMBEDDED_SUPPORTED_LOCALES\s*=\s*\["en",\s*"zh-CN"\]/)
    assert.match(i18nSource, /normalizeEmbeddedLocale/)
    assert.match(i18nSource, /en-US[\s\S]*?return "en"/)
    assert.match(i18nSource, /setEmbeddedLocale[\s\S]*?i18n\.changeLanguage/)
    assert.match(embedSource, /"locale"/)
    assert.match(embedSource, /mounted\.handle\.setLocale/)

    const hostEn = JSON.parse(
      read(repositoryRoot, 'src/renderer/src/i18n/locales/en-US/agent.json')
    ).paperclipHost
    const hostZh = JSON.parse(
      read(repositoryRoot, 'src/renderer/src/i18n/locales/zh-CN/agent.json')
    ).paperclipHost
    assert.deepEqual(flattenKeys(hostEn), HOST_LOCALE_KEYS)
    assert.deepEqual(flattenKeys(hostZh), HOST_LOCALE_KEYS)
    assert.deepEqual(Object.keys(hostEn).sort(), Object.keys(hostZh).sort())

    const hostSource = read(repositoryRoot, 'src/renderer/src/views3/PaperclipWorkspaceHost.vue')
    assert.match(hostSource, /useI18n\(\)/)
    assert.match(hostSource, /closedPaperclipLocale/)
    assert.match(hostSource, /githavePaperclipShell\.setLocale/)
    assert.match(hostSource, /watch\([\s\S]*?locale/)
    assert.match(hostSource, /window\.electron\.setPaperclipProfessionalView\(/)
    assert.deepEqual(
      usedTranslationKeys(hostSource).filter((key) => key.startsWith('agent.paperclipHost.')),
      HOST_KEYS.map((key) => `agent.paperclipHost.${key}`)
    )
    assert.doesNotMatch(hostSource, /Agent 工作台暂时不可用|正在打开任务看板|直接从任务看板开始/)

    const hostTerms = new Set(Object.values(hostEn).concat(Object.values(hostZh)))
    const reactTerms = new Set(
      Object.values(en.embedded).flatMap((value) =>
        typeof value === 'object' && value !== null ? Object.values(value) : [value]
      ).concat(
        Object.values(zh.embedded).flatMap((value) =>
          typeof value === 'object' && value !== null ? Object.values(value) : [value]
        )
      )
    )
    assert.deepEqual([...hostTerms].filter((value) => reactTerms.has(value)), [])

    const worldConfig = JSON.parse(read(repositoryRoot, 'config/paperclip-world-capabilities.json'))
    const surfaceConfig = JSON.parse(read(repositoryRoot, 'config/paperclip-surface-capabilities.json'))
    assert.equal(
      worldConfig.packetContracts.eventTypes.some(
        (entry) => entry.eventType === 'lifecycle.locale.command.v1' && entry.direction === 'main-to-world'
      ),
      true
    )
    const shellSurface = surfaceConfig.globals.find(
      (entry) => entry.globalName === 'githavePaperclipShell'
    )
    assert.equal(
      shellSurface.methods.some(
        (entry) => entry.key === 'setLocale' && entry.channel === 'githave-paperclip-shell:set-locale'
      ),
      true
    )
  } finally {
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
