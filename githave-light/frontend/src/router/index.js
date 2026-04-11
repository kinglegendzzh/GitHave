import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/start' },
    {
      path: '/start',
      name: 'start',
      meta: { title: '快速开始' },
      component: () => import('../views/QuickStart.vue'),
    },
    {
      path: '/repo',
      name: 'repo',
      meta: { title: '仓库' },
      component: () => import('../views/RepoManagement.vue'),
    },
    {
      path: '/model',
      name: 'model',
      meta: { title: '模型配置' },
      component: () => import('../views/ModelConfig.vue'),
    },
    {
      path: '/agent',
      name: 'agent',
      meta: { title: '智能体配置' },
      component: () => import('../views/AgentConfig.vue'),
    },
    {
      path: '/scan',
      name: 'scan',
      meta: { title: '上下文索引' },
      component: () => import('../views/MemoryCard.vue'),
    },
    {
      path: '/search',
      name: 'search',
      meta: { title: '深度搜索' },
      component: () => import('../views/DeepSearch.vue'),
    },
    {
      path: '/module-graphs',
      name: 'moduleGraphs',
      meta: { title: '脉络感知' },
      component: () => import('../views/ModuleGraphs.vue'),
      props: (route) => ({ repoPath: route.query.repoPath }),
    },
    {
      path: '/commits/history',
      name: 'commitsHistory',
      meta: { title: '提交审查' },
      component: () => import('../views/CommitHistory.vue'),
    },
    {
      path: '/diff/viewer',
      name: 'diffViewer',
      meta: { title: '代码审查' },
      component: () => import('../views/DiffViewer.vue'),
    },
    {
      path: '/finder/:localPath?',
      name: 'finder',
      meta: { title: '代码视窗' },
      component: () => import('../views/FileBrowser.vue'),
      props: (route) => ({
        localPath: route.params.localPath,
        rootPath: route.query.rootPath,
      }),
    },
    {
      path: '/report',
      name: 'report',
      meta: { title: '文件枢纽' },
      component: () => import('../views/GitResearch.vue'),
    },
    {
      path: '/sender',
      name: 'sender',
      meta: { title: '推送机器人' },
      component: () => import('../views/MsgSender.vue'),
    },
    {
      path: '/term',
      name: 'term',
      meta: { title: '终端' },
      component: () => import('../views/TerminalView.vue'),
    },
    {
      path: '/ide/:localPath?',
      name: 'ide',
      meta: { title: 'IDE', standalone: true },
      component: () => import('../views/IDEView.vue'),
      props: (route) => ({
        localPath: route.params.localPath,
        rootPath: route.query.rootPath,
      }),
    },
    {
      path: '/space/:localPath?',
      name: 'space',
      meta: { title: '空间透镜' },
      component: () => import('../views/SpaceLens.vue'),
      props: (route) => ({ localPath: route.params.localPath }),
    },
  ],
})

export default router
