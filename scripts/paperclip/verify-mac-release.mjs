import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { inspectMacPackageInputs } from './package-artifact.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')
const SYSTEM_TOOLS = {
  codesign: '/usr/bin/codesign',
  hdiutil: '/usr/bin/hdiutil',
  spctl: '/usr/sbin/spctl',
  plutil: '/usr/bin/plutil',
  xcrun: '/usr/bin/xcrun'
}
const MAC_TOOLS = ['stapler', 'notarytool', 'lipo']

// The installer and its preflight must see the same unbound publisher policy.
export const MAC_PUBLISHER_POLICY = Object.freeze({
  applicationIdentity: '',
  installerIdentity: '',
  notarized: false,
  signatureKind: 'developer_id',
  stapled: false,
  teamId: ''
})

function fail(code) {
  throw Object.assign(new Error(code), { code })
}

function regular(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  return stat?.isFile() === true && stat.nlink === 1 && stat.size > 0
}

function run(tool, args) {
  return spawnSync(SYSTEM_TOOLS[tool], args, {
    encoding: 'utf8',
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    maxBuffer: 1024 * 1024,
    shell: false,
    timeout: 120_000
  })
}

function toolsAvailable() {
  const tools = {}
  for (const [tool, file] of Object.entries(SYSTEM_TOOLS)) {
    try {
      fs.accessSync(file, fs.constants.X_OK)
      tools[tool] = process.platform === 'darwin'
    } catch {
      tools[tool] = false
    }
  }
  for (const name of MAC_TOOLS) {
    tools[name] = tools.xcrun && run('xcrun', ['--no-cache', '--find', name]).status === 0
  }
  return tools
}

function macLayout(repositoryRoot, arch, artifactDirectory) {
  const inputs = inspectMacPackageInputs({ repositoryRoot, arch })
  const root = path.join(repositoryRoot, '.paperclip-dist', inputs.target)
  const output = artifactDirectory ?? path.join(root, 'package')
  return {
    ...inputs,
    output,
    dmg: path.join(output, inputs.names.dmg),
    zip: path.join(output, inputs.names.zip),
    runtime: path.join(root, 'runtime/runtime-manifest.json'),
    cacheManifest: path.join(
      repositoryRoot,
      '.cache/electron-builder',
      inputs.target,
      '.githave-paperclip-cache-manifest.json'
    )
  }
}

export function inspectMacRelease({ repositoryRoot = ROOT, arch }) {
  const layout = macLayout(repositoryRoot, arch)
  const tools = toolsAvailable()
  const upgrades = JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, 'config/paperclip-upgrade-runtimes.lock.json'),
      'utf8'
    )
  )
  const upgrade = upgrades.entries.find(
    (entry) => entry.target.platform === 'darwin' && entry.target.arch === arch
  )
  const ccRoot = process.env.GITHAVE_CC_SWITCH_CORE_ROOT
  const inputs = {
    macHost: process.platform === 'darwin',
    toolchainVerified: layout.toolchainVerified,
    offlineCacheManifestPresent: regular(layout.cacheManifest),
    runtimeManifestPresent: regular(layout.runtime),
    ccSwitchRootPresent: Boolean(
      ccRoot &&
        path.isAbsolute(ccRoot) &&
        fs.lstatSync(ccRoot, { throwIfNoEntry: false })?.isDirectory()
    ),
    outputPathUnused: !fs.lstatSync(layout.output, { throwIfNoEntry: false })
  }
  const missing = []
  for (const [name, present] of Object.entries({ ...tools, ...inputs })) {
    if (!present) missing.push(name)
  }
  const artifacts = { dmg: regular(layout.dmg), zip: regular(layout.zip) }
  const policy = MAC_PUBLISHER_POLICY
  const prerequisites = []
  if (!policy.applicationIdentity || !policy.installerIdentity || !policy.teamId) {
    prerequisites.push('publisher_policy_unbound')
  }
  if (
    upgrade?.status === 'unsupported' &&
    upgrade.reason === 'first_paperclip_release_no_prior_artifact'
  ) {
    prerequisites.push('first_paperclip_release_no_prior_artifact')
  } else if (!upgrade || upgrade.status === 'unsupported') {
    prerequisites.push('upgrade_pair_unavailable')
  }
  const evidence = [
    'signed_notarized_pair_unverified',
    'packaged_host_and_lifecycle_unverified',
    'snapshot_capability_unverified',
    'upgrade_pair_unverified'
  ]
  return {
    schemaVersion: 1,
    target: layout.target,
    version: layout.version,
    host: { platform: process.platform, arch: os.machine(), nodeArch: process.arch },
    tools,
    inputs,
    artifacts,
    missingArtifacts: Object.keys(artifacts).filter((name) => !artifacts[name]),
    missing,
    prerequisites,
    evidence,
    status: 'Blocked',
    releaseEligible: false
  }
}

function checked(tool, args, code) {
  const result = run(tool, args)
  if (result.error || result.status !== 0 || result.signal !== null) fail(code)
  return result
}

