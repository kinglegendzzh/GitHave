import { createRouter, createWebHashHistory } from 'vue-router'

// 创建路由实例（使用动态导入实现懒加载）
const router = createRouter({
  history: createWebHashHistory(), // 使用 hash 模式
  routes: [
    { path: '/', redirect: '/start' },
    {
      path: '/onboarding',
      name: 'onboarding',
      meta: { title: '新手引导', titleKey: 'layout.menu.onboarding', standalone: true },
      component: () => import('../views3/OnboardingGuide.vue')
    },
    {
      path: '/start',
      name: 'start',
      meta: { title: '快速开始', titleKey: 'layout.menu.start' },
      component: () => import('../views3/QuickStart.vue')
    },
    {
      path: '/repo',
      name: 'repo',
      meta: { title: '仓库', titleKey: 'layout.menu.repo' },
      component: () => import('../views3/CodeRepoManagement.vue')
    },
    {
      // spec-007 final cutover：/model 直接 V2，移除 v1 fallback 路由
      path: '/model',
      name: 'model',
      meta: { title: '模型配置', titleKey: 'layout.menu.model' },
      component: () => import('../views3/ModelConfigV2.vue')
    },
    {
      path: '/agent',
      name: 'agent',
      meta: { title: '智能体配置', titleKey: 'layout.menu.agent' },
      component: () => import('../views3/AgentConfig.vue')
    },
    {
      path: '/agent-runtimes',
      name: 'agentRuntimes',
      meta: { title: 'Agent 运行环境', titleKey: 'layout.menu.agentRuntimes' },
      component: () => import('../views3/AgentRuntimeManager.vue')
    },
    {
      path: '/agent-flow',
      name: 'agentFlow',
      meta: { title: 'Agent 编排', titleKey: 'layout.menu.agentFlow' },
      redirect: { name: 'paperclip', query: { mode: 'canvas' } }
    },
    {
      path: '/paperclip',
      name: 'paperclip',
      meta: { title: 'Agent 工作台', bypassCoreServices: true },
      component: () => import('../views3/PaperclipWorkspaceHost.vue')
    },
    {
      path: '/module-graphs',
      name: 'moduleGraphs',
      meta: { title: '脉络感知', titleKey: 'layout.menu.moduleGraphs' },
      component: () => import('../views3/ModuleGraphs.vue'),
      props: (route) => ({
        repoPath: route.query.repoPath
      })
    },
    {
      path: '/diff/viewer',
      name: 'diffViewer',
      meta: { title: '代码审查', titleKey: 'layout.menu.diffViewer' },
      redirect: { name: 'commitsHistory' }
    },
    ...(import.meta.env.DEV
      ? [
          {
            path: '/diff/viewer/demo',
            name: 'diffViewerDemo',
            meta: { title: '代码审查预览', standalone: true },
            component: () => import('../views/DiffViewerDemo.vue')
          }
        ]
      : [
          {
            path: '/diff/viewer/demo',
            name: 'diffViewerDemo',
            redirect: { name: 'commitsHistory' }
          }
        ]),
    {
      path: '/sender',
      name: 'sender',
      meta: { title: '推送机器人（企微｜邮件）', titleKey: 'layout.menu.sender' },
      component: () => import('../views/MsgSender.vue')
    },
    {
      // spec-008 C8 cutover：/scan 默认 v2
      path: '/scan',
      name: 'scan',
      meta: { title: '上下文索引', titleKey: 'layout.menu.scan' },
      component: () => import('../views3/MemoryCardV2.vue')
    },
    {
      // /scan-v2 alias：直接进 v2 时显示 banner（提示这是 v2）
      path: '/scan-v2',
      name: 'scanV2',
      meta: { title: '上下文索引 v2' },
      component: () => import('../views3/MemoryCardV2.vue')
    },
    {
      // v1 回退（保留一个版本周期）
      path: '/scan-legacy',
      name: 'scanLegacy',
      meta: { title: '上下文索引（旧版）' },
      component: () => import('../views/MemoryCard.vue')
    },
    {
      path: '/search',
      name: 'search',
      meta: { title: '深度搜索', titleKey: 'layout.menu.search' },
      component: () => import('../views/DeepSearch.vue')
    },
    {
      path: '/report',
      name: 'report',
      meta: { title: '文件枢纽', titleKey: 'layout.menu.report' },
      component: () => import('../views/GitResearch.vue')
    },
    {
      path: '/finder/:localPath?',
      name: 'finder',
      meta: { title: '代码视窗', titleKey: 'layout.menu.finder' },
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
        titleKey: 'layout.menu.ide',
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
      // spec-002 final cutover：/space 直接 V2，移除 v1 fallback 路由
      path: '/space/:localPath?',
      name: 'space',
      meta: { title: '空间透镜', titleKey: 'layout.menu.space' },
      component: () => import('../views3/SpaceLensV2.vue'),
      props: (route) => ({
        localPath: route.params.localPath
      })
    },
    {
      path: '/commits/history',
      name: 'commitsHistory',
      meta: { title: '提交审查', titleKey: 'layout.menu.commitsHistory' },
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
