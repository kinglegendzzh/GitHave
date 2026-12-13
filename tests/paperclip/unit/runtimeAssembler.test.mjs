import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  assembleRuntime,
  bundleRuntimeSupervisor,
  canonicalExecutablePluginClosureDigest,
  classifyServerRuntimeFile,
  createClosedBuildEnvironment,
  createProductionBuildInvocations,
  isRuntimePayloadPlaceholder,
  planTargetNativePackage,
  resolvePackageLicense
} from '../../../scripts/paperclip/assemble-runtime.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'),
    'utf8'
  )
)
const runtimeInputLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'), 'utf8')
)
const target = Object.freeze({ platform: 'darwin', arch: 'x64' })

test('excludes package-manager placeholder files from the immutable runtime payload', () => {
  assert.equal(isRuntimePayloadPlaceholder('.gitkeep'), true)
  assert.equal(isRuntimePayloadPlaceholder('server/node_modules/example/.gitkeep'), true)
  assert.equal(isRuntimePayloadPlaceholder('server/node_modules/example/package.json'), false)
  assert.equal(isRuntimePayloadPlaceholder('server/.gitignore'), false)
})

test('pins the offline build to one workspace and child worker', () => {
  const environment = createClosedBuildEnvironment('/repo', '/repo/private/node')

  assert.equal(environment.npm_config_workspace_concurrency, '1')
  assert.equal(environment.npm_config_child_concurrency, '1')
  assert.equal(environment.GOMAXPROCS, '2')
  assert.equal(environment.UV_THREADPOOL_SIZE, '2')
})

test('builds the locked server and full Web UI closures after link preflight', () => {
  assert.deepEqual(createProductionBuildInvocations('/patched'), [
    ['--dir', '/patched', 'run', 'preflight:workspace-links'],
    ['--dir', '/patched', '--filter', '@paperclipai/server...', 'run', 'build'],
    ['--dir', '/patched', '--filter', '@paperclipai/ui', 'run', 'build']
  ])
})

test('bundles the packaged supervisor with its complete repo-local dependency closure', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-supervisor-bundle-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const outputPath = path.join(root, 'paperclip-supervisor.mjs')

  const report = await bundleRuntimeSupervisor({ repositoryRoot, outputPath })

  assert.deepEqual(report, {
    bundler: 'esbuild',
    version: '0.25.3',
    outputPath
  })
  const bytes = fs.readFileSync(outputPath, 'utf8')
  assert.match(bytes, /createProcessOwnershipRecord/)
  assert.doesNotMatch(bytes, /from\s*['"]\.\.\/\.\.\/src\//)
  assert.equal(fs.statSync(outputPath).mode & 0o777, 0o755)

  const bundledModule = await import(`${pathToFileURL(outputPath).href}?fixture=${Date.now()}`)
  assert.equal(typeof bundledModule.runExternalReaper, 'function')
  assert.equal(typeof bundledModule.recoverUnixProcessGroup, 'function')
})

test('classifies only byte-identical target-keyed PostgreSQL Mach-O files as postgres native', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-postgres-classifier-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockedPostgresRoot = path.join(root, 'locked-postgres')
  const lockedBytes = Buffer.from('cafebabe0000000201000007', 'hex')
  const lockedFile = write(lockedPostgresRoot, 'bin/postgres', lockedBytes, 0o755)
  const copiedFile = write(root, 'server-copy/bin/postgres', lockedBytes, 0o755)

  assert.equal(
    classifyServerRuntimeFile({
      destination: 'server/node_modules/@embedded-postgres/darwin-x64/native/bin/postgres',
      sourcePath: copiedFile,
      lockedPostgresRoot,
      target
    }),
    'postgres-native'
  )

  const adjacentFile = write(root, 'adjacent/postgres', lockedBytes, 0o755)
  assert.equal(
    classifyServerRuntimeFile({
      destination: 'server/node_modules/unrelated/native/bin/postgres',
      sourcePath: adjacentFile,
      lockedPostgresRoot,
      target
    }),
    'executable'
  )
  assert.equal(
    classifyServerRuntimeFile({
      destination: 'server/node_modules/@embedded-postgres/darwin-arm64/native/bin/postgres',
      sourcePath: adjacentFile,
      lockedPostgresRoot,
      target
    }),
    'executable'
  )

  fs.writeFileSync(copiedFile, Buffer.from('cafebabe000000020100000c', 'hex'))
  assert.throws(
    () =>
      classifyServerRuntimeFile({
        destination: 'server/node_modules/@embedded-postgres/darwin-x64/native/bin/postgres',
        sourcePath: copiedFile,
        lockedPostgresRoot,
        target
      }),
    (error) => error?.code === 'RUNTIME_POSTGRES_ARTIFACT_DRIFT'
  )
  assert.equal(fs.readFileSync(lockedFile).equals(lockedBytes), true)
})

