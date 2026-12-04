// 文章类型展示文案：单一事实来源收口到 @nest-acticle/shared（ARTICLE_SOURCE_LABELS，与字典
// post_article_source 对齐），这里 re-export 维持既有导入路径。
// 详情/列表对游客公开可见，而字典接口游客仅放行公开字典，本地映射兜底，未知值不展示
import { ARTICLE_SOURCE_LABELS, ArticleSourceEnum } from '@nest-acticle/shared'

export { ARTICLE_SOURCE_LABELS }

export const getArticleSourceLabel = (source?: string | null) => {
  return source ? ARTICLE_SOURCE_LABELS[source as ArticleSourceEnum] || '' : ''
}

// 来源 → 公共标签（CommonTag）配色：原创蓝/转载橙/翻译绿/整理紫，与文案映射同源维护
const ARTICLE_SOURCE_TONES: Record<ArticleSourceEnum, 'primary' | 'warning' | 'success' | 'purple'> = {
  [ArticleSourceEnum.ORIGINAL]: 'primary',
  [ArticleSourceEnum.REPRINT]: 'warning',
  [ArticleSourceEnum.TRANSLATION]: 'success',
  [ArticleSourceEnum.COMPILATION]: 'purple'
}

export const getArticleSourceTone = (source?: string | null) => {
  return ARTICLE_SOURCE_TONES[source as ArticleSourceEnum] || 'primary'
}
