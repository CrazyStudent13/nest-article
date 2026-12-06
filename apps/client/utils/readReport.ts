// 阅读上报的内存级去重表：键为「文章 ID:登录身份」（登录用户为 userId，游客为 guest）
// 模块作用域（vite 产物中模块只求值一次，跨组件实例共享），刷新页面即重置；不落任何 storage，
// 杜绝跨部署/重建库残留导致的永久误拦；带身份是为了 SPA 内切换账号后，同一篇文章仍能以新身份上报
// 只省同会话重复请求，最终去重由服务端 Redis 判决
export const reportedReadKeys = new Set<string>()
