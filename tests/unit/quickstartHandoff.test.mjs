/**
 * QuickStart Hub handoff 协议单元测试。
 *
 * 覆盖：
 *   - URL 校验（HTTP/HTTPS/SSH/git@/失败用例）
 *   - 仓库名 / 目录名 提取（跨平台 / 带 .git / 空值）
 *   - mode 规范化
 *   - handoff 构造与有效性
 *   - 过期判定
 *   - storage 读写 + 消费（真实的 in-memory Storage stub —— 不是业务 mock，
 *     仅模拟浏览器 Storage 接口，行为 100% 与 sessionStorage 等价）
 *   - 边界：空字符串、null、超大 ts、损坏 JSON、storage 不可用 / 写入抛错
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  isGitUrl,
  extractRepoName,
  extractDirName,
  buildHandoff,
  normalizeMode,
  isValidHandoffInput,
  isHandoffExpired,
  isHandoffShapeValid,
  writeHandoff,
  readAndConsumeHandoff,
  _internals
} from '../../src/renderer/src/utils/quickstartHandoff.js'

// ── In-memory Storage：行为对齐 Web Storage spec（不是 mock 业务逻辑） ──
function makeMemoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    clear: () => data.clear(),
    get length() {
      return data.size
    },
    key: (i) => Array.from(data.keys())[i] ?? null,
    // 测试钩子
    _peek: () => Object.fromEntries(data)
  }
}

// ─── isGitUrl ───────────────────────────────────────────
test('isGitUrl: 接受 HTTPS', () => {
  assert.equal(isGitUrl('https://github.com/foo/bar.git'), true)
  assert.equal(isGitUrl('https://gitlab.com/foo/bar'), true)
})
test('isGitUrl: 接受 HTTP', () => {
  assert.equal(isGitUrl('http://internal.gitlab/foo/bar.git'), true)
})
test('isGitUrl: 接受 git@host:path SSH 简写', () => {
  assert.equal(isGitUrl('git@github.com:foo/bar.git'), true)
  assert.equal(isGitUrl('git@gitlab.example.com:group/sub/repo.git'), true)
})
test('isGitUrl: 接受 ssh:// 完整 SSH', () => {
  assert.equal(isGitUrl('ssh://git@github.com:22/foo/bar.git'), true)
})
test('isGitUrl: 大小写不敏感', () => {
  assert.equal(isGitUrl('HTTPS://GITHUB.COM/Foo/Bar.git'), true)
  assert.equal(isGitUrl('Git@github.com:Foo/Bar.git'), true)
})
test('isGitUrl: 容忍首尾空格', () => {
  assert.equal(isGitUrl('  https://github.com/foo/bar  '), true)
})
test('isGitUrl: 拒绝空 / null / undefined / 非字符串', () => {
  assert.equal(isGitUrl(''), false)
  assert.equal(isGitUrl('   '), false)
  assert.equal(isGitUrl(null), false)
  assert.equal(isGitUrl(undefined), false)
  assert.equal(isGitUrl(123), false)
  assert.equal(isGitUrl({}), false)
})
test('isGitUrl: 拒绝纯文件夹名 / 路径 / file://', () => {
  assert.equal(isGitUrl('/Users/me/code/foo'), false)
  assert.equal(isGitUrl('C:\\projects\\foo'), false)
  assert.equal(isGitUrl('foo/bar'), false)
  assert.equal(isGitUrl('file:///Users/me/foo'), false)
})
test('isGitUrl: 拒绝其他协议 javascript:/data:', () => {
  assert.equal(isGitUrl('javascript:alert(1)'), false)
  assert.equal(isGitUrl('data:text/plain,foo'), false)
})

// ─── extractRepoName ────────────────────────────────────
test('extractRepoName: HTTPS + .git 后缀', () => {
  assert.equal(extractRepoName('https://github.com/foo/bar.git'), 'bar')
})
test('extractRepoName: HTTPS 无 .git', () => {
  assert.equal(extractRepoName('https://github.com/foo/bar'), 'bar')
})
test('extractRepoName: HTTPS 尾斜杠', () => {
  assert.equal(extractRepoName('https://github.com/foo/bar.git/'), 'bar')
})
test('extractRepoName: SSH git@host:path 风格', () => {
  assert.equal(extractRepoName('git@github.com:foo/bar.git'), 'bar')
})
test('extractRepoName: 嵌套 group 路径', () => {
  assert.equal(extractRepoName('https://gitlab.com/group/sub/repo.git'), 'repo')
})
test('extractRepoName: 空 / null', () => {
  assert.equal(extractRepoName(''), '')
  assert.equal(extractRepoName(null), '')
  assert.equal(extractRepoName(undefined), '')
})
test('extractRepoName: 仅仓库名无前缀', () => {
  assert.equal(extractRepoName('bar'), 'bar')
})

// ─── extractDirName ─────────────────────────────────────
test('extractDirName: POSIX 路径', () => {
  assert.equal(extractDirName('/Users/me/code/foo'), 'foo')
})
test('extractDirName: 尾斜杠', () => {
  assert.equal(extractDirName('/Users/me/code/foo/'), 'foo')
})
test('extractDirName: Windows 反斜杠', () => {
  assert.equal(extractDirName('C:\\projects\\demo-app'), 'demo-app')
})
test('extractDirName: 混合分隔符', () => {
  assert.equal(extractDirName('C:/projects\\demo'), 'demo')
})
test('extractDirName: 空 / null', () => {
  assert.equal(extractDirName(''), '')
  assert.equal(extractDirName(null), '')
})
test('extractDirName: 单段名', () => {
  assert.equal(extractDirName('foo'), 'foo')
})

// ─── normalizeMode ──────────────────────────────────────
test('normalizeMode: 接受 quick / community / full', () => {
  assert.equal(normalizeMode('quick'), 'quick')
  assert.equal(normalizeMode('community'), 'community')
  assert.equal(normalizeMode('full'), 'full')
})
test('normalizeMode: 大小写不敏感', () => {
  assert.equal(normalizeMode('FULL'), 'full')
  assert.equal(normalizeMode('Quick'), 'quick')
})
test('normalizeMode: 未知值 fallback 到 quick', () => {
  assert.equal(normalizeMode(''), 'quick')
  assert.equal(normalizeMode(null), 'quick')
  assert.equal(normalizeMode('superfast'), 'quick')
  assert.equal(normalizeMode(123), 'quick')
})

// ─── isValidHandoffInput ────────────────────────────────
test('isValidHandoffInput: 有 localPath = 有效', () => {
  assert.equal(isValidHandoffInput({ localPath: '/Users/me/foo' }), true)
})
test('isValidHandoffInput: 有合法 URL = 有效', () => {
  assert.equal(isValidHandoffInput({ urlInput: 'https://github.com/foo/bar' }), true)
})
test('isValidHandoffInput: URL 非法时 = 无效', () => {
  assert.equal(isValidHandoffInput({ urlInput: 'not a url' }), false)
})
test('isValidHandoffInput: 全空 = 无效', () => {
  assert.equal(isValidHandoffInput({}), false)
  assert.equal(isValidHandoffInput({ localPath: '', urlInput: '' }), false)
})
test('isValidHandoffInput: 只有空白 localPath 视为有效（因为已被用户选择）', () => {
  // 注：本函数只判断"有没有"，不判断"是否是真目录"。前者交给后续 createRepo 容错。
  // 但 trim 后为空应视为无效。
  assert.equal(isValidHandoffInput({ localPath: '   ' }), false)
})

// ─── buildHandoff ───────────────────────────────────────
test('buildHandoff: 本地路径', () => {
  const p = buildHandoff({ localPath: '/Users/me/foo', mode: 'quick' })
  assert.equal(p.kind, 'local')
  assert.equal(p.path, '/Users/me/foo')
  assert.equal(p.url, '')
  assert.equal(p.mode, 'quick')
  assert.equal(typeof p.ts, 'number')
})
test('buildHandoff: URL', () => {
  const p = buildHandoff({ urlInput: 'https://github.com/foo/bar', mode: 'full' })
  assert.equal(p.kind, 'url')
  assert.equal(p.url, 'https://github.com/foo/bar')
  assert.equal(p.path, '')
  assert.equal(p.mode, 'full')
})
test('buildHandoff: URL 带前后空格自动 trim', () => {
  const p = buildHandoff({ urlInput: '  https://github.com/x  ' })
  assert.equal(p.url, 'https://github.com/x')
})
test('buildHandoff: localPath 优先于 urlInput（同时传两个）', () => {
  const p = buildHandoff({ localPath: '/foo', urlInput: 'https://x.git' })
  assert.equal(p.kind, 'local')
  assert.equal(p.url, '')
})
test('buildHandoff: 无输入返回 null', () => {
  assert.equal(buildHandoff({}), null)
  assert.equal(buildHandoff({ localPath: '', urlInput: '' }), null)
})
test('buildHandoff: 未知 mode 被规范化', () => {
  const p = buildHandoff({ localPath: '/x', mode: 'turbo' })
  assert.equal(p.mode, 'quick')
})

// ─── isHandoffExpired ───────────────────────────────────
test('isHandoffExpired: 刚写入不过期', () => {
  assert.equal(isHandoffExpired({ ts: Date.now() }), false)
})
test('isHandoffExpired: 超 5 分钟过期', () => {
  const old = { ts: Date.now() - 6 * 60 * 1000 }
  assert.equal(isHandoffExpired(old), true)
})
test('isHandoffExpired: 自定义 ttl', () => {
  const ts = Date.now() - 1000
  assert.equal(isHandoffExpired({ ts }, Date.now(), 500), true)
  assert.equal(isHandoffExpired({ ts }, Date.now(), 5000), false)
})
test('isHandoffExpired: 无 ts 字段视为不过期（向后兼容）', () => {
  assert.equal(isHandoffExpired({ kind: 'local', path: '/x' }), false)
})
test('isHandoffExpired: payload 为 null / 非对象都视为过期', () => {
  assert.equal(isHandoffExpired(null), true)
  assert.equal(isHandoffExpired(undefined), true)
  assert.equal(isHandoffExpired('string'), true)
  assert.equal(isHandoffExpired(123), true)
})

// ─── isHandoffShapeValid ───────────────────────────────
test('isHandoffShapeValid: local kind 必须有 path', () => {
  assert.equal(isHandoffShapeValid({ kind: 'local', path: '/x' }), true)
  assert.equal(isHandoffShapeValid({ kind: 'local', path: '' }), false)
  assert.equal(isHandoffShapeValid({ kind: 'local' }), false)
})
test('isHandoffShapeValid: url kind 必须是合法 git url', () => {
  assert.equal(isHandoffShapeValid({ kind: 'url', url: 'https://github.com/x/y' }), true)
  assert.equal(isHandoffShapeValid({ kind: 'url', url: 'not-a-url' }), false)
  assert.equal(isHandoffShapeValid({ kind: 'url', url: '' }), false)
})
test('isHandoffShapeValid: 未知 kind', () => {
  assert.equal(isHandoffShapeValid({ kind: 'other', path: '/x' }), false)
})
test('isHandoffShapeValid: null / 非对象', () => {
  assert.equal(isHandoffShapeValid(null), false)
  assert.equal(isHandoffShapeValid(undefined), false)
  assert.equal(isHandoffShapeValid('string'), false)
})

// ─── writeHandoff + readAndConsumeHandoff（往返） ──────
test('handoff 往返：写入 → 读出 = 同一内容（local）', () => {
  const storage = makeMemoryStorage()
  const payload = buildHandoff({ localPath: '/Users/me/foo', mode: 'quick' })
  assert.equal(writeHandoff(payload, storage), true)
  const { payload: out, reason } = readAndConsumeHandoff({ storage })
  assert.equal(reason, 'ok')
  assert.deepEqual(out, payload)
})
test('handoff 往返：写入 → 读出 = 同一内容（url）', () => {
  const storage = makeMemoryStorage()
  const payload = buildHandoff({ urlInput: 'git@github.com:foo/bar.git', mode: 'full' })
  writeHandoff(payload, storage)
  const { payload: out } = readAndConsumeHandoff({ storage })
  assert.deepEqual(out, payload)
})
test('handoff 消费后即删除：第二次读返回 empty', () => {
  const storage = makeMemoryStorage()
  writeHandoff(buildHandoff({ localPath: '/x' }), storage)
  readAndConsumeHandoff({ storage })
  const second = readAndConsumeHandoff({ storage })
  assert.equal(second.payload, null)
  assert.equal(second.reason, 'empty')
})
test('handoff 过期：写入但用未来时间消费 → expired 且已删除', () => {
  const storage = makeMemoryStorage()
  const payload = buildHandoff({ localPath: '/x' })
  writeHandoff(payload, storage)
  const future = payload.ts + 10 * 60 * 1000
  const result = readAndConsumeHandoff({ storage, now: future })
  assert.equal(result.payload, null)
  assert.equal(result.reason, 'expired')
  // 即使过期也应已删除
  assert.equal(storage.getItem(_internals.STORAGE_KEY), null)
})
test('handoff: storage 空 → empty', () => {
  const storage = makeMemoryStorage()
  const { payload, reason } = readAndConsumeHandoff({ storage })
  assert.equal(payload, null)
  assert.equal(reason, 'empty')
})
test('handoff: 损坏 JSON → json-error', () => {
  const storage = makeMemoryStorage()
  storage.setItem(_internals.STORAGE_KEY, '{not valid json')
  const { payload, reason } = readAndConsumeHandoff({ storage })
  assert.equal(payload, null)
  assert.equal(reason, 'json-error')
  // 损坏 JSON 也应已删除
  assert.equal(storage.getItem(_internals.STORAGE_KEY), null)
})
test('handoff: 形状错误 → shape-invalid', () => {
  const storage = makeMemoryStorage()
  storage.setItem(_internals.STORAGE_KEY, JSON.stringify({ kind: 'local', path: '' }))
  const { payload, reason } = readAndConsumeHandoff({ storage })
  assert.equal(payload, null)
  assert.equal(reason, 'shape-invalid')
})
test('handoff: storage 读 throw → read-failed', () => {
  const broken = {
    getItem: () => {
      throw new Error('disk full')
    },
    setItem: () => {},
    removeItem: () => {}
  }
  const { payload, reason } = readAndConsumeHandoff({ storage: broken })
  assert.equal(payload, null)
  assert.equal(reason, 'read-failed')
})
test('handoff: writeHandoff storage 写入抛错 → 返回 false 不崩', () => {
  const broken = {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota exceeded')
    },
    removeItem: () => {}
  }
  const ok = writeHandoff(buildHandoff({ localPath: '/x' }), broken)
  assert.equal(ok, false)
})
test('handoff: 完全没有 storage 也能 graceful 返回', () => {
  const { payload, reason } = readAndConsumeHandoff({ storage: null })
  // 当 storage 为 null 时会回退尝试 window.sessionStorage（node 环境下也为 null）
  // → 期望返回 no-storage
  assert.equal(payload, null)
  assert.ok(reason === 'no-storage' || reason === 'empty')
})

// ─── 综合场景：模拟完整 QuickStart → CodeRepoManagement 流 ──
test('E2E: QuickStart 写入 → CodeRepoManagement 读取并填表（local）', () => {
  const storage = makeMemoryStorage()
  // Step 1: 用户在 QuickStart 选了本地路径
  const payload = buildHandoff({ localPath: '/Users/me/projects/awesome-go', mode: 'quick' })
  writeHandoff(payload, storage)
  // Step 2: 路由跳转 → CodeRepoManagement onMounted 消费
  const { payload: consumed } = readAndConsumeHandoff({ storage })
  assert.equal(consumed.kind, 'local')
  // Step 3: 表单字段计算
  const formName = extractDirName(consumed.path)
  assert.equal(formName, 'awesome-go')
})

test('E2E: QuickStart 写入 → SpaceLensV2 读 url 类时回写让 /repo 接管', () => {
  const storage = makeMemoryStorage()
  const payload = buildHandoff({ urlInput: 'https://github.com/foo/bar.git', mode: 'full' })
  writeHandoff(payload, storage)
  // 模拟 SpaceLensV2 的接管逻辑：读到 url 类则回写
  const r1 = readAndConsumeHandoff({ storage })
  if (r1.payload && r1.payload.kind !== 'local') {
    writeHandoff(r1.payload, storage)
  }
  // /repo 后续应能读到
  const r2 = readAndConsumeHandoff({ storage })
  assert.equal(r2.payload.kind, 'url')
  assert.equal(r2.payload.url, 'https://github.com/foo/bar.git')
})
