import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import compression from 'vite-plugin-compression'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [
      externalizeDepsPlugin()
    ],
    build: {
      rollupOptions: {
        external: ['os', 'fs', 'path']
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        // geist 包用 exports 字段锁死了入口，无法直接 url('geist/dist/fonts/...')，
        // 这里映射到字体目录，CSS 里走 url('@geist-fonts/...')
        '@geist-fonts': resolve('node_modules/geist/dist/fonts')
      }
    },
    server: {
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
      vue ( ) ,
      vuetify ( {  autoImport : false  },) ,  // 默认启用
      // 使用 gzip 与 brotli 分别进行资源压缩
      compression({ algorithm: 'gzip', ext: '.gz' }),
      compression({ algorithm: 'brotliCompress', ext: '.br' }),
    ]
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
