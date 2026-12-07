/**
 * 自动导入插件配置
 *
 * 功能说明：
 * 1. 自动导入 Vue、Vue Router、Pinia 等常用 API
 * 2. 自动导入 Element Plus 组件和方法
 * 3. 自动导入 composables 目录下的组合式函数
 * 4. 自动生成 TypeScript 类型声明
 */
import autoImport from 'unplugin-auto-import/vite';
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers';
import Components from 'unplugin-vue-components/vite';

import type { PluginOption } from 'vite';

/**
 * 创建自动导入插件配置
 * @returns {PluginOption[]} 自动导入和组件自动导入插件数组
 */
export default function createAutoImport(): PluginOption[] {
  return [
    // 配置自动导入功能
    autoImport({
      imports: [
        'vue',
        'vue-router',
        'pinia',
        {
          dayjs: [['default', 'dayjs']]
        }
      ],
      dts: true, // 启用类型声明生成
      resolvers: [ElementPlusResolver()],
      // 扫 composables 及其子目录（auth/、post/）。unimport 的 FileLookupPatterns 是
      // `*.{ts,js}`（单层、无 **），只写 './src/composables' 时子目录文件不会进
      // auto-imports.d.ts——现有 4 个子目录文件（useLogin/useArticle/useArticleEditor/
      // useSubject）全靠业务侧显式 import 才能用。必须写 ** 才递归：joinGlobFilePattern
      // 只在 basename === '*' 时取 dirname，故 `composables/*` 仍被拼成单层 glob，
      // `composables/**` 才展开为 `composables/**\/*.{ts,js}`（实测：单层 38 个导出，
      // ** 为 50 个，多出子目录 12 个）。改动后须跑 build:prod 重新生成 auto-imports.d.ts
      // 并提交，否则 quality.yml 的自动导入声明漂移守卫会红（v1.12.1 踩过）。
      dirs: ['./src/composables', './src/composables/**'],

      // 全局导入，无需手动 import
      injectAtEnd: true,
      // 支持在模板中使用自动导入的 API（如 dayjs），默认仅对 script 生效
      vueTemplate: true
    }),
    // 配置组件自动导入
    Components({
      resolvers: [ElementPlusResolver()] // Element Plus 组件自动导入
    })
  ];
}
