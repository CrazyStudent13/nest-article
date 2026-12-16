/**
 * 跨端共享的业务枚举
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/article/dto/index.ts
 * - apps/server/src/common/enum/index.ts
 *
 * 注意：这些枚举描述的是数据库 char(1) 的存值约定，server 实体/DTO 的
 * 字段类型仍声明为 string（配合 @IsEnum 校验），前端线格式类型同样用
 * string 承载，枚举仅作为取值常量使用。
 */

/**
 * 发布状态：0 草稿 1 待发布 2 已发布 3 已下架
 */
export enum PublishStatusEnum {
  DRAFT = '0',
  PENDING = '1',
  PUBLISHED = '2',
  OFFLINE = '3',
}

/**
 * 审核状态：0 未提交 1 审核中 2 审核通过 3 审核拒绝
 */
export enum AuditStatusEnum {
  NOT_SUBMITTED = '0',
  AUDITING = '1',
  APPROVED = '2',
  REJECTED = '3',
}

/**
 * 文章来源/文章类型：0 原创 1 转载 2 翻译 3 整理（与字典 post_article_source 保持一致）
 */
export enum ArticleSourceEnum {
  ORIGINAL = '0',
  REPRINT = '1',
  TRANSLATION = '2',
  COMPILATION = '3',
}

/**
 * 文章来源展示文案：与字典 post_article_source 的 dictLabel 对齐（单一事实来源——
 * server init.sql 字典种子与 client 游客兜底映射均以此为准，改文案/增来源须同步 init.sql 字典区）
 */
export const ARTICLE_SOURCE_LABELS: Record<ArticleSourceEnum, string> = {
  [ArticleSourceEnum.ORIGINAL]: '原创',
  [ArticleSourceEnum.REPRINT]: '转载',
  [ArticleSourceEnum.TRANSLATION]: '翻译',
  [ArticleSourceEnum.COMPILATION]: '整理',
}

/**
 * 举报处理状态：0 待处理 1 成立 2 驳回
 * 举报理由/目标类型不走此枚举（运营可变数据，走字典 post_report_reason / post_report_target）
 */
export enum ReportStatusEnum {
  PENDING = '0',
  UPHELD = '1',
  DISMISSED = '2',
}

/**
 * 用户反馈类型：1 功能建议 2 问题反馈 3 其他（与字典 post_feedback_type 的 dictValue 保持一致）
 * 反馈类型是运营可扩值数据（走字典维护），此枚举仅作取值常量；反馈提交只要求登录不挂权限串
 */
export enum FeedbackTypeEnum {
  SUGGESTION = '1',
  BUG = '2',
  OTHER = '3',
}

/**
 * 反馈处理状态：0 待处理 1 已回复 2 已关闭（与字典 post_feedback_status 保持一致）
 * 终态（已回复/已关闭）不可重复处理：服务端按 status='0' 条件更新做乐观锁（同举报处理口径）
 */
export enum FeedbackStatusEnum {
  PENDING = '0',
  REPLIED = '1',
  CLOSED = '2',
}

/**
 * 文章审核记录状态：0 待审核 1 已通过 2 未通过 3 已撤回（与 post_article_audit.status 保持一致）
 * 每次提交一行审核记录，待审核只能走向其余三种终态之一
 */
export enum AuditRecordStatusEnum {
  PENDING = '0',
  APPROVED = '1',
  REJECTED = '2',
  WITHDRAWN = '3',
}

/**
 * 文章审核记录类型：0 首次发布 1 修改已发布文章（与 post_article_audit.kind 保持一致）
 */
export enum AuditRecordKindEnum {
  FIRST = '0',
  REVISION = '1',
}

/**
 * 文章审核记录来源：0 作者提交（走人工） 1 管理角色直发（自动通过） 2 存量文章迁入（视为已通过）
 * 与 post_article_audit.channel 保持一致
 */
export enum AuditChannelEnum {
  MANUAL = '0',
  MANAGER = '1',
  LEGACY = '2',
}

/**
 * 审核记录的 AI 分析状态：0 排队 1 分析中 2 完成 3 失败 4 未启用（与 post_article_audit.ai_status 保持一致）
 * AI 结论只是给审核人的参考，失败不影响人工审核
 */
export enum AuditAiStatusEnum {
  PENDING = '0',
  RUNNING = '1',
  DONE = '2',
  FAILED = '3',
  DISABLED = '4',
}

/**
 * AI 风险等级：0 无 1 低 2 中 3 高（与 post_article_audit.risk_level 保持一致；未出结论为 null）
 * 审核队列按等级降序展示，高风险排在前面
 */
export enum AuditRiskLevelEnum {
  NONE = '0',
  LOW = '1',
  MEDIUM = '2',
  HIGH = '3',
}

/**
 * 人工审核动作（ReviewArticleAuditPayload.action）
 */
export enum AuditReviewActionEnum {
  APPROVE = 'approve',
  REJECT = 'reject',
}

/**
 * 审核人对每条 AI 批注的处理结果（ReviewArticleAuditPayload.annotations[].decision）
 * - ACCEPT：采纳为「要求修改」，会随驳回反馈给作者（有 ACCEPT 时整体结论只能是驳回）
 * - IGNORE：忽略，仅审核人可见，永不返回给作者
 */
export enum AuditReviewAnnotationDecisionEnum {
  ACCEPT = 'accept',
  IGNORE = 'ignore',
}

/** 逐条批注处理结果展示文案 */
export const AUDIT_REVIEW_ANNOTATION_DECISION_LABELS: Record<AuditReviewAnnotationDecisionEnum, string> = {
  [AuditReviewAnnotationDecisionEnum.ACCEPT]: '要求修改',
  [AuditReviewAnnotationDecisionEnum.IGNORE]: '忽略',
};

