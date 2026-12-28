/**
 * 文章审核相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/audit/entities/audit.entity.ts
 * - apps/server/src/module/post/audit/entities/audit-rule.entity.ts
 * - apps/server/src/module/post/audit/dto/index.ts
 * - apps/server/src/module/post/audit/audit.service.ts（列表/详情的挂载字段）
 * - 数据库表 post_article_audit：每次提交一行并冻结当时的内容快照，文章行在人工通过时才被快照覆盖
 *   （已发布文章修改期间对外仍是旧版）；状态字段用 string 承载（DB char(1)），取值常量见 Audit*Enum
 */
import type { PagingParams } from './api';

/**
 * 风险分类的严重级别（规则配置用）：AI 给出的结论等级只能是无 / 低 / 中 / 高（见 AuditRiskLevelEnum），
 * 分类上的级别说明该分类命中时通常落在哪一档，写进提示词供模型参考
 */
export type AuditRuleLevel = 'low' | 'medium' | 'high';

/**
 * 审核规则里的风险分类（站长可配）：AI 结论的标签只能取自这里的 key，审核队列按它筛选
 */
export interface AuditRuleCategory {
  /** 分类标识：小写字母开头，小写字母 / 数字 / 下划线，同一规则内唯一 */
  key: string;
  /** 分类名称，如「广告营销」 */
  name: string;
  /** 严重级别，取值见 AuditRuleLevel */
  level: AuditRuleLevel | string;
  /** 判定说明：什么情况算命中这一类 */
  description: string;
}

/**
 * 审核规则（post_article_audit_rule 的一个版本）：保存一次生成一个新版本，同时只有一条生效
 */
export interface AuditRule {
  id: number;
  /** 版本号，保存一次递增一次 */
  version: number;
  /** 审核标准（自由文本，站长用自己的话写什么能发、什么不能发） */
  standards: string;
  categories: AuditRuleCategory[];
  /** 版本说明（可空） */
  note: string | null;
  /** 是否生效（0 否 1 是） */
  isActive: string;
  createBy: string;
  createTime: string | null;
}

/**
 * AI 命中文案：模型从正文里摘出的可疑片段，服务端只保留正文里确实存在的（防编造）
 */
export interface AuditAiHit {
  /** 正文原文片段 */
  excerpt: string;
  /** 命中的分类 key，取值见 AuditRuleCategory.key */
  tag: string;
  /** 一句话说明为什么可疑 */
  note: string;
}

/**
 * 审核人对一条 AI 命中的最终处理（随审核记录落库，管理端已办记录只读回查用）
 * 作者侧只会拿到其中 decision=accept 的条目（见 AuditFeedbackAnnotation），忽略项永不下发作者端
 */
export interface AuditReviewAnnotation {
  /** 对应的 AI 命中下标（record.aiHits 中的位置，从 0 起） */
  hitIndex: number;
  /** 取值见 AuditReviewAnnotationDecisionEnum（accept 要求修改 / ignore 忽略） */
  decision: string;
  /** AI 命中的分类 key */
  tag: string;
  /** 命中分类的展示名快照（审核时取分析所用规则版本的分类名称） */
  label: string;
  /** 被标出的原文片段 */
  excerpt: string;
  /** 审核人最终确认的批注文字（默认 AI 原文，可在预览里修改后再反馈） */
  note: string;
}

/** 作者视角的审核批注：只会包含审核人确认「要求修改」的条目，且仅在驳回时返回 */
export interface AuditFeedbackAnnotation {
  tag: string;
  label: string;
  excerpt: string;
  note: string;
}

/** 审核人提交的逐条批注处理（对应 server ReviewArticleAuditDto.annotations） */
export interface ReviewArticleAuditAnnotationInput {
  /** 对应 record.aiHits 的下标，从 0 起；有 AI 命中时每条必须且只能出现一次 */
  hitIndex: number;
  /** 取值见 AuditReviewAnnotationDecisionEnum */
  decision: string;
  /** 最终批注文字（不传 / 留空时服务端回落到 AI 原始 note） */
  note?: string;
}

/**
 * AI 风险结论（试跑接口直接返回；审核记录上拆列存储为 riskLevel / riskTags / aiReason / aiHits）
 */
