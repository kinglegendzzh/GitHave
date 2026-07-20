import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeConfig, sanitizeFmConfig } from '../../scripts/prepare-release-configs.mjs'

test('release config 清空凭据和用户仓库，同时保留功能配置', () => {
  const result = sanitizeConfig({
    api_token: 'secret',
    api_url: 'https://api.example.com',
    key: 'private',
    webhook_url: 'https://hook.example.com/private',
    custom: { coder: { api: 'secret', model: 'model-a' } },
    repos: [{ Name: 'private' }],
    repos_daily: [{ RepoURL: 'https://private.example.com' }],
    context_window: 128000
  })

  assert.equal(result.api_token, '')
  assert.equal(result.key, '')
  assert.equal(result.webhook_url, '')
  assert.equal(result.custom.coder.api, '')
  assert.equal(result.custom.coder.model, 'model-a')
  assert.equal(result.api_url, 'https://api.example.com')
  assert.deepEqual(result.repos, [])
  assert.deepEqual(result.repos_daily, [])
  assert.equal(result.context_window, 128000)
})

test('release fm config 递归清空模型 API 凭据并补齐向量引擎配置', () => {
  const result = sanitizeFmConfig({
    default_cloud_model: { api: 'secret', url: 'https://api.example.com' },
    model_configs: [{ cloud_model: { api: 'nested-secret', model: 'model-b' } }],
    db_writer_queue_size: 128
  })

  assert.equal(result.default_cloud_model.api, '')
  assert.equal(result.default_cloud_model.url, 'https://api.example.com')
  assert.equal(result.model_configs[0].cloud_model.api, '')
  assert.equal(result.model_configs[0].cloud_model.model, 'model-b')
  assert.equal(result.zvec_config.engine, 'faiss')
  assert.equal(result.db_writer_queue_size, 128)
})
