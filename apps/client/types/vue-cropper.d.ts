// vue-cropper 1.0.3 的包 types（lib/typings/index.d.ts）声明链会拖入未带 d.ts 的原始 TS 源
// （lib/index.ts 直引 lib/vue-cropper.vue），vue-tsc 跟进报 TS7016/TS1484。
// 客户端直引编译产物子路径 vue-cropper/dist/vue-cropper.es.js，用本环境声明接管该路径的类型；
// 组件 props 形态与 admin 端用法一致（cropperRef 实例方法在消费侧以 any 引用）。
declare module 'vue-cropper/dist/vue-cropper.es.js' {
  import type { DefineComponent } from 'vue';

  export const VueCropper: DefineComponent<any, any, any>;
  export default VueCropper;
}
