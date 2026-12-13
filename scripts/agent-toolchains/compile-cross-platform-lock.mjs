import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const platforms = ['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64']
const assetRoot = process.argv[2]
const treeRoot = process.argv[3]
const outputPath = process.argv[4]
const deepseekTreeRoot = process.argv[5]

if (
  ![assetRoot, treeRoot, outputPath, deepseekTreeRoot].every(
    (value) => typeof value === 'string' && path.isAbsolute(value)
  )
) {
  throw new Error(
    'Usage: compile-cross-platform-lock <absolute-asset-root> <absolute-tree-root> <absolute-output> <absolute-deepseek-tree-root>'
  )
}

const definitions = {
  codex: {
    'darwin-x64': [
      'codex-darwin-x64.tar.gz',
      'codex-x86_64-apple-darwin.tar.gz',
      'https://github.com/openai/codex/releases/download/rust-v0.151.0/codex-x86_64-apple-darwin.tar.gz',
      100836964,
      '40dd5b231d3946a8db3667e09740d2f78429070ffe0586cef6a681fb351f657e',
      'tar_gz',
      'codex-x86_64-apple-darwin'
    ],
    'win32-arm64': [
      'codex-win32-arm64.zip',
      'codex-aarch64-pc-windows-msvc.exe.zip',
      'https://github.com/openai/codex/releases/download/rust-v0.151.0/codex-aarch64-pc-windows-msvc.exe.zip',
      101516441,
      'ad706acd8a75d56d7df283c34024a9ac7f17e71480cbc9803256afcd96429554',
      'zip',
      'codex-aarch64-pc-windows-msvc.exe'
    ],
    'win32-x64': [
      'codex-win32-x64.zip',
      'codex-x86_64-pc-windows-msvc.exe.zip',
      'https://github.com/openai/codex/releases/download/rust-v0.151.0/codex-x86_64-pc-windows-msvc.exe.zip',
      109921864,
      '7c3bb1585c7148642e7d5df9208b52abd5ce732ec36d04d66949d5d821eb062c',
      'zip',
      'codex-x86_64-pc-windows-msvc.exe'
    ]
  },
  claude: {
    'darwin-x64': [
      'claude-darwin-x64',
      'claude',
      'https://downloads.claude.ai/claude-code-releases/2.1.226/darwin-x64/claude',
      289284768,
      '773b095876f13ddb8336bfae202a57c62e358b1882746f1d55e3680601a32c59',
      'binary',
      'claude'
    ],
    'win32-arm64': [
      'claude-win32-arm64.exe',
      'claude.exe',
      'https://downloads.claude.ai/claude-code-releases/2.1.226/win32-arm64/claude.exe',
      281726112,
      '6512422580a1f705301f7a1f6cebe436b207ed4f8a3fc23caf23295b7e8745bd',
      'binary',
      'claude.exe'
    ],
    'win32-x64': [
      'claude-win32-x64.exe',
      'claude.exe',
      'https://downloads.claude.ai/claude-code-releases/2.1.226/win32-x64/claude.exe',
      287053472,
      'cec4e772e8237357554a8a5a86f821db9081e9fb05499bc4e5fd14b73f48708c',
      'binary',
      'claude.exe'
    ]
  },
  opencode: {
    'darwin-x64': [
      'opencode-darwin-x64.zip',
      'opencode-darwin-x64.zip',
      'https://github.com/anomalyco/opencode/releases/download/v1.18.25/opencode-darwin-x64.zip',
      48410239,
      '6c5c569f779b197e1df6390c62278bbdf0e73e7cc248a429648680c63a6f3f1c',
      'zip',
      'opencode'
    ],
    'win32-arm64': [
      'opencode-win32-arm64.zip',
      'opencode-windows-arm64.zip',
      'https://github.com/anomalyco/opencode/releases/download/v1.18.25/opencode-windows-arm64.zip',
      58821953,
      '5b86809de6469b9c4f730ea4e85cda5cbcd8d48cec47c31a364a1291e10699d5',
      'zip',
      'opencode.exe'
    ],
    'win32-x64': [
      'opencode-win32-x64.zip',
      'opencode-windows-x64.zip',
      'https://github.com/anomalyco/opencode/releases/download/v1.18.25/opencode-windows-x64.zip',
      60659144,
      '831e213e5f454d6e8b26f0fb24c7b3d42b40e47d73d154672a9192702eb08416',
      'zip',
      'opencode.exe'
    ]
  },
  pi: {
    'darwin-x64': [
      'pi-darwin-x64.tar.gz',
      'pi-darwin-x64.tar.gz',
      'https://github.com/earendil-works/pi/releases/download/v0.84.4/pi-darwin-x64.tar.gz',
      33440191,
      '7a042d6413065421387001a4986190a1a03186c95a695f4dee0bdc76e60de8f7',
      'tar_gz',
      'pi/pi'
    ],
    'win32-arm64': [
      'pi-win32-arm64.zip',
      'pi-windows-arm64.zip',
      'https://github.com/earendil-works/pi/releases/download/v0.84.4/pi-windows-arm64.zip',
      43455125,
      '6b2726efc34a9158ab06bf7b981f7bcccf15de9ea236a3f4ef7a894a78aa386e',
      'zip',
      'pi.exe'
    ],
    'win32-x64': [
      'pi-win32-x64.zip',
      'pi-windows-x64.zip',
      'https://github.com/earendil-works/pi/releases/download/v0.84.4/pi-windows-x64.zip',
      44907374,
      '03b2318774f18721e959d9f8f3340a9f942e7aa516fb7030d3007a12a40a4a97',
      'zip',
      'pi.exe'
    ]
  }
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort(compare)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function enumerateTree(root) {
  const files = []
  function visit(relative = '') {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const item = relative === '' ? entry.name : path.posix.join(relative, entry.name)
      if (entry.isDirectory()) visit(item)
      else {
        const absolute = path.join(root, item)
        const stat = fs.lstatSync(absolute)
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Unsafe tree member ${item}`)
        files.push({
          path: item,
          byteLength: stat.size,
          sha256: sha256File(absolute),
          mode: (stat.mode & 0o111) === 0 ? 'data' : 'executable'
        })
      }
    }
  }
  visit()
  files.sort((left, right) => compare(left.path, right.path))
  return files
}

const lockPath = path.join(repositoryRoot, 'config/agent-toolchains.lock.json')
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))

for (const toolId of ['paperclip', 'cc-switch']) {
  const base = lock.tools[toolId].platforms['darwin-arm64']
  lock.tools[toolId].platforms = Object.fromEntries(
    platforms.map((platformId) => [platformId, structuredClone(base)])
  )
}

for (const toolId of ['codex', 'claude', 'opencode', 'pi']) {
  const tool = lock.tools[toolId]
  const basePlatform = tool.platforms['darwin-arm64']
  const baseChannel = basePlatform.channels.stable
  tool.platforms = { 'darwin-arm64': basePlatform }
  for (const [platformId, definition] of Object.entries(definitions[toolId])) {
    const [localAssetName, assetName, origin, byteLength, sha256, extraction, entrypoint] =
      definition
    const observedAsset = path.join(assetRoot, localAssetName)
    const stat = fs.lstatSync(observedAsset)
    if (stat.size !== byteLength || sha256File(observedAsset) !== sha256) {
      throw new Error(`${toolId}/${platformId} official asset identity drifted`)
    }
    const files = enumerateTree(path.join(treeRoot, `${toolId}-${platformId}`))
    const selectedFiles = files.filter((file) =>
      [entrypoint, baseChannel.license.noticePath].includes(file.path)
    )
    if (selectedFiles.length !== 2)
      throw new Error(`${toolId}/${platformId} entrypoint evidence is incomplete`)
    tool.platforms[platformId] = {
      availability: 'locked_assets',
      authority: null,
      channels: {
        stable: {
          ...structuredClone(baseChannel),
          origin,
          redirectHosts: origin.includes('github.com')
            ? ['release-assets.githubusercontent.com']
            : [],
          assetName,
          byteLength,
          sha256,
          extraction,
          fileCount: files.length,
          treeDigest: crypto.createHash('sha256').update(canonicalJson(files)).digest('hex'),
          files: selectedFiles,
          entrypoint
        }
      },
      probeProfile: basePlatform.probeProfile
    }
  }
}

for (const platformId of platforms) {
  lock.tools.hermes.platforms[platformId] = structuredClone(
    lock.tools.hermes.platforms['darwin-arm64']
  )
}

const deepseekArtifact = path.join(assetRoot, 'dsh-0.1.1-rc.2.tgz')
if (
  fs.lstatSync(deepseekArtifact).size !== 33675 ||
  sha256File(deepseekArtifact) !==
    '47ec05f45ada5ab87779ae18a90456b5ebff5421dc0ff5c179677d65e1c16057'
) {
  throw new Error('deepseek-harness official NPM artifact identity drifted')
}
const deepseekTrees = {
  'darwin-arm64': 'closure',
  'darwin-x64': 'darwin-x64',
  'win32-arm64': 'win32-arm64',
  'win32-x64': 'win32-x64'
}
const deepseekEntrypoint = 'node_modules/@deepseek-ai/dsh/lib/bin.js'
const deepseekNotice = 'THIRD_PARTY-NOTICES/LICENSE.txt'
lock.tools['deepseek-harness'].platforms = Object.fromEntries(
  platforms.map((platformId) => {
    const files = enumerateTree(path.join(deepseekTreeRoot, deepseekTrees[platformId]))
    const selectedFiles = files.filter((file) =>
      [deepseekEntrypoint, deepseekNotice].includes(file.path)
    )
    if (selectedFiles.length !== 2)
      throw new Error(`deepseek-harness/${platformId} evidence is incomplete`)
    return [
      platformId,
      {
        availability: 'locked_assets',
        authority: null,
        channels: {
          stable: {
            version: '0.1.1-rc.2',
            origin: 'https://registry.npmjs.org/@deepseek-ai/dsh/-/dsh-0.1.1-rc.2.tgz',
            redirectHosts: [],
            assetName: 'dsh-0.1.1-rc.2.tgz',
            byteLength: 33675,
            sha256: '47ec05f45ada5ab87779ae18a90456b5ebff5421dc0ff5c179677d65e1c16057',
            extraction: 'npm_lock',
            fileCount: files.length,
            treeDigest: crypto.createHash('sha256').update(canonicalJson(files)).digest('hex'),
            files: selectedFiles,
            entrypoint: deepseekEntrypoint,
            license: {
              spdx: 'MIT',
              noticePath: deepseekNotice,
              sourcePath: 'deepseek-harness/NOTICE.txt'
            },
            probe: {
              argv: ['--version'],
              outputRegex: '^0\\.1\\.1-rc\\.2\\n?$',
              outputStream: 'stdout',
              timeoutMs: 30000,
              maxOutputBytes: 1048576
            }
          }
        },
        probeProfile: 'deepseek_harness'
      }
    ]
  })
)

fs.writeFileSync(outputPath, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
