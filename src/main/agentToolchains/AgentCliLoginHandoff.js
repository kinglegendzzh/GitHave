import fs from 'node:fs'
import path from 'node:path'

import { frozenClone, isPlainObject } from './durableJson.js'

const PROFILES = Object.freeze({
  codex: Object.freeze(['login']),
  claude: Object.freeze(['auth', 'login']),
  opencode: Object.freeze(['auth', 'login']),
  pi: Object.freeze([])
})

export class AgentCliLoginHandoffError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentCliLoginHandoffError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentCliLoginHandoffError(code, message)
}

function requireDirectory(directoryPath) {
  if (typeof directoryPath !== 'string' || !path.isAbsolute(directoryPath)) {
    fail('AGENT_LOGIN_HANDOFF_INVALID', 'Login handoff root is invalid')
  }
  fs.mkdirSync(directoryPath, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(directoryPath)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('AGENT_LOGIN_HANDOFF_INVALID', 'Login handoff root is unsafe')
  }
  return fs.realpathSync(directoryPath)
}

function requireExecutable(executablePath) {
  if (typeof executablePath !== 'string' || !path.isAbsolute(executablePath)) {
    fail('AGENT_LOGIN_HANDOFF_INVALID', 'Login executable is invalid')
  }
  const stat = fs.lstatSync(executablePath)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail('AGENT_LOGIN_HANDOFF_INVALID', 'Login executable is unsafe')
  }
  return fs.realpathSync(executablePath)
}

function quoteZsh(value) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function writeMacCommand(root, toolId, executablePath, argv) {
  const destination = path.join(root, `${toolId}-login.command`)
  const temporary = path.join(root, `.${toolId}-login-${process.pid}.tmp`)
  const body = [
    '#!/bin/zsh',
    'set -eu',
    'export DISABLE_AUTOUPDATER=1',
    `exec ${[executablePath, ...argv].map(quoteZsh).join(' ')}`,
    ''
  ].join('\n')
  const descriptor = fs.openSync(temporary, 'wx', 0o700)
  try {
    fs.writeFileSync(descriptor, body, 'utf8')
    fs.fsyncSync(descriptor)
  } finally {
    fs.closeSync(descriptor)
  }
  fs.renameSync(temporary, destination)
  fs.chmodSync(destination, 0o700)
  return destination
}

export function createAgentCliLoginHandoff({
  handoffRoot,
  platform = process.platform,
  openPath
} = {}) {
  if (!['darwin', 'win32'].includes(platform) || typeof openPath !== 'function') {
    fail('AGENT_LOGIN_HANDOFF_INVALID', 'Login handoff dependencies are invalid')
  }
  const canonicalRoot = requireDirectory(handoffRoot)

  async function launch(input) {
    if (
      !isPlainObject(input) ||
      Object.keys(input).sort().join('\0') !== 'executablePath\0toolId'
    ) {
      fail('AGENT_LOGIN_HANDOFF_INVALID', 'Login handoff input is invalid')
    }
    const argv = PROFILES[input.toolId]
    if (argv === undefined) fail('AGENT_LOGIN_UNSUPPORTED', 'This tool has no guided login')
    const executablePath = requireExecutable(input.executablePath)
    const target =
      platform === 'darwin'
        ? writeMacCommand(canonicalRoot, input.toolId, executablePath, argv)
        : executablePath
    const errorMessage = await openPath(target)
    if (typeof errorMessage !== 'string' || errorMessage.length > 0) {
      fail('AGENT_LOGIN_HANDOFF_FAILED', 'The system login terminal could not be opened')
    }
    return frozenClone({
      state: 'login_started',
      toolId: input.toolId,
      mode: platform === 'darwin' ? 'fixed_command' : 'interactive_cli'
    })
  }

  return Object.freeze({ launch })
}