test('resolves only closed package metadata or an exact local MIT license', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-license-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  assert.equal(resolvePackageLicense({ license: 'Apache-2.0' }, root), 'Apache-2.0')
  assert.equal(
    resolvePackageLicense(
      { licenses: [{ type: 'MIT', url: 'http://example.invalid/LICENSE' }] },
      root
    ),
    'MIT'
  )

  const mit = `The MIT License (MIT)

Copyright (c) 2019-present Example

Permission is hereby granted, free of charge, to any person obtaining a
copy of this software and associated documentation files (the "Software"),
to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
`
  write(root, 'license', Buffer.from(mit))
  assert.equal(resolvePackageLicense({}, root), 'MIT')

  fs.appendFileSync(path.join(root, 'license'), '\nAdditional restriction.\n')
  assert.throws(
    () => resolvePackageLicense({}, root),
    (error) => error?.code === 'RUNTIME_LICENSE_INVENTORY_INVALID'
  )
})

test('prunes foreign prebuilds and one exact optional fat package without widening the exception', () => {
  const fsevents = planTargetNativePackage({
    identity: 'fsevents@2.3.3',
    packageJsonSha256: '500839fcc76f6c5efcb454e6614b23c26775e75e1140619fff9ca64c291aec2b',
    machoFiles: [
      { relativePath: 'fsevents.node', architectures: ['arm64', 'x64'], platform: 'darwin' }
    ],
    postgresIdentity: '@embedded-postgres/darwin-x64@18.1.0-beta.16',
    target
  })
  assert.equal(fsevents.includePackage, false)

  const bare = planTargetNativePackage({
    identity: 'bare-fs@4.7.4',
    packageJsonSha256: 'a'.repeat(64),
    machoFiles: [
      {
        relativePath: 'prebuilds/darwin-arm64/bare-fs.bare',
        architectures: ['arm64'],
        platform: 'darwin'
      },
      {
        relativePath: 'prebuilds/darwin-x64/bare-fs.bare',
        architectures: ['x64'],
        platform: 'darwin'
      },
      {
        relativePath: 'prebuilds/ios-x64-simulator/bare-fs.bare',
        architectures: ['x64'],
        platform: 'ios-simulator'
      }
    ],
    postgresIdentity: '@embedded-postgres/darwin-x64@18.1.0-beta.16',
    target
  })
  assert.equal(bare.includePackage, true)
  assert.deepEqual(bare.excludedFiles, [
    'prebuilds/darwin-arm64/bare-fs.bare',
    'prebuilds/ios-x64-simulator/bare-fs.bare'
  ])

  const postgres = planTargetNativePackage({
    identity: '@embedded-postgres/darwin-x64@18.1.0-beta.16',
    packageJsonSha256: 'b'.repeat(64),
    machoFiles: [
      {
        relativePath: 'native/bin/postgres',
        architectures: ['arm64', 'x64'],
        platform: 'darwin'
      }
    ],
    postgresIdentity: '@embedded-postgres/darwin-x64@18.1.0-beta.16',
    target
  })
  assert.equal(postgres.includePackage, true)
  assert.deepEqual(postgres.excludedFiles, [])

  assert.throws(
    () =>
      planTargetNativePackage({
        identity: 'not-postgres@1.0.0',
        packageJsonSha256: 'c'.repeat(64),
        machoFiles: [
          {
            relativePath: 'fat.node',
            architectures: ['arm64', 'x64'],
            platform: 'darwin'
          }
        ],
        postgresIdentity: '@embedded-postgres/darwin-x64@18.1.0-beta.16',
        target
      }),
    (error) => error?.code === 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
  )
})

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function write(root, relativePath, bytes, mode = 0o644) {
  const absolutePath = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true })
  fs.writeFileSync(absolutePath, bytes, { mode })
  return absolutePath
}