export interface AuditAiVerdict {
  /** 取值见 AuditRiskLevelEnum */
  riskLevel: string;
  /** 命中的分类 key 列表 */
  tags: string[];
  /** 一两句话的总体理由 */
  reason: string;
  hits: AuditAiHit[];
  /** 正文超过长度上限被截断，尾部没有送审 */
  truncated?: boolean;
  /** 正文里的图片数量（图片不在审核范围内，供审核人留意） */
  imageCount?: number;
  /** 给出结论的模型名 */
  model?: string;
  /** 使用的规则版本 id */
  ruleId?: number | null;
}

/**
 * 文章审核记录（post_article_audit 的 JSON 序列化形状）
 */
export interface ArticleAuditRecord {
  id: number;
  articleId: number;
  /** 作者用户 ID */
  userId: number;
  /** 取值见 AuditRecordKindEnum */
  kind: string;
  /** 取值见 AuditChannelEnum */
  channel: string;
  /** 取值见 AuditRecordStatusEnum */
  status: string;
  /** 以下四项为提交时的内容快照 */
  title: string;
  desc: string | null;
  /** 列表接口不返回正文 */
  content?: string;
  cover: string | null;
  contentHash: string;
  /** 专栏ID（随快照生效，通过时写入文章行；存量记录为 null） */
  subjectId?: number | null;
  /** 文章来源（随快照生效；存量记录为 null），取值见 ArticleSourceEnum */
  source?: string | null;
  /** 提交时选定的定时发布时间（随提交冻结；未选定定时为 null） */
  scheduledPublishTime?: string | null;
  reviewUserId: number | null;
  reviewTime: string | null;
  /** 人工结论备注：驳回理由 */
  reviewRemark: string | null;
  /** 取值见 AuditAiStatusEnum */
  aiStatus: string;
  /** 取值见 AuditRiskLevelEnum；未出结论为 null */
  riskLevel: string | null;
  /** 命中的分类 key 列表；未出结论为 null */
  riskTags: string[] | null;
  aiReason: string | null;
  aiHits: AuditAiHit[] | null;
  /** 审核人最终逐条处理结果（待审核 / 未处理为 null；仅人工审核接口写入） */
  reviewAnnotations?: AuditReviewAnnotation[] | null;
  aiModel: string | null;
  aiRuleId: number | null;
  /** 正文是否被截断（0 否 1 是） */
  aiTruncated: string;
  /** 失败原因（仅 aiStatus=3 时有值） */
  aiError: string | null;
  aiFinishedAt: string | null;
  /** 提交时间 */
  createTime: string;
  /** 办结时间（通过 / 未通过 / 撤回），待审核为 null */
  finishTime: string | null;
  /** 作者昵称（服务端批查回填） */
  authorName?: string | null;
  /** 审核人昵称（服务端批查回填，未审核为 null） */
  reviewerName?: string | null;
  /** 文章当前的发布状态（服务端回填；文章已删为 null） */
  articlePublishStatus?: string | null;
  /** 正文里的图片数量（仅详情返回；图片不在审核范围内，提醒审核人留意） */
  imageCount?: number;
  /**
   * 文章当前是否因举报下架（服务端回填，仅审核队列行与详情 record 携带）：
   * 成立且处置为下架的举报、或不同用户待处理举报达到自动下架阈值；这类文章通过审核也只更新内容、保持下架，
   * 恢复发布须由作者申诉、管理员复核。只对当前未在线的文章判定，在线 / 已删文章恒为 false。
   * 字段缺失按 false 处理（旧版服务端不返回）
   */
  takenDownByReport?: boolean;
}

/**
 * 作者提交审核（对应 server SubmitArticleAuditDto，POST /post/article/audit/submit）
 * 新文章不传 articleId；传 articleId 时：草稿 / 已下架文章直接更新后送审，已发布文章作为修改稿送审
 */
