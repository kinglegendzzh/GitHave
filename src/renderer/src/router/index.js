import { createRouter, createWebHashHistory } from 'vue-router'

// 创建路由实例（使用动态导入实现懒加载）
const router = createRouter({
  history: createWebHashHistory(), // 使用 hash 模式
  routes: [
    { path: '/', redirect: '/start' },
    {
      path: '/onboarding',
      name: 'onboarding',
      meta: { title: '新手引导', standalone: true },
      component: () => import('../views3/OnboardingGuide.vue')
    },
    {
      path: '/start',
      name: 'start',
      meta: { title: '快速开始' },
      component: () => import('../views3/QuickStartTimeline.vue')
    },
    {
      path: '/repo',
      name: 'repo',
      meta: { title: '仓库' },
      component: () => import('../views3/CodeRepoManagement.vue')
    },
    {
      // spec-007 P1 cutover：/model 默认走 V2
      path: '/model',
      name: 'model',
      meta: { title: '模型配置' },
      component: () => import('../views3/ModelConfigV2.vue')
    },
    {
      // /model-v2 alias，与 /model 同；保留以便日后对照
      path: '/model-v2',
      name: 'modelV2',
      meta: { title: '模型配置 V2' },
      component: () => import('../views3/ModelConfigV2.vue')
    },
    {
      // 经典版兜底：V1 移到 /model-legacy，保留一个版本周期再决定是否删除
      path: '/model-legacy',
      name: 'modelLegacy',
      meta: { title: '模型配置 (Legacy)' },
      component: () => import('../views3/ModelConfig.vue')
    },
    {
      path: '/agent',
      name: 'agent',
      meta: { title: '智能体配置' },
      component: () => import('../views3/AgentConfig.vue')
    },
    {
      path: '/module-graphs',
      name: 'moduleGraphs',
      meta: { title: '脉络感知' },
      component: () => import('../views3/ModuleGraphs.vue'),
      props: (route) => ({
        repoPath: route.query.repoPath
      })
    },
    {
      path: '/diff/viewer',
      name: 'diffViewer',
      meta: { title: '代码审查' },
      component: () => import('../views3/DiffViewer.vue')
    },
    {
      path: '/diff/viewer/demo',
      name: 'diffViewerDemo',
      meta: { title: '代码审查详情' },
      component: () => import('../views/DiffViewerDemo.vue')
    },
    {
      path: '/sender',
      name: 'sender',
      meta: { title: '推送机器人（企微｜邮件）' },
      component: () => import('../views/MsgSender.vue')
    },
    {
      path: '/scan',
      name: 'scan',
      meta: { title: '上下文索引' },
      component: () => import('../views/MemoryCard.vue')
    },
    {
      path: '/search',
      name: 'search',
      meta: { title: '深度搜索' },
      component: () => import('../views/DeepSearch.vue')
    },
    {
      path: '/report',
      name: 'report',
      meta: { title: '文件枢纽' },
      component: () => import('../views/GitResearch.vue')
    },
    {
      path: '/finder/:localPath?',
      name: 'finder',
      meta: { title: '代码视窗' },
      component: () => import('../views3/FileBrowser.vue'),
      props: (route) => ({
        localPath: route.params.localPath,
        rootPath: route.query.rootPath,
        forceReplace: route.query.forceReplace,
        forceDeep: route.query.forceDeep
      })
    },
    {
      path: '/ide/:localPath?',
      name: 'ide',
      meta: {
        title: 'IDE',
        standalone: true
      },
      component: () => import('../views3/IDE.vue'),
      props: (route) => ({
        localPath: route.params.localPath,
        rootPath: route.query.rootPath,
        forceReplace: route.query.forceReplace,
        forceDeep: route.query.forceDeep
      })
    },
    {
      // spec-002 v2 C8 cutover：/space 默认走 v2
      path: '/space/:localPath?',
      name: 'space',
      meta: { title: '空间透镜' },
      component: () => import('../views3/SpaceLensV2.vue'),
      props: (route) => ({
        localPath: route.params.localPath
      })
    },
    {
      // /space-v2 alias，向后兼容旧链接
      path: '/space-v2/:localPath?',
      name: 'spaceV2',
      meta: { title: '空间透镜 V2' },
      component: () => import('../views3/SpaceLensV2.vue'),
      props: (route) => ({
        localPath: route.params.localPath
      })
    },
    {
      // C8：v1 移到 /space-legacy，保留一个版本周期再决定是否删除
      path: '/space-legacy/:localPath?',
      name: 'spaceLegacy',
      meta: { title: '空间透镜 (Legacy)' },
      component: () => import('../views3/SpaceLens.vue'),
      props: (route) => ({
        localPath: route.params.localPath
      })
    },
    {
      path: '/commits/history',
      name: 'commitsHistory',
      meta: { title: '提交审查' },
      component: () => import('../views3/CommitHistory.vue')
    },
    {
      path: '/term',
      name: 'term',
      meta: { title: '虚拟终端' },
      component: () => import('../components/VirtualTerminal.vue')
    },
    {
      path: '/ant-design-demo',
      name: 'antDesignDemo',
      meta: { title: 'Ant Design 组件演示' },
      component: () => import('../components/AntDesignDemo.vue')
    },
    {
      path: '/monaco-demo',
      name: 'monacoDemo',
      meta: { title: 'Monaco编辑器测试' },
      component: () => import('../views3/MonacoDemo.vue')
    }
  ]
})

export default router
