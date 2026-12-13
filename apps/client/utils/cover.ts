// 封面地址补全：后端可能返回相对路径（/profile/...），需要拼上服务器地址
// 拼接核心逻辑收敛到 @nest-article/utils 的 joinFileUrl，这里保留 toCoverUrl 语义入口
import { isExternalUrl, joinFileUrl } from '@nest-article/utils'

export const toCoverUrl = (apiBase: string, cover?: string | null) => {
  return joinFileUrl(apiBase, cover)
}

// 补成绝对地址（协议 + 域名）：供 og:image、结构化数据这类要求绝对地址的场景使用。
// 已是绝对地址原样返回；origin 为空（取不到站点地址）时保持原样，空值返回空串
export const toAbsoluteUrl = (origin: string, url?: string | null) => {
  if (!url) {
    return ''
  }
  if (isExternalUrl(url) || !origin) {
    return url
  }
  return `${origin}${url.startsWith('/') ? '' : '/'}${url}`
}
