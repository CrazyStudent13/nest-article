/**
 * admin 校验工具
 *
 * 纯校验函数（正则/Blob 类型守卫）已全量收敛到 @nest-acticle/utils 的 validate.ts，
 * 这里 re-export 维持既有导入路径（isExternal/isHttp 由 composables 目录 auto-import
 * 注入使用；isValidBlob 的消费方 useRequest 已改直连共享包，此 re-export 兜底既有路径）。
 */
export { isExternal, isHttp, isValidBlob } from '@nest-acticle/utils';
