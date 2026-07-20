<template>
  <a-config-provider :locale="antLocale">
    <el-config-provider :locale="elLocale">
      <div id="app" class="app-container">
        <component :is="layoutComponent" />
        <!-- 全局剪切板仓库导入组件 -->
        <ClipboardRepoImporter />
      </div>
    </el-config-provider>
  </a-config-provider>
</template>

<script>
import MainLayout from './components/MainLayout.vue'
import BlankLayout from './views/BlankLayout.vue'
import IDE from './views3/IDE.vue'
import ClipboardRepoImporter from './components/ClipboardRepoImporter.vue'
import { ConfigProvider as AConfigProvider } from 'ant-design-vue'
import { ElConfigProvider } from 'element-plus'
import { initializeApp } from './utils/app-initializer.js'
import { restoreTokenAtStartup } from './utils/githaveTokenSync.js'
import { useEngineConfig } from './composables/useEngineConfig.js'
import { getAntLocale, getElementLocale } from './i18n/ui-locale'

export default {
  name: 'App',
  components: {
    MainLayout,
    BlankLayout,
    IDE,
    ClipboardRepoImporter,
    AConfigProvider,
    ElConfigProvider
  },
  computed: {
    currentLocale() {
      return this.$store.state.language?.locale || 'zh-CN'
    },
    antLocale() {
      return getAntLocale(this.currentLocale)
    },
    elLocale() {
      return getElementLocale(this.currentLocale)
    },
    layoutComponent() {
      // 如果路由 meta.standalone 为 true，则使用 BlankLayout
      return this.$route.meta.standalone ? BlankLayout : MainLayout
    }
  },
  watch: {
    currentLocale: {
      immediate: false,
      handler(next) {
        if (this.$vuetify?.locale) {
          this.$vuetify.locale.current = next
        }
      }
    }
  },
  mounted() {
    if (this.checkFirstInstall()) {
      return
    }
    initializeApp()
    // spec-005: 应用启动时，把 localStorage 中未过期的 GitHave token 同步
    // 回 main 进程内存，确保 fm_http 下次 spawn 能拿到 env.API_TOKEN
    restoreTokenAtStartup().catch((err) => {
      console.warn('[App] restoreTokenAtStartup failed:', err?.message || err)
    })
    // spec-006: 预热 engine config store，让 api.js 调接口前能拿到当前 engine
    useEngineConfig()
      .load()
      .catch((err) => {
        console.warn('[App] useEngineConfig.load failed:', err?.message || err)
      })
  },
  methods: {
    checkFirstInstall() {
      // 检查是否是初次安装
      const onboardingCompleted = localStorage.getItem('onboarding_completed')

      // 如果存在初次安装标识且未完成引导，则跳转到新手引导页面
      if (!onboardingCompleted) {
        this.$router.push('/onboarding')
        return true
      }
      return false
    }
  }
}
</script>

<style scoped>
/* App container — uses design tokens from tokens.css */
.app-container {
  width: 100%;
  height: 100dvh;
  max-width: 100dvw;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  background: var(--gh-bg-0);
  color: var(--gh-text-2);
}

/* Scrollbar: hidden globally via .hide-scrollbar utility in base.css.
 * Applied per-element where needed, not globally. */

/* Sidebar (Light theme — tokens) */
.sidebar {
  width: 220px;
  background-color: var(--gh-bg-1);
  color: var(--gh-text-1);
  padding: var(--gh-space-3);
}

/* Main content */
.main-content {
  flex: 1;
  overflow-y: auto;
  background-color: var(--gh-bg-0);
  color: var(--gh-text-2);
}

/* Ant Design dark mode — token-driven, minimal overrides.
 * Uses tokens.css dark theme variables which automatically
 * update when .v-theme--dark is applied. */
.v-theme--dark .ant-btn {
  color: var(--gh-text-2);
}

.v-theme--dark .ant-btn-primary {
  background-color: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-text-1);
}

.v-theme--dark .ant-btn-default {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border);
  color: var(--gh-text-2);
}

.v-theme--dark .ant-btn-default:hover {
  background-color: var(--gh-bg-3);
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

.v-theme--dark .ant-btn-dashed {
  background-color: transparent;
  border-color: var(--gh-border);
  color: var(--gh-text-2);
}

.v-theme--dark .ant-btn-dashed:hover {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

.v-theme--dark .ant-btn-text {
  color: var(--gh-text-2);
}

.v-theme--dark .ant-btn-text:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.v-theme--dark .ant-btn-link {
  color: var(--gh-brand-hover);
}

.v-theme--dark .ant-btn-link:hover {
  color: var(--gh-brand);
}

.v-theme--dark .ant-btn-dangerous {
  color: var(--gh-error);
  border-color: var(--gh-error);
}

.v-theme--dark .ant-btn-dangerous:hover {
  background-color: var(--gh-error-subtle);
  color: var(--gh-error);
}
</style>
