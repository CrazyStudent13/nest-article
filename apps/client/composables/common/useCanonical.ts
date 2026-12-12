// 站点协议 + 域名、规范链接（canonical）与 og:url：全站在应用根组件（app.vue）统一声明一次

// 追踪参数：同一内容带着不同的追踪参数被访问时，规范化后归并到同一个地址
const TRACKING_PARAM = /^(utm_.+|fbclid|gclid)$/

/**
 * 站点协议 + 域名（不带结尾斜杠），供 canonical、og:url、og:image 这类要求绝对地址的场景使用。
 * 服务端渲染时取请求地址并存入共享状态，客户端水合沿用同一个值。
 * 协议取反向代理透传的 X-Forwarded-Proto（多级代理时可能是逗号分隔的协议列表，取最外层首值），
 * 与 server/utils/request-origin.ts（站点地图、robots.txt）同一口径
 */
export const useSiteOrigin = () => {
  const origin = useState<string>('site-origin', () => '')

  if (import.meta.server) {
    if (!origin.value) {
      const headers = useRequestHeaders(['host', 'x-forwarded-proto'])
      const proto = (headers['x-forwarded-proto'] || 'http').split(',')[0]?.trim() || 'http'
      origin.value = `${proto}://${headers.host || 'localhost'}`
    }
  } else if (!origin.value) {
    origin.value = window.location.origin
  }

  return origin
}

/**
 * 规范链接：地址 = 页面自身地址（协议 + 域名 + 路径 + 参数），去掉追踪参数；同时写入 og:url。
 * 此前全站没有 canonical，带 ?id= 的详情页对搜索引擎缺少「这是哪个地址」的声明。
 * 搜索结果页（首页带 ?title=）不值得单独收录：canonical 指向首页根地址，并声明 noindex
 */
export const useCanonical = () => {
  const route = useRoute()
  const origin = useSiteOrigin()

  const isSearch = computed(() => route.path === '/' && 'title' in route.query)

  const canonical = computed(() => {
    if (isSearch.value) {
      return `${origin.value}/`
    }
    // 保持参数原有顺序；同一参数的多个值按原样保留
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(route.query)) {
      if (TRACKING_PARAM.test(key)) {
        continue
      }
      for (const item of Array.isArray(value) ? value : [value]) {
        params.append(key, item ?? '')
      }
    }
    const search = params.toString()
    return `${origin.value}${route.path}${search ? `?${search}` : ''}`
  })

  useHead(() => ({
    link: [{ rel: 'canonical', href: canonical.value }],
    meta: [
      { property: 'og:url', content: canonical.value },
      ...(isSearch.value ? [{ name: 'robots', content: 'noindex' }] : [])
    ]
  }))

  return canonical
}
