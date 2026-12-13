import path from 'path';

import { defineConfig, loadEnv } from 'vite';

import createVitePlugins from './vite/plugins/index.ts';

import type { UserConfig, ConfigEnv } from 'vite';

// 打包后的文件是否开启 hash
const outputHash = true;

// https://vitejs.dev/config/
export default defineConfig(({ mode, command }: ConfigEnv): UserConfig => {
  // 从项目根目录加载环境变量（Vite 默认行为）
  const env = loadEnv(mode, process.cwd());
  const { VITE_APP_ENV } = env;

  console.log('🔥 mode:', mode);
  console.log('🔥 VITE_APP_BASE_API:', env.VITE_APP_BASE_API);
  console.log('🔥 VITE_APP_TITLE:', env.VITE_APP_TITLE);
  return {
    // 部署生产环境和开发环境下的URL。
    // 默认情况下，vite 会假设你的应用是被部署在一个域名的根路径上
    // 例如 https://www.ruoyi.vip/。如果应用被部署在一个子路径上，你就需要用这个选项指定这个子路径。例如，如果你的应用被部署在 https://www.ruoyi.vip/admin/，则设置 baseUrl 为 /admin/。
    base: VITE_APP_ENV === 'production' ? '/' : '/',
    plugins: createVitePlugins(env, command === 'build'),
    resolve: {
      // https://cn.vitejs.dev/config/#resolve-alias
      alias: {
        // 设置路径
        '~': path.resolve(import.meta.dirname, './'),
        // 设置别名
        '@': path.resolve(import.meta.dirname, './src')
      },
      // https://cn.vitejs.dev/config/#resolve-extensions
      extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.vue']
    },
    // vite 相关配置
    server: {
      port: 8888,
      host: true,
      open: true,
      proxy: {
        // API 请求代理（后端已启用 /api 全局前缀：/dev-api/login → http://localhost:8080/api/login）
        '/dev-api': {
          target: 'http://localhost:8080',
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/dev-api/, '/api')
        },
        // 图片资源代理（开发环境专用）
        '/uploads': {
          target: 'http://localhost:8080',
          changeOrigin: true
          // 不重写路径，直接转发到后端的 /uploads
          // 后端静态资源路径：http://localhost:8080/uploads/avatar/xxx.png
        },
        // 头像资源代理（开发环境专用）
        '/profile': {
          target: 'http://localhost:8080',
          changeOrigin: true
        },
        // 项目文档（VitePress，本地 docs 服务提供）
        '/manual': {
          target: 'http://localhost:6173',
          changeOrigin: true,
          ws: true
        }
      }
    },
    build: {
      assetsDir: 'static',
      // 构建警告阈值（kib）。最大合法 chunk 为 mermaid（约 5M，图表依赖闭包，仅文章含 ```mermaid
      // 时动态加载，独立分包）；其余大件 vendor（约 1.2M）/echarts（约 1M）/katex（约 0.5M）。
      // 阈值略高于最大合法件保证"已知良好状态零警告"——超阈值即意外膨胀，需人工甄别，禁止调高了事
      chunkSizeWarningLimit: 5200,
      // build时启用/禁用 CSS 代码拆分
      cssCodeSplit: true,
      // 生产环境构建文件的目录名
      outDir: 'dist',
      // 构建前是否清空输出目录
      emptyOutDir: true,
      // 启用/禁用 gzip 压缩大小报告（仅跳过慢的压缩计算，不吞警告）
      reportCompressedSize: false,
      // 减少小文件的生成
      minify: 'esbuild',
      target: 'es2015',
      sourcemap: false,
      rollupOptions: {
        // 定向关闭 ineffectiveDynamicImport check：permission.ts 对 Layout/InnerLink 的
        // 动态导入是 router ↔ layout ↔ permissionStore 循环依赖的求值安全阀（改成静态
        // 导入会运行时 TDZ 崩溃），该提示"动态导入不会挪 chunk"正是我们要的效果
        checks: {
          ineffectiveDynamicImport: false
        },
        output: {
          chunkFileNames: outputHash ? 'static/js/[name]-[hash].js' : 'static/js/[name].js',
          entryFileNames: outputHash ? 'static/js/[name]-[hash].js' : 'static/js/[name].js',
          assetFileNames: outputHash ? 'static/[ext]/[name]-[hash].[ext]' : 'static/[ext]/[name].[ext]',
          // rolldown（vite 8 内核）分包：旧的函数式 manualChunks 在 rolldown 下分组错位
          // （element-plus 曾整包落进 auth-other-pages），改用 codeSplitting.groups。
          // test 用 [\\/] 匹配路径分隔符兼容 Windows；priority 高者先捕获；
          // 业务代码不设组，走路由动态导入自然分包，体积由 chunkSizeWarningLimit 兜底
          codeSplitting: {
            groups: [
              {
                name: 'element-plus',
                test: /node_modules[\\/](element-plus|@element-plus)[\\/]/,
                priority: 3
              },
              {
                name: 'echarts',
                test: /node_modules[\\/](echarts|zrender)[\\/]/,
                priority: 3
              },
              {
                // katex 数学公式（共享渲染链路静态引入，预览/详情页按需加载）；mermaid 的
                // 私有 0.18 副本与我们的 0.19 同走本组
                name: 'katex',
                test: /node_modules[\\/]katex[\\/]/,
                priority: 4
              },
              {
                // mermaid 图表及其依赖闭包（76 包，仅文章含 ```mermaid 时经动态 import 加载）——
                // 独立分包避免 3MB+ 落进 vendor 初始包；闭包成员随 mermaid 升级需复核
                name: 'mermaid',
                test: /node_modules[\\/](mermaid|@mermaid-js[\\/][^\\/]+|@chevrotain[\\/][^\\/]+|@braintree[\\/][^\\/]+|@upsetjs[\\/][^\\/]+|@iconify[\\/][^\\/]+|@antfu[\\/][^\\/]+|d3(-[a-z0-9]+)?|cytoscape(-[a-z-]+)?|chevrotain|commander|cose-base|dagre-d3-es|delaunator|dompurify|elkjs|es-toolkit|hachure-fill|iconv-lite|import-meta-resolve|internmap|khroma|layout-base|lodash-es|marked|package-manager-detector|path-data-parser|points-on-(curve|path)|robust-predicates|roughjs|rw|safer-buffer|stylis|tinyexec|ts-dedent)[\\/]/,
                priority: 4
              },
              {
                // G6 只在审核抽屉打开时动态加载（AuditFlow.vue 走 defineAsyncComponent）：
                // 单独分组避免被下面的 vendor 兜底捕获进首屏包；@antv/* 仅 G6 使用，不会误伤 echarts（zrender）
                // 必须关掉依赖递归：否则 G6 的 @babel/runtime 等公共 helper 会被卷进本组，
                // 首屏 app 代码一起 import 这些 helper，反而把整个 g6 包拖成首屏依赖
                name: 'g6',
                test: /node_modules[\\/]@antv[\\/]/,
                priority: 5,
                includeDependenciesRecursively: false
              },
              {
                name: 'vue-vendor',
                test: /node_modules[\\/](@vue|vue|vue-router|pinia|vue-demi|@vueuse)[\\/]/,
                priority: 2
              },
              {
                // 其余第三方库兜底
                name: 'vendor',
                test: /node_modules[\\/]/
              }
            ]
          }
        }
      }
    },
    //fix:error:stdin>:7356:1: warning: "@charset" must be the first rule in the file
    css: {
      postcss: {
        plugins: [
          {
            postcssPlugin: 'internal:charset-removal',
            AtRule: {
              charset: (atRule) => {
                if (atRule.name === 'charset') {
                  atRule.remove();
                }
              }
            }
          }
        ]
      },
      preprocessorOptions: {
        scss: {}
      },
      devSourcemap: true
    }
  };
});
