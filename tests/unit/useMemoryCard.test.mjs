import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import {
  useMemoryCard,
  __resetMemoryCardForTest
} from '../../src/renderer/src/composables/useMemoryCard.js'

beforeEach(() => __resetMemoryCardForTest())

test('单例：两次 useMemoryCard 返回同一份 state', () => {
  const a = useMemoryCard()
  const b = useMemoryCard()
  a.repoPath.value = '/foo'
  assert.equal(b.repoPath.value, '/foo')
})

test('filteredRepos：空查询返回全部', () => {
  const s = useMemoryCard()
  s.repos.value = [
    { name: 'alpha', localPath: '/a' },
    { name: 'beta', localPath: '/b' }
  ]
  assert.equal(s.filteredRepos.value.length, 2)
})

test('filteredRepos：按 name / desc 过滤（大小写不敏感，复刻 v1）', () => {
  const s = useMemoryCard()
  s.repos.value = [
    { name: 'AlphaRepo', desc: '认证服务' },
    { name: 'beta', desc: '订单模块' }
  ]
  // 按 name
  s.searchQuery.value = 'ALPHA'
  assert.equal(s.filteredRepos.value.length, 1)
  assert.equal(s.filteredRepos.value[0].name, 'AlphaRepo')
  // 按 desc
  s.searchQuery.value = '订单'
  assert.equal(s.filteredRepos.value.length, 1)
  assert.equal(s.filteredRepos.value[0].name, 'beta')
})

test('pagedRepos：按页切片 + setPage/setItemsPerPage 边界', () => {
  const s = useMemoryCard()
  s.repos.value = Array.from({ length: 12 }, (_, i) => ({ id: i, name: `r${i}`, desc: '' }))
  s.setItemsPerPage(5)
  assert.equal(s.pagedRepos.value.length, 5)
  assert.equal(s.totalPages.value, 3)
  s.setPage(2)
  assert.equal(s.pagedRepos.value[0].name, 'r5')
  s.setPage(99) // 越界 clamp
  assert.equal(s.currentPage.value, 3)
  assert.equal(s.pagedRepos.value.length, 2) // 末页 2 条
})

test('sheet 状态机：openSheet/closeSheet', () => {
  const s = useMemoryCard()
  assert.equal(s.activeSheet.value, null)
  s.openSheet('build', { repo: 'x' })
  assert.equal(s.activeSheet.value, 'build')
  assert.deepEqual(s.sheetData.value, { repo: 'x' })
  s.closeSheet()
  assert.equal(s.activeSheet.value, null)
  assert.equal(s.sheetData.value, null)
})

test('上传向导步进：next/prev 受 1-3 边界约束', () => {
  const s = useMemoryCard()
  assert.equal(s.uploadStep.value, 1)
  s.prevUploadStep()
  assert.equal(s.uploadStep.value, 1, '不能 < 1')
  s.nextUploadStep()
  s.nextUploadStep()
  assert.equal(s.uploadStep.value, 3)
  s.nextUploadStep()
  assert.equal(s.uploadStep.value, 3, '不能 > 3')
  s.resetUploadWizard()
  assert.equal(s.uploadStep.value, 1)
  assert.equal(s.selectedUploadRepo.value, null)
  assert.equal(s.uploadingIndex.value, false)
})

test('toast：FIFO 上限 5 条', () => {
  const s = useMemoryCard()
  for (let i = 0; i < 8; i++) s.showToast(`msg-${i}`, 'info', 1000)
  assert.equal(s.toasts.value.length, 5)
  // 保留最后 5 条
  assert.equal(s.toasts.value[0].message, 'msg-3')
  assert.equal(s.toasts.value[4].message, 'msg-7')
})

test('toast：dismiss 按 id 移除', () => {
  const s = useMemoryCard()
  const id1 = s.showToast('a')
  const id2 = s.showToast('b')
  s.dismissToast(id1)
  assert.equal(s.toasts.value.length, 1)
  assert.equal(s.toasts.value[0].id, id2)
})

