import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const mainSource = fs.readFileSync(path.join(repositoryRoot, 'src/main/index.js'), 'utf8')

test('main logger keeps one terminal transport and one renderer broadcast path', () => {
  assert.doesNotMatch(
    mainSource,
    /new\s+transports\.Console\s*\(/,
    'console monkey patch already prints to terminal; Winston must not print the same entry again'
  )

  assert.equal(
    (mainSource.match(/sender\.send\(['"]winston-log['"]/g) ?? []).length,
    1,
    'each main-process entry must be broadcast to renderer listeners exactly once'
  )

  assert.doesNotMatch(
    mainSource,
    /模拟错误信息，用于测试日志输出/,
    'production startup must not emit a fake error'
  )
})
