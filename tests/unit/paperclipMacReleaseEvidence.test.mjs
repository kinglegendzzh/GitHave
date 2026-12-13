import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import AdmZip from 'adm-zip'
import { compareMacAppAndZip } from '../../scripts/paperclip/mac-archive-pair.mjs'
import { inspectMacPackageInputs } from '../../scripts/paperclip/package-artifact.mjs'
import { createProductionReleasePlatformDependencies } from '../../scripts/paperclip/release-platform-production.mjs'
import {
  createReleasePlatformPlan,
  runReleasePlatform
} from '../../scripts/paperclip/release-platform.mjs'
import { inspectMacRelease } from '../../scripts/paperclip/verify-mac-release.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const cli = path.join(root, 'scripts/paperclip/verify-mac-release.mjs')

function temporaryDirectory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-mac-evidence-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function repository(t) {
  const dir = temporaryDirectory(t)
  fs.mkdirSync(path.join(dir, 'config'))
  for (const name of [
    'paperclip-installer-targets.v1.json',
    'paperclip-upgrade-runtimes.lock.json'
  ]) {
    fs.copyFileSync(path.join(root, 'config', name), path.join(dir, 'config', name))
  }
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ version: '1.2.3' }))
  return dir
}

for (const arch of ['arm64', 'x64']) {
  test(`macOS ${arch} preflight separates file presence from evidence and discloses no paths`, (t) => {
    const repositoryRoot = repository(t)
    const target = 'darwin-' + arch
    const layout = inspectMacPackageInputs({ repositoryRoot, arch })
    assert.equal(layout.target, target)
    assert.deepEqual(layout.names, {
      dmg: `GitHave-Paperclip-1.2.3-${target}.dmg`,
      zip: `GitHave-Paperclip-1.2.3-${target}.zip`
    })
    const output = path.join(repositoryRoot, '.paperclip-dist', target, 'package')
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, layout.names.dmg), 'opaque placeholder')
    const report = inspectMacRelease({ repositoryRoot, arch })
    assert.equal(report.status, 'Blocked')
    assert.equal(report.releaseEligible, false)
    assert.equal(report.inputs.outputPathUnused, false)
    assert.deepEqual(report.artifacts, { dmg: true, zip: false })
    assert.deepEqual(report.missingArtifacts, ['zip'])
    assert.ok(report.missing.includes('toolchainVerified'))
    assert.ok(report.missing.includes('offlineCacheManifestPresent'))
    assert.ok(report.prerequisites.includes('publisher_policy_unbound'))
    assert.ok(report.prerequisites.includes('first_paperclip_release_no_prior_artifact'))
    assert.ok(report.evidence.includes('signed_notarized_pair_unverified'))
    assert.equal(JSON.stringify(report).includes(repositoryRoot), false)
    assert.deepEqual(fs.readdirSync(output), [layout.names.dmg])
  })
}

test('macOS package roles cannot point at another target or relax the shared app identity', (t) => {
  const repositoryRoot = repository(t)
  const file = path.join(repositoryRoot, 'config/paperclip-installer-targets.v1.json')
  const matrix = JSON.parse(fs.readFileSync(file, 'utf8'))
  const target = matrix.targets.find(
    (entry) => entry.platform === 'darwin' && entry.arch === 'arm64'
  )
  const zip = target.artifacts.find((item) => item.artifactType === 'zip')
  for (const patch of [
    { nameTemplate: zip.nameTemplate.replace('arm64', 'x64') },
    { appManifestIdentity: 'runtime_manifest_digest' }
  ]) {
    const prior = { ...zip }
    Object.assign(zip, patch)
    fs.writeFileSync(file, JSON.stringify(matrix))
    assert.throws(() => inspectMacPackageInputs({ repositoryRoot, arch: 'arm64' }), {
      code: 'PACKAGE_ARTIFACT_INPUT_INVALID'
    })
    Object.assign(zip, prior)
  }
  target.publisherPolicy.requirements = target.publisherPolicy.requirements.filter(
    (item) => item !== 'notarized'
  )
  fs.writeFileSync(file, JSON.stringify(matrix))
  assert.throws(() => inspectMacPackageInputs({ repositoryRoot, arch: 'arm64' }), {
    code: 'PACKAGE_ARTIFACT_INPUT_INVALID'
  })
})

test('blocked production release leaves previous staging untouched and executes no build command', async (t) => {
  const repositoryRoot = repository(t)
  const options = {
    arch: 'arm64',
    descriptorOut: 'artifact.json',
    mode: 'release',
    offline: true,
    platform: 'darwin'
  }
  const plan = createReleasePlatformPlan(options, { repositoryRoot })
  const staging = path.join(plan.outputDirectory, '.upgrade-staging')
  const sentinel = path.join(staging, 'prior-run')
  fs.mkdirSync(staging, { recursive: true })
  fs.writeFileSync(sentinel, 'keep')
  let calls = 0
  const dependencies = createProductionReleasePlatformDependencies(
    { options, plan },
    {
      commandRunner() {
        calls++
        throw new Error('unexpected command')
      }
    }
  )
  await assert.rejects(runReleasePlatform(options, dependencies), {
    code: 'DARWIN_RELEASE_PREFLIGHT_BLOCKED',
    message: /publisher_policy_unbound/
  })
  assert.equal(calls, 0)
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'keep')
  assert.equal(fs.existsSync(plan.descriptorPath), false)
  assert.equal(fs.existsSync(plan.runtimeRoot), false)
})

