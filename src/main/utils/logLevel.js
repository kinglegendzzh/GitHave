/**
 * 日志等级解析与服务名归一化 —— 主进程子进程日志转发链路的纯函数核心。
 *
 * 之所以独立出文件：
 *   1) src/main/index.js 是 5000+ 行单体，里面 inline 的话纯函数没法独立测；
 *   2) Go 子进程（fm/bot/app）的 stdio 用 zap/logrus/标准 log，
 *      INFO 也写 stderr 是常态，按 stream 死板分级会大量误报红色 ERROR；
 *   3) 前端 LogConsole 的 chip 过滤需要稳定的 service key 映射。
 *
 * 调用方：
 *   - spawnAndTrack 的 stdout/stderr 处理
 *   - sendServiceLogToFrontend
 *   - start-child-process-log handler 中事后挂载的 stdio
 *   - flushLogQueue / logMessage 的 winston-log 转发
 *
 * 这是 CommonJS 模块（主进程入口仍是 CJS），测试通过 createRequire 加载。
 */

/**
 * 从日志正文解析等级。
 *
 * 适配场景：
 *   - Go zap/logrus 风格：`level=error`、`"level":"error"`、`[ERROR]`
 *   - 行首关键字：`ERROR xxx`、`WARN xxx`、`DEBUG xxx`
 *   - 中文：`错误`、`警告`、`致命`、`崩溃`
 * 当无法判定时返回 defaultLevel（通常 stdout→info，stderr→info；
 * 注意 Go 程序经常把 INFO 也写 stderr，所以 stderr 不强行视为 error）。
 *
 * @param {string} message 日志正文（已 trim 更佳，但内部也会安全处理）
 * @param {'info'|'warn'|'error'|'debug'|'success'} [defaultLevel='info']
 * @returns {'info'|'warn'|'error'|'debug'|'success'}
 */
function parseLogLevel(message, defaultLevel = 'info') {
  if (!message) return defaultLevel
  const s = String(message)
  // ERROR / FATAL / PANIC
  if (
    /\[(ERROR|ERR|FATAL|PANIC)\]/i.test(s) ||
    /(?:^|[\s|"'])(?:level|lvl)[="':\s]+(?:error|err|fatal|panic)/i.test(s) ||
    /(?:^|[\s|])(?:ERROR|ERR|FATAL|PANIC)\b/i.test(s) ||
    /错误|致命|崩溃/.test(s)
  )
    return 'error'
  // WARN
  if (
    /\[(WARN|WARNING)\]/i.test(s) ||
    /(?:^|[\s|"'])(?:level|lvl)[="':\s]+(?:warn|warning)/i.test(s) ||
    /(?:^|[\s|])(?:WARN|WARNING)\b/i.test(s) ||
    /警告/.test(s)
  )
    return 'warn'
  // DEBUG / TRACE
  if (
    /\[(DEBUG|TRACE)\]/i.test(s) ||
    /(?:^|[\s|"'])(?:level|lvl)[="':\s]+(?:debug|trace)/i.test(s) ||
    /(?:^|[\s|])(?:DEBUG|TRACE)\b/i.test(s)
  )
    return 'debug'
  // INFO / SUCCESS
  if (
    /\[(INFO|INFORMATION|OK|SUCCESS)\]/i.test(s) ||
    /(?:^|[\s|"'])(?:level|lvl)[="':\s]+(?:info|success)/i.test(s) ||
    /(?:^|[\s|])(?:INFO|SUCCESS)\b/i.test(s)
  )
    return 'info'
  return defaultLevel
}

/**
 * 把内部子进程 tag 归一化为前端友好的服务名。
 *
 *   fm_http  → 'fm'
 *   fm       → 'fm'
 *   bot      → 'botgo'
 *   botgo    → 'botgo'
 *   app      → 'electron-core'（Electron 内嵌的 app 二进制）
 *   ''       → 'system'（兜底）
 *
 * 主进程自身的 winston 日志由调用方直接传 'electron'（不走本函数）。
 *
 * @param {string} tag
 * @returns {string}
 */
function normalizeServiceTag(tag) {
  if (!tag) return 'system'
  const t = String(tag).toLowerCase()
  if (t.startsWith('fm')) return 'fm'
  if (t.startsWith('bot')) return 'botgo'
  if (t === 'app') return 'electron-core'
  return tag
}

/**
 * winston logger 支持的等级仅 error / warn / info / debug，
 * 把 success 等扩展等级映射到最接近的 winston 等级。
 *
 * @param {string} level
 * @returns {'error'|'warn'|'info'|'debug'}
 */
function toWinstonLevel(level) {
  return level === 'debug' || level === 'warn' || level === 'error' ? level : 'info'
}

module.exports = { parseLogLevel, normalizeServiceTag, toWinstonLevel }
