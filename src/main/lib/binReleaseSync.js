import fs from 'node:fs'
import path from 'node:path'

const fsPromises = fs.promises

export const RELEASE_CONFIG_MAP = new Map([
  ['config.example.yaml', 'config.yaml'],
  ['fm.example.yaml', 'fm.yaml']
])

export const VERSION_MANAGED_ENTRIES = new Set([
  '.env',
  'FAISSService',
  'NotoSerifSC-VariableFont_wght.ttf',
  'app',
  'app.exe',
  'bot',
  'bot.exe',
  'fm',
  'fm.exe',
  'fm_http',
  'fm_http.exe',
  'static',
  'config.yaml',
  'fm.yaml',
  'watermark.svg',
  'watermark.png'
])

async function readPreviousVersion(versionFilePath) {
  try {
    const stat = await fsPromises.stat(versionFilePath)
    if (stat.isDirectory()) {
      await fsPromises.rm(versionFilePath, { recursive: true, force: true })
      return null
    }
    const data = JSON.parse(await fsPromises.readFile(versionFilePath, 'utf8'))
    return typeof data.version === 'string' ? data.version : null
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn(`[binReleaseSync] 无法读取版本文件: ${error}`)
    }
    return null
  }
}

async function replaceEntry(sourcePath, destinationPath, stat) {
  if (stat.isDirectory()) {
    await fsPromises.rm(destinationPath, { recursive: true, force: true })
    await fsPromises.cp(sourcePath, destinationPath, { recursive: true })
    return
  }

  await fsPromises.mkdir(path.dirname(destinationPath), { recursive: true })
  await fsPromises.copyFile(sourcePath, destinationPath)
  if (process.platform !== 'win32') {
    await fsPromises.chmod(destinationPath, stat.mode)
  }
}

/**
 * 把安装包中随版本发布的 bin 资源同步到 userData。
 *
 * 新版本首次启动时，受版本管理的二进制、配置与 static 目录会完整替换；
 * 同一版本后续启动只补齐缺失的非管理文件，避免覆盖用户运行期写入。
 */
export async function syncBundledBin({
  sourceBinPath,
  userDataPath,
  currentVersion,
  logger = console
}) {
  if (path.resolve(sourceBinPath) === path.resolve(userDataPath)) {
    return { updated: false, reason: 'source-is-destination', copied: [] }
  }

  if (!fs.existsSync(sourceBinPath)) {
    logger.warn(`[binReleaseSync] 源 bin 目录不存在：${sourceBinPath}`)
    return { updated: false, reason: 'source-missing', copied: [] }
  }

  await fsPromises.mkdir(userDataPath, { recursive: true })
  const versionFilePath = path.join(userDataPath, 'app_version.json')
  const previousVersion = await readPreviousVersion(versionFilePath)
  const isNewVersion = previousVersion !== currentVersion
  const copied = []

  for (const sourceName of await fsPromises.readdir(sourceBinPath)) {
    if (sourceName === 'app_version.json') continue

    const destinationName = RELEASE_CONFIG_MAP.get(sourceName) || sourceName
    const sourcePath = path.join(sourceBinPath, sourceName)
    const destinationPath = path.join(userDataPath, destinationName)
    if (sourcePath === destinationPath) continue

    const stat = await fsPromises.stat(sourcePath)
    const managed = VERSION_MANAGED_ENTRIES.has(destinationName)
    const shouldCopy = (isNewVersion && managed) || !fs.existsSync(destinationPath)
    if (!shouldCopy) continue

    await replaceEntry(sourcePath, destinationPath, stat)
    copied.push(destinationName)
    logger.log(
      `[binReleaseSync] ${isNewVersion && managed ? '版本覆盖' : '补齐'}：${sourceName} → ${destinationName}`
    )
  }

  if (isNewVersion) {
    await fsPromises.writeFile(
      versionFilePath,
      JSON.stringify({ version: currentVersion }, null, 2),
      'utf8'
    )
  }

  return { updated: isNewVersion, previousVersion, currentVersion, copied }
}
