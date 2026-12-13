const PLATFORM_IDS = Object.freeze(['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64'])
const PLATFORM_ID_SET = new Set(PLATFORM_IDS)

export class AgentToolchainPlatformError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentToolchainPlatformError'
    this.code = code
  }
}

export function resolveAgentToolchainPlatformId({
  platform = process.platform,
  arch = process.arch
} = {}) {
  const platformId = `${platform}-${arch}`
  if (!PLATFORM_ID_SET.has(platformId)) {
    throw new AgentToolchainPlatformError(
      'TOOLCHAIN_UNSUPPORTED_PLATFORM',
      'Agent toolchains support macOS and Windows on arm64 or x64'
    )
  }
  return platformId
}

export function isAgentToolchainPlatformId(value) {
  return PLATFORM_ID_SET.has(value)
}

export const AGENT_TOOLCHAIN_PLATFORM_IDS = PLATFORM_IDS