function requireUnchanged(file, prior) {
  const current = fs.lstatSync(file, { bigint: true })
  if (['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some((key) => prior[key] !== current[key])) {
    fail('MAC_ARTIFACT_CHANGED')
  }
}

function verifyMountedApplication(app, arch, version) {
  if (!fs.lstatSync(app).isDirectory() || fs.realpathSync(app) !== app) fail('MAC_APP_INVALID')
  const info = path.join(app, 'Contents/Info.plist')
  const executable = path.join(app, 'Contents/MacOS/GitHave')
  for (const file of [info, executable]) {
    if (!regular(file) || fs.realpathSync(file) !== file) fail('MAC_APP_INVALID')
  }
  checked('codesign', ['--verify', '--strict', '--deep', app], 'MAC_APP_SIGNATURE_REJECTED')
  const assessment = checked(
    'spctl',
    ['--assess', '--type', 'execute', '--verbose=4', app],
    'MAC_GATEKEEPER_REJECTED'
  )
  if (!/^source=Notarized Developer ID\s*$/mu.test(assessment.stderr)) {
    fail('MAC_NOTARIZATION_UNCONFIRMED')
  }
  checked('xcrun', ['stapler', 'validate', app], 'MAC_APP_STAPLE_REJECTED')
  for (const [key, expected] of [
    ['CFBundleIdentifier', 'com.githave.app'],
    ['CFBundleShortVersionString', version]
  ]) {
    const result = checked('plutil', ['-extract', key, 'raw', info], 'MAC_APP_INVALID')
    if (result.stdout.trim() !== expected) fail('MAC_APP_IDENTITY_MISMATCH')
  }
  checked(
    'xcrun',
    ['lipo', executable, '-verify_arch', arch === 'arm64' ? 'arm64' : 'x86_64'],
    'MAC_APP_ARCH_MISMATCH'
  )
}

async function verifyPair({ arch, artifactDirectory }) {
  if (process.platform !== 'darwin') fail('MAC_HOST_REQUIRED')
  const layout = macLayout(ROOT, arch, artifactDirectory)
  const { dmg, zip, runtime } = layout
  if (!layout.toolchainVerified) fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID')
  if (!fs.lstatSync(artifactDirectory).isDirectory() || !regular(dmg) || !regular(zip)) {
    fail('MAC_PAIR_REQUIRED')
  }
  if (!regular(runtime)) fail('MAC_RUNTIME_MANIFEST_MISSING')
  const { compareMacAppAndZip, digestStream } = await import('./mac-archive-pair.mjs')
  const initial = [dmg, zip, runtime].map((file) => fs.lstatSync(file, { bigint: true }))
  checked('codesign', ['--verify', '--strict', dmg], 'MAC_DMG_SIGNATURE_REJECTED')
  checked('xcrun', ['stapler', 'validate', dmg], 'MAC_DMG_STAPLE_REJECTED')
  const { selectPaperclipRuntime } = await import('./before-pack.cjs')
  const { default: yaml } = await import('js-yaml')
  const builderConfig = yaml.load(fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8'))
  const selection = selectPaperclipRuntime({
    repositoryRoot: ROOT,
    platform: 'darwin',
    arch,
    builderConfig
  })
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'githave-verify-pair-'))
  const mount = path.join(root, 'mount')
  let attached = false
  let pair
  try {
    checked(
      'hdiutil',
      ['attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount, dmg],
      'MAC_DMG_MOUNT_FAILED'
    )
    attached = true
    const app = path.join(mount, 'GitHave.app')
    verifyMountedApplication(app, arch, layout.version)
    pair = await compareMacAppAndZip(app, zip)
  } finally {
    const mounted = fs.lstatSync(mount, { throwIfNoEntry: false })
    if (attached || (mounted && mounted.dev !== fs.statSync(root).dev)) {
      checked('hdiutil', ['detach', mount], 'MAC_DMG_DETACH_FAILED')
    }
    // Never recursively remove a possibly mounted filesystem.
    if (fs.existsSync(mount)) fs.rmdirSync(mount)
    fs.rmdirSync(root)
  }
  const hashes = []
  for (const [i, file] of [dmg, zip].entries()) {
    hashes.push(await digestStream(fs.createReadStream(file), Number(initial[i].size)))
  }
  for (const [i, file] of [dmg, zip, runtime].entries()) requireUnchanged(file, initial[i])
  if (pair.runtimeManifestDigest !== selection.runtimeManifestDigest) {
    fail('MAC_RUNTIME_MANIFEST_MISMATCH')
  }
  return {
    schemaVersion: 1,
    target: layout.target,
    version: layout.version,
    status: 'ArtifactChecksPassed',
    dmgDigest: hashes[0],
    zipDigest: hashes[1],
    ...pair,
    publisher: 'Unknown',
    releaseEligible: false
  }
}

function parseArguments(args) {
  const values = {}
  for (const arg of args) {
    const match = /^--(mode|arch|artifact-directory)=(.+)$/u.exec(arg)
    if (!match || Object.hasOwn(values, match[1])) fail('MAC_RELEASE_ARGUMENT_INVALID')
    values[match[1]] = match[2]
  }
  const { mode, arch, 'artifact-directory': artifactDirectory } = values
  if (
    !['arm64', 'x64'].includes(arch) ||
    !['preflight', 'verify'].includes(mode) ||
    (mode === 'preflight' && artifactDirectory !== undefined) ||
    (mode === 'verify' &&
      (!artifactDirectory ||
        !path.isAbsolute(artifactDirectory) ||
        path.resolve(artifactDirectory) !== artifactDirectory))
  ) {
    fail('MAC_RELEASE_ARGUMENT_INVALID')
  }
  return { mode, arch, artifactDirectory }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2))
    const report =
      options.mode === 'preflight' ? inspectMacRelease(options) : await verifyPair(options)
    process.stdout.write(JSON.stringify(report) + '\n')
    if (report.status === 'Blocked') process.exitCode = 1
  } catch (error) {
    const code = /^([A-Z][A-Z0-9_]+)$/u.test(error?.code) ? error.code : 'MAC_RELEASE_CHECK_FAILED'
    process.stderr.write(JSON.stringify({ code, status: 'Fail', releaseEligible: false }) + '\n')
    process.exitCode = 1
  }
}