export interface SubmitArticleAuditPayload {
  articleId?: number;
  title: string;
  content: string;
  desc?: string;
  cover?: string;
  subjectId?: number;
  /** 关联游戏 ID（0 表示未关联；不传则沿用文章原关联，不随审核快照冻结） */
  gameId?: number;
  /** 文章来源，取值见 ArticleSourceEnum */
  source?: string;
  /**
   * 定时发布时间（ISO 8601 带时区）：省略表示审核通过后立即发布。
   * 仅首发文章可传（新文章 / 从未发布过的草稿），且须落在 now + ARTICLE_SCHEDULE_MIN_LEAD_MS ~ now + ARTICLE_SCHEDULE_MAX_LEAD_MS 之间；
   * 审核在定时时间之前通过则到点自动发布，晚于定时时间才通过则通过即发布
   */
  scheduledPublishTime?: string;
}

/**
 * 修改定时发布时间（对应 server RescheduleArticleDto，PUT /post/article/schedule）
 * 仅本人处于「待发布（定时）」的文章可用（publishStatus=1 且 auditStatus=2）；时间窗口与提交时相同
 */
export interface RescheduleArticlePayload {
  id: number;
  /** 新的定时发布时间（ISO 8601 带时区） */
  scheduledPublishTime: string;
}

/**
 * 定时发布动作（对应 server ArticleScheduleActionDto）：
 * PUT /post/article/schedule/publish-now 立即发布（内容已过审）；PUT /post/article/schedule/cancel 取消定时（回草稿，需重新提交审核）
 */
export interface ArticleScheduleActionPayload {
  id: number;
}

/**
 * 人工审核（对应 server ReviewArticleAuditDto，POST /post/article/audit/review）
 */
export interface ReviewArticleAuditPayload {
  auditId: number;
  /** 取值见 AuditReviewActionEnum */
  action: string;
  /** 驳回理由（驳回时必填） */
  remark?: string;
  /** 正文含图片时，通过必须传 true（AI 不审核图片内容，需审核人确认已人工查看；server 会强校验） */
  imagesReviewed?: boolean;
  /**
   * 逐条批注处理结果：AI 已给出命中时，必须把每条都标成 accept / ignore 才能提交审核结论；
   * 至少一条 accept 时整体只能驳回（退回修改），全部 ignore 或没有命中才可通过
   */
  annotations?: ReviewArticleAuditAnnotationInput[];
}

/**
 * 审核队列查询参数（对应 server ListArticleAuditDto）
 */
export interface ArticleAuditQueryParams extends PagingParams {
  /** 取值见 AuditRecordStatusEnum */
  status?: string;
  /** 取值见 AuditRecordKindEnum */
  kind?: string;
  /** 取值见 AuditRiskLevelEnum */
  riskLevel?: string;
  /** 取值见 AuditAiStatusEnum */
  aiStatus?: string;
  /** 命中分类 key（精确匹配 risk_tags 中的某一项） */
  riskTag?: string;
  /** 标题模糊搜索 */
  title?: string;
  /** 作者昵称模糊搜索（联 sys_user） */
  authorName?: string;
}

/**
 * 审核详情里的文章当前线上内容（修改稿送审时与快照对比用）
 */
export interface ArticleAuditLive {
  title: string;
  desc: string | null;
  content: string;
  cover: string | null;
  /** 取值见 PublishStatusEnum */
  publishStatus: string;
  publishTime: string | null;
}

/**
 * 审核详情（GET /post/article/audit/:id）
 */
export interface ArticleAuditDetail {
  record: ArticleAuditRecord;
  /** 文章当前线上内容（文章已删为 null） */
  live: ArticleAuditLive | null;
  /** 同一文章的其它审核记录，最新在前 */
  history: ArticleAuditRecord[];
  /** 服务端是否启用了 AI 辅助审核 */
  aiEnabled: boolean;
}

/**
 * 作者视角的最近一条审核记录（GET /post/article/audit/my/latest，编辑器载入用）
 * 该文章从未提交过审核时 data 为 null
 */
