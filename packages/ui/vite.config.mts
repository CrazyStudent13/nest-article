import { fileURLToPath } from 'node:url';

import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// 组件打包选型说明（同 @nest-article/editor）：SFC 编译走 vite lib mode（产物 exports 形态对齐：
// 双格式 js + 单一 types 入口 + style.css）；类型由 vue-tsc 生成（SFC 的 .vue.d.ts）。
export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      formats: ['es', 'cjs'],
      fileName: (format) => `index.${format === 'es' ? 'mjs' : 'js'}`,
      cssFileName: 'style'
    },
    rollupOptions: {
      // vue 为 peerDependency；utils/vue-cropper 声明为 dependencies，均由宿主解析，不打进产物
      // external 用前缀正则而非精确字符串：ImageCropDialog 直引 vue-cropper 编译产物子路径
      // （dist/vue-cropper.es.js / dist/index.css），精确匹配不上会把 cropper 本体（约 55KB）打进产物
      external: [/^vue($|\/)/, /^vue-cropper($|\/)/, /^@nest-article\/utils($|\/)/]
    },
    target: 'es2021',
    minify: false,
    sourcemap: false,
    emptyOutDir: true
  }
});
