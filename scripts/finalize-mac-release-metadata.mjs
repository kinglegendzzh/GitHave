import crypto from 'node:crypto'
import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(root, 'dist')
const packageJson = JSON.parse(await fsPromises.readFile(path.join(root, 'package.json'), 'utf8'))
const builderConfig = yaml.load(
  await fsPromises.readFile(path.join(root, 'electron-builder.yml'), 'utf8')
)
const version = packageJson.version
const assetSuffix = process.env.GITHAVE_MAC_ASSET_SUFFIX?.trim() || ''

if (assetSuffix && !/^[A-Za-z0-9._-]+$/.test(assetSuffix)) {
  throw new Error('GITHAVE_MAC_ASSET_SUFFIX 只能包含字母、数字、点、下划线和连字符')
}

function withAssetSuffix(fileName) {
  if (!assetSuffix) return fileName
  const extension = path.extname(fileName)
  return `${fileName.slice(0, -extension.length)}-${assetSuffix}${extension}`
}

async function sha512(filePath) {
  const hash = crypto.createHash('sha512')
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  return hash.digest('base64')
}

async function fileInfo(fileName) {
  const filePath = path.join(distDir, fileName)
  const stat = await fsPromises.stat(filePath)
  return {
    url: fileName,
    sha512: await sha512(filePath),
    size: stat.size
  }
}

const names = [
  `GitHave-${version}-mac.zip`,
  `GitHave-${version}-arm64-mac.zip`,
  `GitHave-${version}-x64.dmg`,
  `GitHave-${version}-arm64.dmg`
].map(withAssetSuffix)
const files = []
for (const name of names) files.push(await fileInfo(name))

const primary = files[0]
const metadata = {
  version,
  files,
  path: primary.url,
  sha512: primary.sha512,
  releaseNotes: builderConfig.releaseInfo?.releaseNotes || '',
  releaseDate: new Date().toISOString()
}

const outputPath = path.join(distDir, 'latest-mac.yml')
await fsPromises.writeFile(
  outputPath,
  yaml.dump(metadata, { lineWidth: -1, noRefs: true, quotingType: "'" }),
  'utf8'
)
console.log(`已生成 ${outputPath}，包含 ${files.length} 个 macOS 资产。`)