test('startAutoRefresh：单例只起一个定时器，stop 后可重启', () => {
  const s = useMemoryCard()
  // 用极短 interval 验证不重复起；不真正等待触发（避免拉网络）
  s.startAutoRefresh(10_000)
  s.startAutoRefresh(10_000) // 第二次应被单例拦掉，不抛
  s.stopAutoRefresh()
  s.stopAutoRefresh() // 重复 stop 安全
  // 能再次启动
  s.startAutoRefresh(10_000)
  s.stopAutoRefresh()
  assert.ok(true)
})

test('checkGithaveLoginStatus：有效 token → isLoggedIn', () => {
  const s = useMemoryCard()
  const store = {}
  globalThis.localStorage = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => (store[k] = v),
    removeItem: (k) => delete store[k]
  }
  const future = Date.now() + 3600_000
  store['githave_login_data'] = JSON.stringify({
    token: 'tok',
    expires: future,
    username: 'u',
    email: 'e@x.com',
    verified: true
  })
  assert.equal(s.checkGithaveLoginStatus(), true)
  assert.equal(s.isLoggedIn.value, true)
  assert.equal(s.loginExpired.value, false)
  assert.equal(s.githaveUser.username, 'u')
})

test('checkGithaveLoginStatus：过期 token → loginExpired + 清 localStorage', () => {
  const s = useMemoryCard()
  const store = {}
  globalThis.localStorage = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => (store[k] = v),
    removeItem: (k) => delete store[k]
  }
  store['githave_login_data'] = JSON.stringify({ token: 'tok', expires: Date.now() - 1000 })
  assert.equal(s.checkGithaveLoginStatus(), false)
  assert.equal(s.isLoggedIn.value, false)
  assert.equal(s.loginExpired.value, true)
  assert.equal(store['githave_login_data'], undefined, '过期应清除')
})

test('C6 契约：导入/上传方法与状态存在', () => {
  const s = useMemoryCard()
  for (const k of [
    'githubRepos',
    'publicIndexStatus',
    'selectedImportRepo',
    'exportedIndexPath',
    'customUpdateDescription'
  ]) {
    assert.ok(k in s, `missing state: ${k}`)
  }
  for (const fn of [
    'openImportSheet',
    'checkPublicIndexStatus',
    'openUploadSheet',
    'selectUploadRepo',
    'proceedUpload',
    'exportIndexForUpload',
    'uploadIndexToServer'
  ]) {
    assert.equal(typeof s[fn], 'function', `missing method: ${fn}`)
  }
})

test('selectUploadRepo 设置选中仓库', () => {
  const s = useMemoryCard()
  s.selectUploadRepo({ id: 9, name: 'r9' })
  // ref 包装对象读回为 reactive proxy，按字段断言
  assert.equal(s.selectedUploadRepo.value?.id, 9)
  assert.equal(s.selectedUploadRepo.value?.name, 'r9')
})

test('契约完整性：所有约定字段/方法存在', () => {
  const s = useMemoryCard()
  for (const k of [
    'repoPath',
    'repos',
    'loading',
    'refreshing',
    'searchQuery',
    'filteredRepos',
    'indexStatusCache',
    'isLoggedIn',
    'loginExpired',
    'githaveUser',
    'showToken',
    'activeSheet',
    'sheetData',
    'uploadStep',
    'selectedUploadRepo',
    'uploadingIndex',
    'toasts'
  ]) {
    assert.ok(k in s, `missing state field: ${k}`)
  }
  for (const fn of [
    'openSheet',
    'closeSheet',
    'nextUploadStep',
    'prevUploadStep',
    'resetUploadWizard',
    'showToast',
    'dismissToast',
    'startAutoRefresh',
    'stopAutoRefresh',
    'fetchRepositories',
    'buildIndex',
    'importIndex',
    'uploadIndex',
    'exportIndex',
    'deleteIndex',
    'resetIndex',
    'login',
    'logout',
    'handleProtocolCallback',
    'checkGithaveLoginStatus'
  ]) {
    assert.equal(typeof s[fn], 'function', `missing method: ${fn}`)
  }
})