test('CLI rejects ambiguous, relative and caller-asserted evidence arguments before tool invocation', (t) => {
  for (const args of [
    ['--mode=preflight', '--arch=arm64', '--arch=x64'],
    ['--mode=verify', '--arch=arm64', '--artifact-directory=.'],
    ['--mode=preflight', '--arch=x64', '--notarized=true'],
    ['--mode=preflight', '--arch=x64', '--artifact-directory=' + temporaryDirectory(t)]
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.deepEqual(JSON.parse(result.stderr), {
      code: 'MAC_RELEASE_ARGUMENT_INVALID',
      status: 'Fail',
      releaseEligible: false
    })
  }
})

const appEntries = [
  ['GitHave.app/Contents/MacOS/GitHave', 'fixture only', 0o100755],
  ['GitHave.app/Contents/Info.plist', 'sample', 0o100644],
  ['GitHave.app/Contents/Resources/paperclip-runtime/runtime-manifest.json', '{}', 0o100644],
  ['GitHave.app/Contents/Resources/link', '../Info.plist', 0o120777]
]

function pair(t) {
  const dir = temporaryDirectory(t)
  const app = path.join(dir, 'GitHave.app')
  for (const [name, data, mode] of appEntries) {
    const file = path.join(dir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (mode === 0o120777) fs.symlinkSync(data, file)
    else fs.writeFileSync(file, data, { mode: mode & 0o777 })
  }
  return {
    app,
    compare(mutate = () => {}) {
      const zip = new AdmZip()
      const entries = structuredClone(appEntries)
      mutate(entries)
      for (const [i, [name, data, mode]] of entries.entries()) {
        // Set raw ZIP metadata explicitly so malformed and duplicate names are preserved.
        const entry = zip.addFile('item-' + i, Buffer.from(data))
        entry.entryName = name
        entry.attr = (mode << 16) >>> 0
      }
      const file = path.join(dir, 'app.zip')
      fs.writeFileSync(file, zip.toBuffer())
      return compareMacAppAndZip(app, file)
    }
  }
}

test('matching app and ZIP bind identical bytes, executable bit, symlink and runtime digest', async (t) => {
  const { compare } = pair(t)
  const report = await compare()
  assert.equal(report.fileCount, 4)
  assert.equal(report.runtimeManifestDigest, createHash('sha256').update('{}').digest('hex'))
  assert.match(report.appManifestDigest, /^[0-9a-f]{64}$/u)
  assert.deepEqual(await compare((entries) => entries.reverse()), report)
  assert.equal(Object.hasOwn(report, 'releaseEligible'), false)
})

test('pair verification rejects byte, mode, link, path and inventory differences', async (t) => {
  const { compare } = pair(t)
  for (const [mutate, code] of [
    [
      (entries) => {
        entries[1][1] = 'change'
      },
      'MAC_PAIR_CONTENT_MISMATCH'
    ],
    [
      (entries) => {
        entries[0][2] = 0o100644
      },
      'MAC_PAIR_ENTRY_MISMATCH'
    ],
    [
      (entries) => {
        entries[0][2] = 0o100744
      },
      'MAC_PAIR_ENTRY_MISMATCH'
    ],
    [
      (entries) => {
        entries[0][2] = 0o104755
      },
      'MAC_PAIR_ENTRY_MISMATCH'
    ],
    [
      (entries) => {
        entries[3][1] = '../Info.other'
      },
      'MAC_PAIR_CONTENT_MISMATCH'
    ],
    [
      (entries) => {
        entries[2][1] = '[] '
      },
      'MAC_PAIR_SIZE_MISMATCH'
    ],
    [(entries) => entries.pop(), 'MAC_PAIR_MISSING_ENTRY'],
    [(entries) => entries.push(['other.app/extra', 'x', 0o100644]), 'MAC_PAIR_ENTRY_MISMATCH'],
    [(entries) => entries.push(entries[1]), 'MAC_PAIR_INVALID_ENTRY']
  ]) {
    await assert.rejects(compare(mutate), { code })
  }
  await assert.rejects(
    compare((entries) => entries.push(['../relative', 'x', 0o100644])),
    /invalid relative path/
  )
})

test('an escaping app symlink is rejected before reading the ZIP', async (t) => {
  const { app, compare } = pair(t)
  fs.symlinkSync('../../../outside', path.join(app, 'Contents', 'escape'))
  await assert.rejects(compare(), { code: 'MAC_PAIR_LINK_ESCAPE' })
})
