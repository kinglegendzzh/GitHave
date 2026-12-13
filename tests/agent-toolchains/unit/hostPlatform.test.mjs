import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_TOOLCHAIN_PLATFORM_IDS,
  isAgentToolchainPlatformId,
  resolveAgentToolchainPlatformId
} from '../../../src/main/agentToolchains/hostPlatform.js'

test('maps the closed macOS and Windows architecture matrix and rejects unsupported hosts', () => {
  assert.deepEqual(AGENT_TOOLCHAIN_PLATFORM_IDS, [
    'darwin-arm64',
    'darwin-x64',
    'win32-arm64',
    'win32-x64'
  ])
  for (const platformId of AGENT_TOOLCHAIN_PLATFORM_IDS) {
    const separator = platformId.indexOf('-')
    assert.equal(
      resolveAgentToolchainPlatformId({
        platform: platformId.slice(0, separator),
        arch: platformId.slice(separator + 1)
      }),
      platformId
    )
    assert.equal(isAgentToolchainPlatformId(platformId), true)
  }
  assert.throws(
    () => resolveAgentToolchainPlatformId({ platform: 'linux', arch: 'x64' }),
    (error) => error?.code === 'TOOLCHAIN_UNSUPPORTED_PLATFORM'
  )
})
