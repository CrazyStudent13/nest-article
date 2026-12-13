// 请求对应的站点协议 + 域名（不带结尾斜杠）：站点地图与 robots.txt 里的绝对地址都从这里取。
// 协议取反向代理透传的 X-Forwarded-Proto；多级代理时它可能是逗号分隔的协议列表，取最外层首值。
// 入口 nginx 沿用外层协议头（见 deploy/nginx/blog.conf 的 $forwarded_proto），本层直连或没有该头时按 http。
// 应用侧（SSR 的 canonical 等）有一份同口径的实现：composables/common/useCanonical.ts 的 useSiteOrigin
export const getRequestOrigin = (event: Parameters<typeof getRequestHeader>[0]): string => {
  const host = getRequestHeader(event, 'host') || 'localhost'
  const proto = (getRequestHeader(event, 'x-forwarded-proto') || 'http').split(',')[0]?.trim() || 'http'
  return `${proto}://${host}`
}
