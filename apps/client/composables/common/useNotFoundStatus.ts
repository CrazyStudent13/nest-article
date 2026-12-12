// 内容不存在时的页面标记：响应状态码 404 + noindex（文章 / 专栏 / 收藏集详情页共用）。
// 服务端对「查无此文」的详情接口统一回业务码 500，页面照常渲染空态，但响应此前仍是 200——
// 死链对搜索引擎就是一张正常页面（soft-404），会被收录。
// 状态码只在服务端渲染时能设；客户端 SPA 导航没有状态码，只保证 noindex。
// 页面随后若带登录态重查到了内容（如作者本人看自己的非公开文章），notFound 变为 false，noindex 随之撤掉
import type { MaybeRefOrGetter } from 'vue'

export const useNotFoundStatus = (notFound: MaybeRefOrGetter<boolean>) => {
  if (import.meta.server && toValue(notFound)) {
    const event = useRequestEvent()
    if (event) {
      setResponseStatus(event, 404)
    }
  }

  useHead(() => (toValue(notFound) ? { meta: [{ name: 'robots', content: 'noindex' }] } : {}))
}
