import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { PagingDto } from 'src/common/dto/index';
import { ArticleSourceEnum, AuditRecordKindEnum, AuditRecordStatusEnum, AuditReviewActionEnum, AuditReviewAnnotationDecisionEnum, AuditRiskLevelEnum, AuditAiStatusEnum } from '@nest-article/shared';

/** 定时时间必须带时区（Z 或 ±HH:mm）；不带时区的本地时间会被 new Date 按服务器时区解释，和用户选择相差数小时 */
const SCHEDULE_TIMEZONE_SUFFIX = /(Z|[+-]\d{2}:\d{2})$/;
const SCHEDULE_TIMEZONE_MESSAGE = '定时发布时间必须携带时区（Z 或 ±HH:mm）';

/**
 * 提交审核 DTO（作者）
 * 新文章不传 articleId；传 articleId 时按文章当前状态分流：
 * - 草稿 / 已下架：内容直接写入文章行后送审
 * - 已发布：只生成修改稿快照送审，文章行（对外内容）不动
 */
export class SubmitArticleAuditDto {
  @ApiProperty({ required: false, description: '文章ID（新文章不传）' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  articleId?: number;

  @ApiProperty({ required: true, description: '文章标题' })
  @IsString()
  @Length(1, 64)
  title: string;

  @ApiProperty({ required: true, description: '文章正文（Markdown）' })
  @IsString()
  @Length(1, 200000)
  content: string;

  @ApiProperty({ required: false, description: '文章简介' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  desc?: string;

  @ApiProperty({ required: false, description: '封面图片' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  cover?: string;

  @ApiProperty({ required: false, description: '专栏ID（0 表示未归类；不传则沿用文章原专栏）' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  subjectId?: number;

  @ApiProperty({ required: false, description: '游戏ID（0 表示未关联；不传则沿用文章原关联。不随审核快照冻结，提交即写入文章行）' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  gameId?: number;

  @ApiProperty({ required: false, description: '文章来源', enum: ArticleSourceEnum })
  @IsOptional()
  @IsEnum(ArticleSourceEnum)
  source?: string;

  @ApiProperty({
    required: false,
    description: '定时发布时间（ISO 8601 带时区）：省略为审核通过后立即发布；仅首发文章可传（新文章 / 从未发布过的草稿），须在 8 小时后至 7 天内',
  })
  @IsOptional()
  @IsDateString()
  @Matches(SCHEDULE_TIMEZONE_SUFFIX, { message: SCHEDULE_TIMEZONE_MESSAGE })
  scheduledPublishTime?: string;
}

/**
 * 修改定时发布时间 DTO（作者，过审后、到点前）
 * 时间窗口与提交时相同；文章须为本人处于「待发布（定时）」的文章
 */
export class RescheduleArticleDto {
  @ApiProperty({ required: true, description: '文章ID' })
  @IsNumber()
  @Min(1)
  id: number;

  @ApiProperty({ required: true, description: '新的定时发布时间（ISO 8601 带时区），须在 8 小时后至 7 天内' })
  @IsDateString()
  @Matches(SCHEDULE_TIMEZONE_SUFFIX, { message: SCHEDULE_TIMEZONE_MESSAGE })
  scheduledPublishTime: string;
}

/**
 * 定时发布动作 DTO（立即发布 / 取消定时，作者）
 * 文章须为本人处于「待发布（定时）」的文章
 */
export class ArticleScheduleActionDto {
  @ApiProperty({ required: true, description: '文章ID' })
  @IsNumber()
  @Min(1)
  id: number;
}

/**
 * 审核队列查询 DTO（管理端）
 */
export class ListArticleAuditDto extends PagingDto {
  // 多一个 'all'：管理端“全部状态”筛选项，findList 里按不过滤处理
  @ApiProperty({ required: false, description: '记录状态（all 表示全部）', enum: [...Object.values(AuditRecordStatusEnum), 'all'] })
  @IsOptional()
  @IsIn([...Object.values(AuditRecordStatusEnum), 'all'])
  status?: string;

  @ApiProperty({ required: false, description: '审核类型', enum: AuditRecordKindEnum })
  @IsOptional()
  @IsEnum(AuditRecordKindEnum)
  kind?: string;

  @ApiProperty({ required: false, description: 'AI 风险等级（none 表示尚未给出结论）', enum: [...Object.values(AuditRiskLevelEnum), 'none'] })
  @IsOptional()
  @IsIn([...Object.values(AuditRiskLevelEnum), 'none'])
  riskLevel?: string;

  @ApiProperty({ required: false, description: 'AI 分析状态', enum: AuditAiStatusEnum })
  @IsOptional()
  @IsEnum(AuditAiStatusEnum)
  aiStatus?: string;

  @ApiProperty({ required: false, description: '命中分类 key（精确匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  riskTag?: string;

  @ApiProperty({ required: false, description: '文章标题（模糊搜索）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  title?: string;

  @ApiProperty({ required: false, description: '作者昵称（模糊搜索）' })
  @IsOptional()
  @IsString()
  @Length(0, 50)
  authorName?: string;
}

/**
 * 审核人对一条 AI 命中的处理结果
 */
export class ReviewArticleAuditAnnotationDto {
  @ApiProperty({ required: true, description: '对应记录 aiHits 的下标（从 0 起）' })
  @IsInt()
  @Min(0)
  hitIndex: number;

  @ApiProperty({ required: true, description: '处理结果（accept 要求修改 / ignore 忽略）', enum: AuditReviewAnnotationDecisionEnum })
  @IsEnum(AuditReviewAnnotationDecisionEnum)
  decision: string;

  @ApiProperty({ required: false, description: '最终批注文字（留空回落到 AI 原始 note，最长 200 字）' })
  @IsOptional()
  @IsString()
  @Length(0, 200)
  note?: string;
}

/**
 * 人工审核 DTO（管理端）
 */
export class ReviewArticleAuditDto {
  @ApiProperty({ required: true, description: '审核记录ID' })
  @IsNumber()
  @Min(1)
  auditId: number;

  @ApiProperty({ required: true, description: '审核动作', enum: AuditReviewActionEnum })
  @IsEnum(AuditReviewActionEnum)
  action: string;

  @ApiProperty({ required: false, description: '驳回理由（有「要求修改」批注时可空，否则驳回必填）' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  remark?: string;

  // AI 只审文字，正文含图片时由审核人确认已人工查看图片；仅「通过」时需要，服务端强校验防绕过
  @ApiProperty({ required: false, description: '是否已人工查看正文图片（正文含图片时通过必传 true）' })
  @IsOptional()
  @IsBoolean()
  imagesReviewed?: boolean;

  @ApiProperty({ required: false, description: '逐条批注处理结果；记录有 AI 命中时每条必须处理（accept / ignore）', type: [ReviewArticleAuditAnnotationDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ReviewArticleAuditAnnotationDto)
  annotations?: ReviewArticleAuditAnnotationDto[];
}

/**
 * 审核规则里的风险分类
 */
export class AuditRuleCategoryDto {
  @ApiProperty({ required: true, description: '分类标识（小写字母开头，小写字母/数字/下划线）' })
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{0,31}$/, { message: '分类标识须以小写字母开头，只能含小写字母、数字、下划线，最长 32 位' })
  key: string;

  @ApiProperty({ required: true, description: '分类名称' })
  @IsString()
  @Length(1, 20)
  name: string;

  @ApiProperty({ required: true, description: '严重级别', enum: ['low', 'medium', 'high'] })
  @IsIn(['low', 'medium', 'high'])
  level: string;

  @ApiProperty({ required: true, description: '判定说明' })
  @IsString()
  @Length(1, 300)
  description: string;
}

/**
 * 保存审核规则 DTO：生成新版本并生效
 */
export class SaveAuditRuleDto {
  @ApiProperty({ required: true, description: '审核标准（自由文本）' })
  @IsString()
  @Length(1, 5000)
  standards: string;

  @ApiProperty({ required: true, type: [AuditRuleCategoryDto], description: '风险分类' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AuditRuleCategoryDto)
  categories: AuditRuleCategoryDto[];

  @ApiProperty({ required: false, description: '版本说明' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}

/**
 * 试跑 DTO：用当前生效规则（或表单里尚未保存的规则）分析一篇文章，不落库
 */
export class PreviewAuditRuleDto {
  @ApiProperty({ required: true, description: '文章ID' })
  @IsNumber()
  @Min(1)
  articleId: number;

  @ApiProperty({ required: false, description: '审核标准（不传用当前生效版本）' })
  @IsOptional()
  @IsString()
  @Length(1, 5000)
  standards?: string;

  @ApiProperty({ required: false, type: [AuditRuleCategoryDto], description: '风险分类（不传用当前生效版本）' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AuditRuleCategoryDto)
  categories?: AuditRuleCategoryDto[];
}

/**
 * 新建 / 编辑 AI 接入配置 DTO（管理端，多行配置）
 * apiKey 留空表示不改已保存的密钥；clearApiKey 勾选后清空密钥；enabled 表示「使用中」
 */
export class SaveAiAuditConfigDto {
  @ApiProperty({ required: true, description: '配置名称' })
  @IsString()
  @Length(1, 30)
  name: string;

  @ApiProperty({ required: false, description: '是否使用中（同一时间只有一行使用中）' })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiProperty({ required: true, description: 'OpenAI 兼容接口地址' })
  @IsString()
  @Length(0, 255)
  baseUrl: string;

  @ApiProperty({ required: true, description: '模型名' })
  @IsString()
  @Length(0, 64)
  model: string;

  @ApiProperty({ required: false, description: 'API Key（留空表示不修改已保存的密钥）' })
  @IsOptional()
  @IsString()
  @Length(0, 200)
  apiKey?: string;

  @ApiProperty({ required: false, description: '是否清除已保存的 API Key' })
  @IsOptional()
  @IsBoolean()
  clearApiKey?: boolean;

  @ApiProperty({ required: false, description: '单次请求超时（毫秒，1000-300000）' })
  @IsOptional()
  @IsNumber()
  @Min(1000)
  @Max(300000)
  timeoutMs?: number;

  @ApiProperty({ required: false, description: '附加请求体（JSON 对象字符串）' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  extraBody?: string;

  @ApiProperty({ required: false, description: '送审正文上限（字符数，1000-100000）' })
  @IsOptional()
  @IsNumber()
  @Min(1000)
  @Max(100000)
  maxInputChars?: number;

  @ApiProperty({ required: false, description: '后台分析轮询间隔（毫秒，5000-3600000）' })
  @IsOptional()
  @IsNumber()
  @Min(5000)
  @Max(3600000)
  pollMs?: number;
}

/**
 * 切换某行配置是否「使用中」
 */
export class SetAiAuditEnabledDto {
  @ApiProperty({ required: true, description: '是否使用中（启用一行会停用其它行）' })
  @IsBoolean()
  enabled: boolean;
}

/**
 * 测试 AI 接入连接 DTO：密钥与接口地址同源——入参给了 apiKey 才用入参的地址；
 * 只带 id 时用该行已保存的密钥，且只能发往该行保存的地址（地址改了要重填密钥）；
 * 都没带时回落当前使用中配置，地址也只用该配置的
 */
export class TestAiAuditConfigDto {
  @ApiProperty({ required: false, description: '配置ID（带上用它已保存的密钥与地址）' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  id?: number;

  @ApiProperty({ required: false, description: '接口地址（只有同时传了 apiKey 才允许与已保存的不同）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  baseUrl?: string;

  @ApiProperty({ required: false, description: '模型名（留空用配置里的）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  model?: string;

  @ApiProperty({ required: false, description: 'API Key（留空用已保存的密钥，只发往该配置保存的地址）' })
  @IsOptional()
  @IsString()
  @Length(0, 200)
  apiKey?: string;

  @ApiProperty({ required: false, description: '附加请求体（留空用配置里的）' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  extraBody?: string;
}
