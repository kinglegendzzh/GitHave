import crypto from 'node:crypto'
import path from 'node:path'
import { execFile as defaultExecFile } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'

import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'

const MAX_OUTPUT_BYTES = 64 * 1024
const PROFILES = Object.freeze({
  codex: Object.freeze({ argv: Object.freeze(['login', 'status']), parser: 'codex-login-v2' }),
  claude: Object.freeze({ argv: Object.freeze(['auth', 'status']), parser: 'claude-auth-v1' }),
  opencode: Object.freeze({ argv: Object.freeze(['auth', 'list']), parser: 'opencode-auth-v1' })
})

export class AgentCliAuthenticationProbeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentCliAuthenticationProbeError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentCliAuthenticationProbeError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('AGENT_AUTH_PROBE_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('AGENT_AUTH_PROBE_INVALID', `${label} has unknown or missing fields`)
  }
}

function stripAnsi(value) {
  return stripVTControlCharacters(value)
}

function authenticated(toolId, profile, output) {
  if (toolId === 'codex') {
    const status = output.trim()
    return (
      /^Logged in(?: using ChatGPT)?$/iu.test(status) ||
      /^Logged in using an API key(?: - [a-z0-9._*…-]{1,256})?$/iu.test(status)
    )
  }
  if (toolId === 'opencode') return /\b[1-9]\d*\s+credentials?\b/iu.test(output)
  if (toolId === 'claude') {
    try {
      const parsed = JSON.parse(output.trim())
      return isPlainObject(parsed) && parsed.loggedIn === true
    } catch {
      return false
    }
  }
  return false
}

function runExecFile(execFileImpl, executablePath, argv, env) {
  return new Promise((resolve) => {
    execFileImpl(
      executablePath,
      argv,
      {
        encoding: 'utf8',
        env,
        maxBuffer: MAX_OUTPUT_BYTES,
        shell: false,
        timeout: 8_000,
        windowsHide: true
      },
      (error, stdout = '', stderr = '') => {
        resolve({
          exitCode: Number.isInteger(error?.code) ? error.code : error ? 1 : 0,
          signal: typeof error?.signal === 'string' ? error.signal : null,
          stdout: typeof stdout === 'string' ? stdout : '',
          stderr: typeof stderr === 'string' ? stderr : ''
        })
      }
    )
  })
}

export function createAgentCliAuthenticationProbe({
  execFileImpl = defaultExecFile,
  environment = process.env,
  platform = process.platform
} = {}) {
  if (
    typeof execFileImpl !== 'function' ||
    environment === null ||
    typeof environment !== 'object' ||
    Array.isArray(environment) ||
    !['darwin', 'win32'].includes(platform)
  ) {
    fail('AGENT_AUTH_PROBE_INVALID', 'Authentication probe dependencies are invalid')
  }
  const platformPath = platform === 'win32' ? path.win32 : path.posix
  const home =
    platform === 'win32' ? (environment.USERPROFILE ?? environment.HOME) : environment.HOME
  if (typeof home !== 'string' || !platformPath.isAbsolute(home)) {
    fail('AGENT_AUTH_PROBE_INVALID', 'Authentication probe HOME is invalid')
  }
  const env = Object.freeze({
    DISABLE_AUTOUPDATER: '1',
    HOME: home,
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    NO_COLOR: '1',
    ...(platform === 'win32'
      ? {
          APPDATA: environment.APPDATA ?? platformPath.join(home, 'AppData', 'Roaming'),
          LOCALAPPDATA: environment.LOCALAPPDATA ?? platformPath.join(home, 'AppData', 'Local'),
          PATH: environment.SystemRoot ? `${environment.SystemRoot}\\System32` : '',
          SystemRoot: environment.SystemRoot ?? '',
          USERPROFILE: home
        }
      : { PATH: '/usr/bin:/bin' }),
    ...(platform === 'darwin' && typeof environment.XDG_CONFIG_HOME === 'string'
      ? { XDG_CONFIG_HOME: environment.XDG_CONFIG_HOME }
      : {}),
    ...(platform === 'darwin' && typeof environment.XDG_DATA_HOME === 'string'
      ? { XDG_DATA_HOME: environment.XDG_DATA_HOME }
      : {})
  })

  async function inspect(input) {
    exactKeys(input, ['toolId', 'executablePath'], 'authentication probe input')
    const profile = PROFILES[input.toolId]
    if (profile === undefined) {
      return frozenClone({
        status: 'required',
        evidenceDigest: null,
        reason: 'guided_setup_required'
      })
    }
    if (
      typeof input.executablePath !== 'string' ||
      !platformPath.isAbsolute(input.executablePath)
    ) {
      fail('AGENT_AUTH_PROBE_INVALID', 'Authentication probe executable is invalid')
    }
    const result = await runExecFile(execFileImpl, input.executablePath, [...profile.argv], env)
    const output = stripAnsi(`${result.stdout}${result.stderr}`)
    if (
      result.exitCode !== 0 ||
      result.signal !== null ||
      !authenticated(input.toolId, profile, output)
    ) {
      return frozenClone({
        status: 'required',
        evidenceDigest: null,
        reason: 'authentication_required'
      })
    }
    const outputDigest = crypto.createHash('sha256').update(output).digest('hex')
    const evidenceDigest = crypto
      .createHash('sha256')
      .update(`${input.toolId}:${profile.parser}:${outputDigest}`)
      .digest('hex')
    return frozenClone({ status: 'authenticated', evidenceDigest, reason: null })
  }

  return Object.freeze({ inspect })
}
