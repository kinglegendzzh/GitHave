import { resolve } from 'path'
import { realpathSync } from 'node:fs'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import { precompileI18nLocales } from './scripts/vite/precompile-i18n-locales.mjs'

const externalNodeModulesRoot = realpathSync('node_modules')
const externalBuildOutputRoot = process.env.GITHAVE_BUILD_OUTPUT_ROOT
  ? resolve(process.env.GITHAVE_BUILD_OUTPUT_ROOT)
  : null
const buildOutput = (name) =>
  externalBuildOutputRoot === null ? undefined : resolve(externalBuildOutputRoot, name)

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@planweave-ai/runtime'] })],
    build: {
      outDir: buildOutput('main'),
      commonjsOptions: {
        include: [/node_modules/, /src\/main\/security\//, /src\/main\/paperclip\//],
        extensions: ['.js', '.cjs']
      }
    }
  },
  preload: {
    plugins: [
      externalizeDepsPlugin()
    ],
    build: {
      outDir: buildOutput('preload'),
      commonjsOptions: {
        include: [
          /node_modules/,
          /src\/preload\//,
          /src\/main\/security\//,
          /src\/main\/paperclip\/hostResourceSchemas\.js/
        ],
        extensions: ['.js', '.cjs']
      },
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.js'),
          startup: resolve('src/preload/startup.js')
        },
        external: ['os', 'fs', 'path']
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        // Electron CSP 不允许 eval。所有 locale JSON 由下方插件预编译，运行时只保留
        // vue-i18n 的无消息编译器构建，避免首屏翻译触发 new Function。
        'vue-i18n': resolve('node_modules/vue-i18n/dist/vue-i18n.runtime.esm-bundler.js'),
        // geist 包用 exports 字段锁死了入口，无法直接 url('geist/dist/fonts/...')，
        // 这里映射到字体目录，CSS 里走 url('@geist-fonts/...')
        '@geist-fonts': resolve('node_modules/geist/dist/fonts')
      }
    },
    server: {
      port: 45173,
      strictPort: true,
      // node_modules 可位于仓库外或经软链接挂载；只开放它的真实根，不扩大到父目录。
      fs: {
        allow: [resolve('.'), externalNodeModulesRoot]
      },
      proxy: {
        // dev 环境走 vite 同源代理，绕开 api.githave.com 的 CORS
        '/githave-api': {
          target: 'https://api.githave.com',
          changeOrigin: true,
          secure: true,
          rewrite: (path) => path.replace(/^\/githave-api/, '')
        }
      }
    },
    // electron-vite 下 main / preload / renderer 是独立 Vite 实例，
    // 根级 optimizeDeps 不会下放到 renderer。这里集中预打包所有重型懒加载包，
    // 避免切标签 / 进路由时 Vite 触发 "new dependencies optimized → reloading"
    // 导致白屏与丢失 tab 上下文。
    optimizeDeps: {
      // 注意：vuetify 必须 exclude 而非 include。
      // vite-plugin-vuetify 在 vite transform 阶段 hook 组件 import 来按需注入 sass；
      // 一旦放进 optimizeDeps.include，esbuild 提前预 bundle 就绕过了 hook，
      // 结果就是组件 JS 加载、class 名生成正确，但配套 CSS 完全缺失（白底无边框）。
      exclude: ['vuetify'],
      include: [
        'vue',
        'vue-router',
        'vuex',
        'ant-design-vue',
        '@ant-design/icons-vue',
        'element-plus',
        '@element-plus/icons-vue',
        'axios',
        'lodash',
        'lodash-es',
        'markdown-it',
        'highlight.js',
        'mermaid',
        'monaco-editor',
        'monaco-editor-vue3',
        'html2canvas',
        'mammoth',
        'xlsx',
        'vuedraggable',
        'vue-virtual-scroller',
        'vue3-treeselect',
        '@xterm/xterm',
        '@xterm/addon-fit',
        '@xterm/addon-web-links',
        '@xterm/addon-clipboard',
        '@xterm/addon-image',
        '@xterm/addon-search',
        '@xterm/addon-serialize',
        '@xterm/addon-unicode11',
        '@xterm/addon-webgl'
      ]
    },
    plugins: [
      precompileI18nLocales(),
      vue ( ) ,
      // Electron 使用 file:// 直接读取原始资源，不会对 .gz/.br 做 HTTP 内容协商。
      // 不生成不可用的预压缩副本，避免放大安装包和发行构建的磁盘占用。
      vuetify ( {  autoImport : false  },) ,  // 默认启用
    ],
    build: {
      outDir: buildOutput('renderer'),
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          startup: resolve('src/renderer/startup.html')
        }
      }
    }
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src')
    }
  },
  build: {
    sourcemap: false, // 生产模式不生成 sourcemap，加快打包速度
    minify: 'terser', // 使用 terser 进行代码压缩
    terserOptions: {
      compress: {
        drop_console: true, // 移除 console 输出
        drop_debugger: true // 移除调试器语句
      }
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            return id.toString().split('node_modules/')[1].split('/')[0].toString();
          }
        },
      },
    },
  },
})
