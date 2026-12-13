import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'scripts/paperclip/generate-license-closure.mjs'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-12 must provide scripts/paperclip/generate-license-closure.mjs'
)

const { generateLicenseClosure } = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function write(root, relativePath, bytes, mode = 0o644) {
  const destination = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes, { mode })
  return { path: relativePath, sha256: sha256(bytes), size: bytes.length }
}

function makeFixture(t) {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-license-closure-'))
  t.after(() => fs.rmSync(runtimeRoot, { force: true, recursive: true }))
  const componentDefinitions = [
    ['paperclip', 'paperclip-core', '6a4e2e1', 'MIT', 'licenses/Paperclip-MIT.txt'],
    ['node', 'node', '22.23.2', 'MIT', 'licenses/Node-MIT.txt'],
    ['postgres', 'postgresql', '18.1', 'PostgreSQL', 'licenses/PostgreSQL.txt'],
    ['native', 'paperclip-supervisor', '1', 'MIT', 'licenses/Native-Helper-MIT.txt'],
    ['font', 'Inter', '4.1', 'OFL-1.1', 'licenses/Inter-OFL-1.1.txt'],
    ['package', 'fixture-package', '1.2.3', 'Apache-2.0', 'licenses/fixture-package.txt']
  ]
  const payloads = [
    ['server/index.mjs', Buffer.from('export const server = true\n')],
    ['bin/node', Buffer.from('node executable'), 0o755],
    ['bin/postgres', Buffer.from('postgres executable'), 0o755],
    ['bin/paperclip-supervisor', Buffer.from('native helper'), 0o755],
    ['ui/fonts/InterVariable.woff2', Buffer.from('font bytes')],
    ['server/node_modules/fixture-package/index.js', Buffer.from('export default 1\n')]
  ]
  const files = payloads.map(([relativePath, bytes, mode]) =>
    write(runtimeRoot, relativePath, bytes, mode)
  )
  const components = componentDefinitions.map(
    ([kind, name, version, license, noticePath], index) => {
      const notice = write(
        runtimeRoot,
        noticePath,
        Buffer.from(`${name} ${license} license text\n`)
      )
      files.push(notice)
      return {
        files: [payloads[index][0], noticePath],
        kind,
        license,
        name,
        noticePath,
        version
      }
    }
  )
  files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  const manifest = {
    arch: 'x64',
    files: files.map((file) => ({
      executable: file.path.startsWith('bin/'),
      kind: file.path.startsWith('licenses/') ? 'license' : 'runtime',
      ...file
    })),
    platform: 'darwin',
    schemaVersion: 1
  }
  const sbom = {
    dataLicense: 'CC0-1.0',
    files: files.map((file) => ({ ...file })),
    name: 'githave-paperclip-runtime-darwin-x64',
    spdxVersion: 'SPDX-2.3'
  }
  fs.writeFileSync(path.join(runtimeRoot, 'runtime-manifest.json'), JSON.stringify(manifest))
  fs.writeFileSync(path.join(runtimeRoot, 'sbom.spdx.json'), JSON.stringify(sbom))
  return {
    components,
    manifest,
    runtimeRoot,
    sbom
  }
}

function generate(fixture, overrides = {}) {
  return generateLicenseClosure({
    components: fixture.components,
    manifestPath: path.join(fixture.runtimeRoot, 'runtime-manifest.json'),
    outputPath: path.join(fixture.runtimeRoot, 'license-closure.json'),
    runtimeRoot: fixture.runtimeRoot,
    sbomPath: path.join(fixture.runtimeRoot, 'sbom.spdx.json'),
    ...overrides
  })
}

test('generates a closed Paperclip, Node, Postgres, native, font, and package receipt', (t) => {
  const fixture = makeFixture(t)
  const receipt = generate(fixture)
  assert.equal(receipt.status, 'Verified')
  assert.deepEqual(
    receipt.components.map((component) => component.kind),
    ['font', 'native', 'node', 'package', 'paperclip', 'postgres']
  )
  assert.equal(
    receipt.components.find((component) => component.kind === 'paperclip').license,
    'MIT'
  )
  assert.match(receipt.runtimeManifestDigest, /^[a-f0-9]{64}$/u)
  assert.match(receipt.sbomDigest, /^[a-f0-9]{64}$/u)
  assert.deepEqual(JSON.parse(fs.readFileSync(receipt.outputPath, 'utf8')), receipt)
  for (const component of receipt.components) {
    assert.match(component.noticeSha256, /^[a-f0-9]{64}$/u)
    assert.equal(component.files.length, 2)
  }
})

test('requires every component role and the exact Paperclip MIT identity', (t) => {
  for (const missingKind of ['paperclip', 'node', 'postgres', 'native', 'font', 'package']) {
    const fixture = makeFixture(t)
    fixture.components = fixture.components.filter((component) => component.kind !== missingKind)
    assert.throws(
      () => generate(fixture),
      (error) => error?.code === 'LICENSE_COMPONENT_MISSING'
    )
  }
  const wrongPaperclip = makeFixture(t)
  wrongPaperclip.components.find((component) => component.kind === 'paperclip').license =
    'Apache-2.0'
  assert.throws(
    () => generate(wrongPaperclip),
    (error) => error?.code === 'PAPERCLIP_LICENSE_MISMATCH'
  )
})

test('rejects missing notices, file drift, SBOM gaps, and unowned runtime files', (t) => {
  const noticeMissing = makeFixture(t)
  fs.unlinkSync(
    path.join(
      noticeMissing.runtimeRoot,
      noticeMissing.components.find((component) => component.kind === 'font').noticePath
    )
  )
  assert.throws(
    () => generate(noticeMissing),
    (error) => error?.code === 'LICENSE_NOTICE_INVALID'
  )

  const byteDrift = makeFixture(t)
  fs.writeFileSync(path.join(byteDrift.runtimeRoot, 'bin/node'), 'tampered')
  assert.throws(
    () => generate(byteDrift),
    (error) => error?.code === 'LICENSE_FILE_DIGEST_MISMATCH'
  )

  const sbomGap = makeFixture(t)
  sbomGap.sbom.files = sbomGap.sbom.files.filter((file) => file.path !== 'bin/postgres')
  fs.writeFileSync(path.join(sbomGap.runtimeRoot, 'sbom.spdx.json'), JSON.stringify(sbomGap.sbom))
  assert.throws(
    () => generate(sbomGap),
    (error) => error?.code === 'LICENSE_SBOM_MISMATCH'
  )

  const unowned = makeFixture(t)
  unowned.components.find((component) => component.kind === 'package').files = [
    'licenses/fixture-package.txt'
  ]
  assert.throws(
    () => generate(unowned),
    (error) => error?.code === 'LICENSE_FILE_UNOWNED'
  )
})

test('rejects symlink evidence and output collisions before writing', (t) => {
  const linked = makeFixture(t)
  const noticePath = path.join(linked.runtimeRoot, 'licenses/Node-MIT.txt')
  fs.renameSync(noticePath, `${noticePath}.real`)
  fs.symlinkSync(`${noticePath}.real`, noticePath)
  assert.throws(
    () => generate(linked),
    (error) => error?.code === 'LICENSE_NOTICE_INVALID'
  )

  const collision = makeFixture(t)
  fs.writeFileSync(path.join(collision.runtimeRoot, 'license-closure.json'), '{}')
  assert.throws(
    () => generate(collision),
    (error) => error?.code === 'LICENSE_OUTPUT_COLLISION'
  )
})