function pluginFixture() {
  const modules = [
    {
      moduleId: 'entry.mjs',
      bytes: Buffer.from("import { value } from './lib.mjs'\nexport default value\n"),
      dependencies: ['lib.mjs']
    },
    {
      moduleId: 'lib.mjs',
      bytes: Buffer.from('export const value = 42\n'),
      dependencies: []
    }
  ].map((module) => ({
    moduleId: module.moduleId,
    sha256: sha256(module.bytes),
    size: module.bytes.length,
    dependencies: module.dependencies,
    bytes: module.bytes
  }))
  const loader = {
    version: 'githave-content-addressed-esm-v1',
    sha256: 'c'.repeat(64)
  }
  const moduleRecords = modules.map(({ moduleId, sha256, size, dependencies }) => ({
    moduleId,
    sha256,
    size,
    dependencies
  }))
  const closureDigest = canonicalExecutablePluginClosureDigest({
    format: 'module-graph-v1',
    loader,
    modules: moduleRecords
  })
  return {
    record: {
      id: 'fixture-server-plugin',
      version: '1.2.3',
      executionSurface: 'server',
      sourceLockEntry: 'fixture-server-plugin@1.2.3',
      platform: 'darwin',
      arch: 'x64',
      license: 'MIT',
      provenance: 'fixture-immutable-source@abcdef0123456789',
      closure: {
        format: 'module-graph-v1',
        digest: closureDigest,
        loader,
        modules: moduleRecords
      }
    },
    modules
  }
}

