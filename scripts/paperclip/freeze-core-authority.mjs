#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import yaml from 'js-yaml'

import {
  canonicalCatalogDigest,
  canonicalRegistryDigest,
  validatePatchedOperationAuthority
} from './verify-operation-catalog.mjs'

const SOURCE_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const ARTIFACT_KINDS = Object.freeze([
  'iife',
  'stylesheet',
  'profile',
  'operation-catalog',
  'operation-schema-registry',
  'projector',
  'ui-callsite-closure',
  'server-route-closure',
  'sbom',
  'license'
])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
      .map((key) => [key, stableValue(value[key])])
  )
}

function canonicalJson(value) {
  return `${JSON.stringify(stableValue(value))}\n`
}

function parseArguments(argv) {
  if (!Array.isArray(argv) || ![2, 3].includes(argv.length)) {
    fail(
      'CORE_AUTHORITY_ARGUMENTS_INVALID',
      'Use --patched-root, --build-root, and optional --epoch=20|22|23|24|25|26|27'
    )
  }
  const values = new Map()
  for (const argument of argv) {
    const epochMatch = /^--epoch=(20|22|23|24|25|26|27)$/u.exec(argument)
    if (epochMatch) {
      if (values.has('epoch')) {
        fail('CORE_AUTHORITY_ARGUMENTS_INVALID', 'Core authority epoch must be unique')
      }
      values.set('epoch', Number(epochMatch[1]))
      continue
    }
    const match = /^--(patched-root|build-root)=(.+)$/u.exec(argument)
    if (
      !match ||
      values.has(match[1]) ||
      !path.isAbsolute(match[2]) ||
      match[2].includes('\0')
    ) {
      fail('CORE_AUTHORITY_ARGUMENTS_INVALID', 'Core authority paths must be unique and absolute')
    }
    values.set(match[1], path.resolve(match[2]))
  }
  if (!values.has('build-root') || !values.has('patched-root')) {
    fail('CORE_AUTHORITY_ARGUMENTS_INVALID', 'Both authority paths are required')
  }
  return {
    buildRoot: values.get('build-root'),
    epoch: values.get('epoch') ?? 20,
    patchedRoot: values.get('patched-root')
  }
}

function requireRegularFile(file, label) {
  let stats
  try {
    stats = fs.lstatSync(file)
  } catch {
    fail('CORE_AUTHORITY_INPUT_MISSING', `${label} is unavailable`)
  }
  if (!stats.isFile() || stats.isSymbolicLink()) {
    fail('CORE_AUTHORITY_INPUT_INVALID', `${label} must be a regular file`)
  }
  return fs.readFileSync(file)
}

function writeExclusive(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 })
  fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o644 })
}

function versionFromLocator(locator) {
  const withoutPeerSuffix = locator.replace(/\(.+\)$/u, '')
  const separator = withoutPeerSuffix.lastIndexOf('@')
  return separator <= 0 ? 'NOASSERTION' : withoutPeerSuffix.slice(separator + 1)
}

function createSbom(lockBytes, epoch) {
  const lock = yaml.load(lockBytes.toString('utf8'))
  if (lock === null || typeof lock !== 'object' || Array.isArray(lock) || !lock.packages) {
    fail('CORE_AUTHORITY_SBOM_INVALID', 'Pinned pnpm lock cannot produce a package closure')
  }
  const locators = Object.keys(lock.packages).sort()
  if (locators.length === 0) fail('CORE_AUTHORITY_SBOM_INVALID', 'Package closure is empty')
  const packages = locators.map((locator) => {
    const record = lock.packages[locator]
    return {
      SPDXID: `SPDXRef-Package-${sha256(locator).slice(0, 24)}`,
      name: locator,
      versionInfo: versionFromLocator(locator),
      downloadLocation: 'NOASSERTION',
      filesAnalyzed: false,
      licenseConcluded: 'NOASSERTION',
      licenseDeclared: 'NOASSERTION',
      checksums:
        typeof record?.resolution?.integrity === 'string'
          ? [{ algorithm: 'SHA512', checksumValue: record.resolution.integrity }]
          : []
    }
  })
  return {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: `githave-paperclip-core-epoch${epoch}`,
    documentNamespace: `urn:githave:paperclip:${SOURCE_TREE}:epoch${epoch}`,
    creationInfo: {
      created: '2026-08-23T00:00:00Z',
      creators: ['Tool: GitHave Paperclip Core Authority Freezer']
    },
    externalDocumentRefs: [
      {
        externalDocumentId: 'DocumentRef-pnpm-lock',
        checksum: { algorithm: 'SHA256', checksumValue: sha256(lockBytes) },
        spdxDocument: 'pnpm-lock.yaml'
      }
    ],
    packages,
    relationships: packages.map((record) => ({
      spdxElementId: 'SPDXRef-DOCUMENT',
      relationshipType: 'DESCRIBES',
      relatedSpdxElement: record.SPDXID
    }))
  }
}

