async function checkAndStartService({ healthCheck, getConfig, start, name }) {
  try {
    const health = await healthCheck()
    if (health?.healthy === true) return true
    if (health?.state === '正在停止') return false
    const { configPath } = await getConfig()
    if (!configPath) {
      console.warn('[' + name + '] 未找到服务配置。')
      return false
    }
    const result = await start(configPath)
    if (result?.started && result.ok) return true
    console.warn('[' + name + '] 服务未就绪。', result?.code)
  } catch (error) {
    console.warn('[' + name + '] 初始化失败。', error?.code)
  }
  return false
}

export async function initializeApp({
  electron = window.electron,
  restoreToken,
  loadEngineConfig
} = {}) {
  if (!electron) return
  try {
    await restoreToken?.()
  } catch (error) {
    console.warn('[App] 登录状态恢复失败。', error?.code)
  }

  const core = checkAndStartService({
    healthCheck: electron.checkAppHealth,
    getConfig: electron.sysConfig,
    start: electron.startApp,
    name: 'CoreService'
  })
  const index = checkAndStartService({
    healthCheck: electron.checkFmHttpHealth,
    getConfig: electron.fmConfig,
    start: electron.startFmHttp,
    name: 'FmHttpService'
  })

  if (await index) {
    try {
      await loadEngineConfig?.()
    } catch (error) {
      console.warn('[App] 索引配置读取失败。', error?.code)
    }
  }
  await core
}