function makeFixture(t, { withPlugin = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-assembler-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const workspaceRoot = path.join(root, 'patched-source')
  const outputRoot = path.join(root, 'runtime')
  fs.mkdirSync(workspaceRoot, { recursive: true })

  const descriptors = [
    [
      'server/index.mjs',
      'build/server/index.mjs',
      Buffer.from('export const server = true\n'),
      0o644
    ],
    [
      'ui/paperclip-core.iife.js',
      'build/ui/paperclip-core.iife.js',
      Buffer.from('(function(){globalThis.PaperclipCore={version:1}})();\n'),
      0o644
    ],
    [
      'ui/web/index.html',
      'build/ui-web/index.html',
      Buffer.from('<!doctype html><html><body><div id="root"></div></body></html>\n'),
      0o644
    ],
    [
      'migrations/0001.sql',
      'packages/db/src/migrations/0001.sql',
      Buffer.from('select 1;\n'),
      0o644
    ],
    ['skills/paperclip/SKILL.md', 'skills/paperclip/SKILL.md', Buffer.from('# Paperclip\n'), 0o644],
    ['licenses/Paperclip-MIT.txt', 'LICENSE', Buffer.from('MIT License\n'), 0o644],
    ['bin/node', 'private/node', Buffer.from('fixture darwin x64 node executable'), 0o755],
    [
      'bin/postgres',
      'private/postgres',
      Buffer.from('fixture darwin x64 postgres executable'),
      0o755
    ],
    [
      'bin/paperclip-supervisor.mjs',
      'private/paperclip-supervisor.mjs',
      Buffer.from('export const supervisor = true\n'),
      0o755
    ]
  ].map(([destination, source, bytes, mode]) => {
    const sourcePath = write(workspaceRoot, source, bytes, mode)
    return {
      destination,
      sourcePath,
      kind:
        destination === 'bin/node' || destination === 'bin/postgres'
          ? 'executable'
          : destination.endsWith('.sql')
            ? 'migration'
            : destination.endsWith('SKILL.md')
              ? 'skill'
              : destination.includes('LICENSE') || destination.includes('MIT')
                ? 'license'
                : destination.includes('iife')
                  ? 'ui-iife'
                  : destination === 'ui/web/index.html'
                    ? 'ui-web-index'
                  : destination.includes('supervisor')
                    ? 'supervisor'
                    : 'server-entry'
    }
  })

  const source = structuredClone(sourceLock)
  const inputs = structuredClone(runtimeInputLock)
  const plugin = withPlugin ? pluginFixture() : null
  if (plugin) {
    source.coreExecutablePlugins = [plugin.record]
    inputs.coreExecutablePlugins = [plugin.record]
    for (const module of plugin.modules) {
      descriptors.push({
        destination: `plugins/${plugin.record.id}/${module.moduleId}`,
        sourcePath: write(
          workspaceRoot,
          `private/plugins/${plugin.record.id}/${module.moduleId}`,
          module.bytes
        ),
        kind: 'plugin-module',
        pluginId: plugin.record.id,
        moduleId: module.moduleId
      })
    }
  }

  const calls = []
  const packageJsonBytes = Buffer.from(
    '{"name":"fixture-runtime-dependency","version":"1.2.3","license":"MIT"}\n'
  )
  const packageLicenseBytes = Buffer.from('MIT License for fixture runtime dependency\n')
  const packageInventory = [
    {
      name: 'fixture-runtime-dependency',
      version: '1.2.3',
      license: 'MIT',
      packageJsonSha256: sha256(packageJsonBytes),
      licenseFiles: [
        {
          path: 'node_modules/fixture-runtime-dependency/LICENSE',
          sha256: sha256(packageLicenseBytes),
          size: packageLicenseBytes.length
        }
      ]
    }
  ]
  const driver = {
    async patchSource(request) {
      calls.push({ step: 'patch', request })
      return { workspaceRoot, sourceLockDigest: request.sourceLockDigest }
    },
    async install(request) {
      calls.push({ step: 'install', request })
      return { exitCode: 0 }
    },
    async build(request) {
      calls.push({ step: 'build', request })
      return { exitCode: 0 }
    },
    async collect(request) {
      calls.push({ step: 'closure', request })
      return { files: descriptors, packageInventory }
    },
    async inspectExecutable(request) {
      calls.push({ step: `inspect:${request.destination}`, request })
      return {
        format: 'mach-o',
        platform: 'darwin',
        arch: 'x64',
        architectures: ['x64'],
        dynamicDependencies: []
      }
    },
    async cleanup() {
      calls.push({ step: 'cleanup' })
    }
  }
  return {
    root,
    workspaceRoot,
    outputRoot,
    descriptors,
    source,
    inputs,
    plugin,
    packageInventory,
    calls,
    driver
  }
}

async function runFixture(fixture, overrides = {}) {
  return assembleRuntime({
    repositoryRoot,
    sourceLock: fixture.source,
    runtimeInputLock: fixture.inputs,
    target,
    verifiedCache: { status: 'verified', target: 'darwin-x64' },
    outputRoot: fixture.outputRoot,
    driver: fixture.driver,
    ...overrides
  })
}

test('fails before patch/install/build when the immutable runtime output already exists', async (t) => {
  const fixture = makeFixture(t)
  fs.mkdirSync(fixture.outputRoot, { recursive: true })

  await assert.rejects(
    runFixture(fixture),
    (error) => error?.code === 'RUNTIME_OUTPUT_EXISTS'
  )
  assert.deepEqual(
    fixture.calls.map((call) => call.step),
    ['cleanup']
  )
})

test('assembles only the closed source→patch→offline install→build→closure pipeline', async (t) => {
  const fixture = makeFixture(t)
  const report = await runFixture(fixture)

  assert.equal(report.status, 'assembled_unverified')
  assert.deepEqual(
    fixture.calls.map((call) => call.step),
    ['patch', 'install', 'build', 'closure', 'inspect:bin/node', 'inspect:bin/postgres', 'cleanup']
  )
  assert.deepEqual(fixture.calls[1].request.argv, [
    'install',
    '--frozen-lockfile',
    '--offline',
    '--side-effects-cache=false'
  ])
  assert.equal(fixture.calls[1].request.network, 'disabled')
  assert.deepEqual(fixture.calls[2].request.argv, ['run', 'build'])
  assert.equal(fixture.calls[2].request.network, 'disabled')
  assert.equal(fixture.calls[3].request.allowFilesystemDiscovery, false)

  for (const required of [
    'runtime-manifest.json',
    'sbom.spdx.json',
    'THIRD_PARTY_NOTICES.txt',
    'server/index.mjs',
    'ui/paperclip-core.iife.js',
    'ui/web/index.html',
    'migrations/0001.sql',
    'skills/paperclip/SKILL.md',
    'bin/node',
    'bin/postgres',
    'bin/paperclip-supervisor.mjs'
  ]) {
    assert.ok(fs.existsSync(path.join(fixture.outputRoot, required)), required)
  }
  const manifest = JSON.parse(
    fs.readFileSync(path.join(fixture.outputRoot, 'runtime-manifest.json'), 'utf8')
  )
  assert.equal(manifest.source.commit, sourceLock.source.commit)
  assert.equal(manifest.source.tree, sourceLock.source.tree)
  assert.equal(manifest.platform, 'darwin')
  assert.equal(manifest.arch, 'x64')
  assert.equal(manifest.serverEntry, 'server/index.mjs')
  assert.equal(manifest.uiIife, 'ui/paperclip-core.iife.js')
  assert.deepEqual(manifest.operationCatalog, sourceLock.operationCatalog)
  assert.deepEqual(manifest.operationSchemaRegistry, sourceLock.operationSchemaRegistry)
  assert.deepEqual(manifest.coreExecutablePlugins, [])
  assert.deepEqual(manifest.packages, fixture.packageInventory)
  assert.equal(manifest.files.length, fixture.descriptors.length + 2)
  assert.ok(manifest.files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256)))
  const sbom = JSON.parse(fs.readFileSync(path.join(fixture.outputRoot, 'sbom.spdx.json'), 'utf8'))
  assert.deepEqual(sbom.packages, fixture.packageInventory)
  for (const record of [sourceLock.operationCatalog, sourceLock.operationSchemaRegistry]) {
    const sourceBytes = fs.readFileSync(path.join(repositoryRoot, record.path))
    const runtimeBytes = fs.readFileSync(path.join(fixture.outputRoot, record.path))
    assert.deepEqual(runtimeBytes, sourceBytes)
    const manifestFile = manifest.files.find((file) => file.path === record.path)
    assert.equal(manifestFile.sha256, sha256(sourceBytes))
    assert.deepEqual(
      sbom.files.find((file) => file.path === record.path),
      { path: record.path, sha256: sha256(sourceBytes), size: sourceBytes.length }
    )
  }
  const notices = fs.readFileSync(path.join(fixture.outputRoot, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  assert.match(notices, /fixture-runtime-dependency@1\.2\.3 \| MIT/)
})

test('consumes the verified pnpm store read-only and reverifies it after production assembly', () => {
  const assemblerSource = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/assemble-runtime.mjs'),
    'utf8'
  )
  assert.equal(
    assemblerSource.match(/['"]--side-effects-cache=false['"]/g)?.length,
    3,
    'abstract install and both production installs must disable side-effects caching'
  )
  assert.doesNotMatch(assemblerSource, /['"]--side-effects-cache-readonly['"]/)
  assert.match(
    assemblerSource,
    /import\s*\{\s*buildOfflineReplayCopyOptions\s*,\s*resolveVerifiedPnpmStore\s*\}\s*from\s*['"]\.\/acquire-upstream\.mjs['"]/
  )
  assert.match(
    assemblerSource,
    /finally\s*\{[\s\S]*?resolveVerifiedPnpmStore\([\s\S]*?\)[\s\S]*?\}/,
    'production assembly must reverify the acquisition-owned store after every outcome'
  )
})

test('cleans temporary assembly resources after a failed production step', async (t) => {
  const fixture = makeFixture(t)
  fixture.driver.build = async (request) => {
    fixture.calls.push({ step: 'build', request })
    throw Object.assign(new Error('fixture build failed'), { code: 'FIXTURE_BUILD_FAILED' })
  }

  await assert.rejects(runFixture(fixture), (error) => error?.code === 'FIXTURE_BUILD_FAILED')
  assert.equal(fixture.calls.at(-1)?.step, 'cleanup')
})

test('allows locked PostgreSQL fat Mach-O but rejects a fat private Node', async (t) => {
  const postgresFat = makeFixture(t)
  postgresFat.driver.inspectExecutable = async ({ destination }) => ({
    format: 'mach-o',
    platform: 'darwin',
    arch: 'x64',
    architectures: destination === 'bin/postgres' ? ['arm64', 'x64'] : ['x64'],
    dynamicDependencies: []
  })
  await runFixture(postgresFat)

  const nodeFat = makeFixture(t)
  nodeFat.driver.inspectExecutable = async ({ destination }) => ({
    format: 'mach-o',
    platform: 'darwin',
    arch: 'x64',
    architectures: destination === 'bin/node' ? ['arm64', 'x64'] : ['x64'],
    dynamicDependencies: []
  })
  await assert.rejects(
    runFixture(nodeFat),
    (error) => error?.code === 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
  )

  const missingTarget = makeFixture(t)
  missingTarget.driver.inspectExecutable = async ({ destination }) => ({
    format: 'mach-o',
    platform: 'darwin',
    arch: 'x64',
    architectures: destination === 'bin/postgres' ? ['arm64'] : ['x64'],
    dynamicDependencies: []
  })
  await assert.rejects(
    runFixture(missingTarget),
    (error) => error?.code === 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
  )
})

test('binds an exact server plugin module graph into manifest, SBOM, and notices', async (t) => {
  const fixture = makeFixture(t, { withPlugin: true })
  await runFixture(fixture)

  const manifest = JSON.parse(
    fs.readFileSync(path.join(fixture.outputRoot, 'runtime-manifest.json'), 'utf8')
  )
  const sbom = JSON.parse(fs.readFileSync(path.join(fixture.outputRoot, 'sbom.spdx.json'), 'utf8'))
  const notices = fs.readFileSync(path.join(fixture.outputRoot, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  assert.deepEqual(manifest.coreExecutablePlugins, [fixture.plugin.record])
  assert.deepEqual(sbom.coreExecutablePlugins, [fixture.plugin.record])
  assert.match(notices, /fixture-server-plugin@1\.2\.3 \| MIT \| fixture-immutable-source/)
  assert.equal(
    manifest.coreExecutablePlugins[0].closure.digest,
    canonicalExecutablePluginClosureDigest(manifest.coreExecutablePlugins[0].closure)
  )

  const edgeDrift = makeFixture(t, { withPlugin: true })
  edgeDrift.inputs.coreExecutablePlugins[0].closure.modules[0].dependencies = ['outside.mjs']
  await assert.rejects(
    runFixture(edgeDrift),
    (error) => error?.code === 'EXECUTABLE_PLUGIN_CLOSURE_INVALID'
  )

  const uiPlugin = makeFixture(t, { withPlugin: true })
  uiPlugin.source.coreExecutablePlugins[0].executionSurface = 'ui'
  uiPlugin.inputs.coreExecutablePlugins[0].executionSurface = 'ui'
  await assert.rejects(
    runFixture(uiPlugin),
    (error) => error?.code === 'EXECUTABLE_PLUGIN_CLOSURE_INVALID'
  )
})

test('hard-fails missing migrations/native files, wrong architecture, and mutable layout', async (t) => {
  for (const [label, mutate, code] of [
    [
      'missing migration',
      (fixture) => {
        fixture.descriptors.splice(
          fixture.descriptors.findIndex((file) => file.kind === 'migration'),
          1
        )
      },
      'RUNTIME_REQUIRED_CLOSURE_MISSING'
    ],
    [
      'missing native postgres',
      (fixture) => {
        fixture.descriptors.splice(
          fixture.descriptors.findIndex((file) => file.destination === 'bin/postgres'),
          1
        )
      },
      'RUNTIME_REQUIRED_CLOSURE_MISSING'
    ],
    [
      'wrong executable architecture',
      (fixture) => {
        fixture.driver.inspectExecutable = async () => ({
          format: 'elf',
          platform: 'linux',
          arch: 'arm64',
          dynamicDependencies: []
        })
      },
      'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
    ],
    [
      'mutable database in runtime',
      (fixture) => {
        fixture.descriptors.push({
          destination: 'data/paperclip.db',
          sourcePath: write(fixture.workspaceRoot, 'private/paperclip.db', 'mutable'),
          kind: 'data'
        })
      },
      'RUNTIME_MUTABLE_CONTENT_FORBIDDEN'
    ]
  ]) {
    const fixture = makeFixture(t)
    mutate(fixture)
    await assert.rejects(runFixture(fixture), (error) => error?.code === code, label)
  }
})

test('rejects entry-only receipts, filesystem fallback, and an unfinalized Windows helper', async (t) => {
  const entryOnly = makeFixture(t)
  entryOnly.driver.collect = async () => ({ entry: entryOnly.descriptors[0] })
  await assert.rejects(
    runFixture(entryOnly),
    (error) => error?.code === 'RUNTIME_CLOSURE_RECEIPT_INVALID'
  )

  const fallback = makeFixture(t)
  fallback.driver.collect = async (request) => {
    assert.equal(request.allowFilesystemDiscovery, false)
    return { files: fallback.descriptors, filesystemFallbackUsed: true }
  }
  await assert.rejects(
    runFixture(fallback),
    (error) => error?.code === 'RUNTIME_FILESYSTEM_FALLBACK_FORBIDDEN'
  )

  const windows = makeFixture(t)
  await assert.rejects(
    runFixture(windows, { target: { platform: 'win32', arch: 'x64' } }),
    (error) => error?.code === 'WINDOWS_HELPER_UNFINALIZED'
  )
})