async function main() {
  const { buildRoot, epoch, patchedRoot } = parseArguments(process.argv.slice(2))
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const evidenceRelativeRoot = `specs/012-paperclip-product-parity/evidence/epoch-${epoch}-core-authority`
  const evidenceRoot = path.join(repositoryRoot, ...evidenceRelativeRoot.split('/'))
  if (fs.existsSync(evidenceRoot)) {
    fail('CORE_AUTHORITY_ALREADY_FROZEN', `Epoch${epoch} Core authority cannot be overwritten`)
  }

  const catalogPath = path.join(repositoryRoot, 'config/paperclip-transport-operations.json')
  const schemaPath = path.join(repositoryRoot, 'config/paperclip-transport-schemas.json')
  const catalogBytes = requireRegularFile(catalogPath, 'Operation catalog')
  const schemaBytes = requireRegularFile(schemaPath, 'Operation schema registry')
  const catalog = JSON.parse(catalogBytes.toString('utf8'))
  const registry = JSON.parse(schemaBytes.toString('utf8'))
  const authority = await validatePatchedOperationAuthority({
    catalog,
    expectedCatalogDigest: canonicalCatalogDigest(catalog),
    expectedRegistryDigest: canonicalRegistryDigest(registry),
    registry,
    sourceRoot: patchedRoot,
    sourceTree: SOURCE_TREE
  })
  const coverageBytes = Buffer.from(canonicalJson(authority.coverageEvidence))
  if (sha256(coverageBytes) !== authority.coverageEvidenceDigest) {
    fail('CORE_AUTHORITY_COVERAGE_INVALID', 'Coverage evidence cannot be reproduced')
  }

  const cssCandidates = fs
    .readdirSync(path.join(buildRoot, 'assets'))
    .filter((name) => /^paperclip-embed(?:-[A-Za-z0-9_-]+)?\.css$/u.test(name))
  if (cssCandidates.length !== 1) {
    fail('CORE_AUTHORITY_BUILD_INVALID', 'Build must contain one Paperclip stylesheet')
  }

  const lockBytes = requireRegularFile(path.join(patchedRoot, 'pnpm-lock.yaml'), 'pnpm lock')
  const outputs = new Map([
    ['iife', ['paperclip-core.iife.js', requireRegularFile(path.join(buildRoot, 'paperclip-core.iife.js'), 'Core IIFE')]],
    ['stylesheet', ['paperclip-core.css', requireRegularFile(path.join(buildRoot, 'assets', cssCandidates[0]), 'Core stylesheet')]],
    ['profile', ['paperclip-core-profile.json', requireRegularFile(path.join(repositoryRoot, 'config/paperclip-core-profile.json'), 'Core profile')]],
    ['operation-catalog', ['paperclip-transport-operations.json', catalogBytes]],
    ['operation-schema-registry', ['paperclip-transport-schemas.json', schemaBytes]],
    ['projector', ['PaperclipOperationResponseProjector.js', requireRegularFile(path.join(repositoryRoot, 'src/main/paperclip/PaperclipOperationResponseProjector.js'), 'Response projector')]],
    ['ui-callsite-closure', ['ui-callsite-closure.json', Buffer.from(`${JSON.stringify(authority.coverageEvidence.map(({ callsite }) => callsite), null, 2)}\n`)]],
    ['server-route-closure', ['server-route-closure.json', Buffer.from(`${JSON.stringify(authority.coverageEvidence.map(({ handler }) => handler), null, 2)}\n`)]],
    [
      'sbom',
      ['sbom.spdx.json', Buffer.from(`${JSON.stringify(createSbom(lockBytes, epoch), null, 2)}\n`)]
    ],
    ['license', ['Paperclip-MIT.txt', requireRegularFile(path.join(patchedRoot, 'LICENSE'), 'Paperclip license')]]
  ])

  const artifacts = []
  for (const kind of ARTIFACT_KINDS) {
    const [name, bytes] = outputs.get(kind)
    const relativePath = `${evidenceRelativeRoot}/${name}`
    writeExclusive(path.join(repositoryRoot, ...relativePath.split('/')), bytes)
    artifacts.push({ kind, path: relativePath, sha256: sha256(bytes) })
  }
  const coveragePath = `${evidenceRelativeRoot}/operation-coverage.json`
  writeExclusive(path.join(repositoryRoot, ...coveragePath.split('/')), coverageBytes)
  const manifest = {
    schemaVersion: 1,
    sourceTree: SOURCE_TREE,
    coverageEvidence: { path: coveragePath, sha256: sha256(coverageBytes) },
    artifacts
  }
  const manifestPath = `${evidenceRelativeRoot}/core-authority.json`
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)
  writeExclusive(path.join(repositoryRoot, ...manifestPath.split('/')), manifestBytes)
  process.stdout.write(
    `${JSON.stringify({
      artifactCount: artifacts.length,
      coverageEvidenceDigest: sha256(coverageBytes),
      coreAuthority: { path: manifestPath, sha256: sha256(manifestBytes) }
    })}\n`
  )
}

main().catch((error) => {
  process.stderr.write(
    `${JSON.stringify({ code: error?.code ?? 'CORE_AUTHORITY_FREEZE_FAILED', message: error?.message })}\n`
  )
  process.exitCode = 1
})
