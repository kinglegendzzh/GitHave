# 工作区实现方案

状态 in_progress。

## §0 复用锚点

```text
components/MainLayout.vue:2310 handleNav → openTab → activeTabIndex → viewCacheKey
views3/QuickStart.vue:20 useAppStyle → QuickStartArt / QuickStartTimeline
views3/CodeRepoManagement.vue:809 listRepos → local_path → finder
views3/OnboardingGuide.vue:1882 nextStep → checkCoreService / checkIndexService
views3/FileBrowser.vue:3179 loadPathSuggestions → newRootPath
```

ZERO CHANGE 保留 Vue Router、跨窗传输、经典首页、路由缓存、仓库管理对话框和引导的模型确认流程。使用现有 Vue 3、Vuetify、vue-i18n 和本地品牌资源。参考 Orca 已安装应用展示的项目切换、侧栏设置入口、可选引导和外观选择，不移植实现或资产。

INCREMENT 由 MainLayout 提供同窗的仓库选择、可回访标签和导航方法。WorkspaceNavigation 消费导航项并分组，复用原设置操作。QuickStartArt 呈现真实列表和入口，WorkspaceIllustration 接受场景参数，手绘纸张和星光搭配本地小狗。引导展示可跳过的环境流程。代码视窗按仓库精确匹配，仅给新计划传 ID。

偏差。原引导写入默认模型、模拟百分比和独立轮询 FAISS，与并行交付的主进程健康契约不一致。改为按 healthy、state 和 error 展示，缺少 healthy 时保持未就绪。风险为跨版本行为差异，验证失败响应与重试。仓库查询不保存凭据，只取展示字段和原阅读入口所需的已有本地路径。
