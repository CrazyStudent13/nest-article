// 站点地图：静态路由 + 文章/专栏全量（guest 接口分页拉取）
// 站点部署在境外服务器，origin 从请求头推导，无需硬编码域名
interface SitemapUrl {
  loc: string
  lastmod?: string
}

const formatLastmod = (value?: string): string => {
  if (!value) {
    return ''
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : `<lastmod>${date.toISOString()}</lastmod>`
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const host = getRequestHeader(event, 'host') || 'localhost'
  // 多级反代可能返回逗号分隔的协议列表，仅取最外层首值
  const rawProto = getRequestHeader(event, 'x-forwarded-proto') || 'http'
  const proto = rawProto.split(',')[0]?.trim() || 'http'
  const origin = `${proto}://${host}`

  const urls: SitemapUrl[] = [
    { loc: `${origin}/` },
    { loc: `${origin}/column/list` },
    { loc: `${origin}/about` },
    { loc: `${origin}/agreement.html` },
    { loc: `${origin}/privacy.html` }
  ]

  try {
    const apiBase = config.public.apiBase
    // 文章全量分页拉取
    let page = 1
    for (;;) {
      const res: any = await $fetch(`${apiBase}/api/post/article/guest/list`, {
        query: { pageNum: page, pageSize: 100 }
      })
      const list: any[] = res?.data?.list || []
      for (const item of list) {
        urls.push({ loc: `${origin}/article/detail?id=${item.id}`, lastmod: item.createTime })
      }
      const total: number = res?.data?.total || 0
      if (!list.length || page * 100 >= total) {
        break
      }
      page += 1
    }

    // 专栏全量分页拉取（与文章同口径：只拉第一页会静默漏掉 100 条之后的专栏）
    let subjectPage = 1
    for (;;) {
      const res: any = await $fetch(`${apiBase}/api/post/subject/guest/list`, {
        query: { pageNum: subjectPage, pageSize: 100 }
      })
      const list: any[] = res?.data?.list || []
      for (const item of list) {
        urls.push({ loc: `${origin}/column/detail?id=${item.id}`, lastmod: item.createTime })
      }
      const total: number = res?.data?.total || 0
      if (!list.length || subjectPage * 100 >= total) {
        break
      }
      subjectPage += 1
    }
  } catch {
    // 后端不可达时至少返回静态路由，不让 sitemap 整体 500
  }

  setHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
  const body = urls
    .map((u) => {
      const lastmod = formatLastmod(u.lastmod)
      return `  <url><loc>${u.loc}</loc>${lastmod}</url>`
    })
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`
})
