// robots.txt：允许全站抓取并指向 sitemap（站点地址从请求头推导，与站点地图同一口径）；接口文档与项目文档站路径不收录
export default defineEventHandler((event) => {
  setHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  return `User-agent: *\nAllow: /\nDisallow: /openapi.json\nDisallow: /swagger-ui\nDisallow: /docs\nDisallow: /manual\n\nSitemap: ${getRequestOrigin(event)}/sitemap.xml\n`
})