/** 文章审核记录状态展示文案 */
export const AUDIT_RECORD_STATUS_LABELS: Record<AuditRecordStatusEnum, string> = {
  [AuditRecordStatusEnum.PENDING]: '待审核',
  [AuditRecordStatusEnum.APPROVED]: '已通过',
  [AuditRecordStatusEnum.REJECTED]: '未通过',
  [AuditRecordStatusEnum.WITHDRAWN]: '已撤回',
};

/** 文章审核记录类型展示文案 */
export const AUDIT_RECORD_KIND_LABELS: Record<AuditRecordKindEnum, string> = {
  [AuditRecordKindEnum.FIRST]: '首次发布',
  [AuditRecordKindEnum.REVISION]: '修改已发布文章',
};

/** 审核记录 AI 分析状态展示文案 */
export const AUDIT_AI_STATUS_LABELS: Record<AuditAiStatusEnum, string> = {
  [AuditAiStatusEnum.PENDING]: '排队中',
  [AuditAiStatusEnum.RUNNING]: '分析中',
  [AuditAiStatusEnum.DONE]: '已完成',
  [AuditAiStatusEnum.FAILED]: '分析失败',
  [AuditAiStatusEnum.DISABLED]: '未启用',
};

/** AI 风险等级展示文案 */
export const AUDIT_RISK_LEVEL_LABELS: Record<AuditRiskLevelEnum, string> = {
  [AuditRiskLevelEnum.NONE]: '无风险',
  [AuditRiskLevelEnum.LOW]: '低风险',
  [AuditRiskLevelEnum.MEDIUM]: '中风险',
  [AuditRiskLevelEnum.HIGH]: '高风险',
};

/**
 * 用户发言处罚类型（sys_user_restriction.type）
 * - comment：禁评（轻档），只禁止发表评论 / 回复
 * - mute：禁言（重档），同时禁止评论 / 回复，以及新建、更新、发布文章或专栏和提交文章审核
 * 点赞 / 关注 / 收藏 / 订阅 / 反馈 / 举报等互动不受影响；撤回审核、下架、删除自己的内容仍允许。
 */
export enum UserRestrictionTypeEnum {
  COMMENT = 'comment',
  MUTE = 'mute',
}

/** 处罚类型展示文案（与服务端口径保持同步） */
export const USER_RESTRICTION_TYPE_LABELS: Record<UserRestrictionTypeEnum, string> = {
  [UserRestrictionTypeEnum.COMMENT]: '禁评',
  [UserRestrictionTypeEnum.MUTE]: '禁言',
};

/**
 * 处罚时长选项（admin 表单选项 + server 校验的同一份取值）
 * custom 表示使用 endTime 指定绝对截止时间；permanent 表示永久（end_time 为 NULL）
 */
export enum UserRestrictionDurationEnum {
  ONE_HOUR = '1h',
  ONE_DAY = '1d',
  SEVEN_DAYS = '7d',
  THIRTY_DAYS = '30d',
  PERMANENT = 'permanent',
  CUSTOM = 'custom',
}

export const USER_RESTRICTION_DURATION_LABELS: Record<UserRestrictionDurationEnum, string> = {
  [UserRestrictionDurationEnum.ONE_HOUR]: '1 小时',
  [UserRestrictionDurationEnum.ONE_DAY]: '1 天',
  [UserRestrictionDurationEnum.SEVEN_DAYS]: '7 天',
  [UserRestrictionDurationEnum.THIRTY_DAYS]: '30 天',
  [UserRestrictionDurationEnum.PERMANENT]: '永久',
  [UserRestrictionDurationEnum.CUSTOM]: '自定义截止时间',
};

/** 固定时长对应的毫秒数（custom / permanent 不在此表，由服务端单独处理） */
export const USER_RESTRICTION_DURATION_MS: Record<
  UserRestrictionDurationEnum.ONE_HOUR | UserRestrictionDurationEnum.ONE_DAY | UserRestrictionDurationEnum.SEVEN_DAYS | UserRestrictionDurationEnum.THIRTY_DAYS,
  number
> = {
  [UserRestrictionDurationEnum.ONE_HOUR]: 60 * 60 * 1000,
  [UserRestrictionDurationEnum.ONE_DAY]: 24 * 60 * 60 * 1000,
  [UserRestrictionDurationEnum.SEVEN_DAYS]: 7 * 24 * 60 * 60 * 1000,
  [UserRestrictionDurationEnum.THIRTY_DAYS]: 30 * 24 * 60 * 60 * 1000,
};

/** 处罚记录展示状态（由 revoked_at / end_time 实时推导，不落库） */
export enum UserRestrictionStatusEnum {
  ACTIVE = 'active',
  EXPIRED = 'expired',
  REVOKED = 'revoked',
}

export const USER_RESTRICTION_STATUS_LABELS: Record<UserRestrictionStatusEnum, string> = {
  [UserRestrictionStatusEnum.ACTIVE]: '生效中',
  [UserRestrictionStatusEnum.EXPIRED]: '已到期',
  [UserRestrictionStatusEnum.REVOKED]: '已解除 / 被替代',
};

/**
 * 排序规则：与 server PagingDto.isAsc 的取值约定一致
 */
export enum SortRuleEnum {
  ASCENDING = 'ascending',
  DESCENDING = 'descending',
}

/** 排序规则的字面量类型（前端拼查询参数时直接用字符串，绕开枚举字面量不可互相赋值的限制） */
export type SortRule = 'ascending' | 'descending';
