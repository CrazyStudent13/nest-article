/** 预览作者卡统计：文章数 / 累计阅读 / 累计获赞（由宿主按作者 userId 聚合后传入） */
export interface PreviewAuthorStats {
  total: number;
  reads: number;
  likes: number;
}

/**
 * 文章预览批注的强调色：
 * - danger：需要重点关注 / 要求修改（红）
 * - warning：待确认 / 提醒（琥珀）
 * - info：参考信息（蓝）
 * - muted：已忽略 / 弱化（灰）
 */
export type ArticlePreviewAnnotationTone = 'danger' | 'warning' | 'info' | 'muted';

/**
 * 文章预览批注（通用展示数据，不含任何审核业务含义）：
 * quote 会按“忽略空白”的口径在预览的标题 / 简介 / 正文里定位并标出；定位不到时仍会作为左侧批注卡展示。
 * 业务方可用 #annotation-card 插槽换成自己的卡片内容（编辑意见文字、处理按钮等）。
 */
export interface ArticlePreviewAnnotation {
  /** 批注唯一标识（同一份预览内不可重复） */
  id: string | number;
  /** 要标出的原文片段（纯文本；与渲染文本比对时忽略全部空白差异） */
  quote: string;
  /** 同一片段在预览中多次出现时，指定第几次（从 0 开始）；不传默认第一处 */
  occurrence?: number;
  /** 卡片标题（如风险分类名） */
  label?: string;
  /** 卡片正文（如原因说明 / 审核意见） */
  note?: string;
  /** 强调色，默认 danger */
  tone?: ArticlePreviewAnnotationTone;
  /** 卡片右上角的状态文案（如「待确认」） */
  statusText?: string;
}