export interface ArticleAuditLatest {
  id: number;
  articleId: number;
  /** 取值见 AuditRecordKindEnum */
  kind: string;
  /** 取值见 AuditRecordStatusEnum */
  status: string;
  title: string;
  desc: string | null;
  content: string;
  cover: string | null;
  /** 提交时的专栏归属（快照；存量记录为空），客户端预览审核中提交稿时按它展示专栏名 */
  subjectId?: number | null;
  /** 驳回理由（未通过时有值） */
  reviewRemark: string | null;
  reviewTime: string | null;
  createTime: string;
  /** 审核人确认「要求修改」的批注（仅未通过时有值；忽略项与原始 AI 命中不会返回） */
  feedbackAnnotations?: AuditFeedbackAnnotation[];
}

/**
 * 保存审核规则（对应 server SaveAuditRuleDto，POST /post/article/audit-rule）：生成新版本并生效
 */
export interface SaveAuditRulePayload {
  standards: string;
  categories: AuditRuleCategory[];
  note?: string;
}

/**
 * 试跑（对应 server PreviewAuditRuleDto，POST /post/article/audit-rule/preview）
 * standards / categories 传了就用表单里的（未保存的）规则，不传用当前生效版本
 */
export interface PreviewAuditRulePayload {
  articleId: number;
  standards?: string;
  categories?: AuditRuleCategory[];
}

/**
 * AI 接入状态（只读，随当前规则一起返回；连接参数走服务端环境变量，这里不含密钥）
 */
export interface AuditAiRuntime {
  enabled: boolean;
  /** 配置来源：db = 管理端「AI 接入」里保存的配置；none = 未配置（AI 只从管理端配置，不再读取环境变量） */
  source: 'db' | 'none';
  /** 接入厂商展示名（如 DeepSeek / OpenAI 兼容；服务端按当前配置推导，前端只展示不参与判断） */
  provider: string;
  model: string;
  /** 接口地址（空表示未配置） */
  baseUrl: string;
  /** 接口协议：目前只有 OpenAI 兼容 chat/completions，为将来接入其它厂商预留 */
  apiFormat: string;
}

/**
 * AI 接入配置行（管理端表格，GET /post/article/audit-rule/ai）：每行一套接入参数，
 * 同一时间只有一行「使用中」（enabled=true），审核与试跑都用它；密钥只回显掩码，永不返回明文
 */
export interface AuditAiConfigItem {
  id: number;
  /** 配置名称（如「DeepSeek 正式」） */
  name: string;
  /** 是否使用中（同一时间只有一行 true） */
  enabled: boolean;
  /** 接入厂商展示名（按接口地址推导，前端只展示） */
  provider: string;
  baseUrl: string;
  model: string;
  /** 密钥是否已配置（明文永不返回） */
  apiKeyConfigured: boolean;
  /** 密钥掩码，如 sk-12345*****abcd；未配置为空串 */
  apiKeyMasked: string;
  timeoutMs: number;
  extraBody: string;
  maxInputChars: number;
  pollMs: number;
  updateBy: string;
  updateTime: string;
}

/**
 * 新建 / 编辑 AI 接入配置（POST /ai、PUT /ai/:id）：apiKey 留空表示不改动已保存的密钥
 */
export interface SaveAuditAiConfigPayload {
  name: string;
  /** 使用中：保存后这一行成为唯一使用中的配置；不传 / false 不改变其它行 */
  enabled?: boolean;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** 勾选后清除已保存的密钥（与 apiKey 互斥） */
  clearApiKey?: boolean;
  timeoutMs?: number;
  extraBody?: string;
  maxInputChars?: number;
  pollMs?: number;
}

/** 测试 AI 接入连接（POST /ai/test）：密钥与接口地址同源——入参带 apiKey 时用入参密钥、发往入参地址（地址留空才取所选来源保存的地址）；只带 id 时只用该行已保存的密钥、只发往它保存的地址（入参地址与保存的不一致会被拒绝）；都没有时回落当前使用中配置 */
export interface TestAuditAiConfigPayload {
  id?: number;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  extraBody?: string;
}

export interface TestAuditAiConfigResult {
  ok: boolean;
  /** 毫秒耗时 */
  latencyMs: number;
  /** 失败原因或成功说明（敏感信息已脱敏） */
  message: string;
}

/**
 * 当前审核规则响应（GET /post/article/audit-rule/current）；从未配置过规则时 rule 为 null
 */
export interface AuditRuleCurrent {
  rule: AuditRule | null;
  ai: AuditAiRuntime;
}
