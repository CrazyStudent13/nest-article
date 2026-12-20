import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import type { AuditAiHit, AuditReviewAnnotation } from '@nest-article/shared';

/**
 * 文章审核记录实体类（每次提交一行）
 * 对应数据库表：post_article_audit
 *
 * 一行 = 一次提交：冻结提交时的内容快照，文章行在人工通过时才被快照覆盖
 * （已发布文章修改期间对外仍是旧版）；AI 结论作为参考列附在同一行
 */
@Entity('post_article_audit', {
  comment: '文章审核记录库',
})
@Index('idx_audit_article_id', ['articleId'])
@Index('idx_audit_status', ['status'])
@Index('idx_audit_ai_status', ['aiStatus'])
@Index('idx_audit_create_time', ['createTime'])
export class PostArticleAuditEntity {
  @ApiProperty({ type: Number, description: '审核记录ID' })
  @PrimaryGeneratedColumn({ type: 'int', comment: '审核记录 id' })
  public id: number;

  @ApiProperty({ type: Number, description: '文章ID' })
  @Column({ type: 'int', name: 'article_id', comment: '文章 id' })
  public articleId: number;

  @ApiProperty({ type: Number, description: '作者用户ID' })
  @Column({ type: 'int', name: 'user_id', comment: '作者用户ID' })
  public userId: number;

  @ApiProperty({ type: String, description: '审核类型（0 首次发布 1 修改已发布文章）' })
  @Column({ type: 'char', name: 'kind', length: 1, default: '0', comment: '审核类型（0 首次发布 1 修改已发布文章）' })
  public kind: string;

  @ApiProperty({ type: String, description: '来源（0 作者提交走人工 1 管理角色直发自动通过 2 存量文章迁入）' })
  @Column({ type: 'char', name: 'channel', length: 1, default: '0', comment: '来源（0 作者提交走人工 1 管理角色直发自动通过 2 存量文章迁入）' })
  public channel: string;

  @ApiProperty({ type: String, description: '状态（0 待审核 1 已通过 2 未通过 3 已撤回）' })
  @Column({ type: 'char', name: 'status', length: 1, default: '0', comment: '状态（0 待审核 1 已通过 2 未通过 3 已撤回）' })
  public status: string;

  @ApiProperty({ type: String, description: '快照-标题' })
  @Column({ type: 'varchar', name: 'title', length: 64, comment: '快照-标题' })
  public title: string;

  @ApiProperty({ type: String, description: '快照-简介', required: false })
  @Column({ type: 'varchar', name: 'desc', length: 255, nullable: true, comment: '快照-简介' })
  public desc: string;

  @ApiProperty({ type: String, description: '快照-正文' })
  @Column({ type: 'longtext', name: 'content', comment: '快照-正文' })
  public content: string;

  @ApiProperty({ type: String, description: '快照-封面', required: false })
  @Column({ type: 'varchar', name: 'cover', length: 255, nullable: true, comment: '快照-封面' })
  public cover: string;

  @ApiProperty({ type: String, description: '快照内容哈希（sha256）' })
  @Column({ type: 'char', name: 'content_hash', length: 64, comment: '快照内容哈希（标题/简介/正文/封面，sha256）' })
  public contentHash: string;

  @ApiProperty({ type: Number, description: '专栏ID（随快照生效；存量记录为空）', required: false })
  @Column({ type: 'int', name: 'subject_id', nullable: true, comment: '专栏 id（随快照生效，通过时写入文章行；存量记录为空）' })
  public subjectId: number;

  @ApiProperty({ type: String, description: '文章来源（随快照生效；存量记录为空）', required: false })
  @Column({ type: 'char', name: 'source', length: 1, nullable: true, comment: '文章来源（随快照生效，通过时写入文章行；存量记录为空）' })
  public source: string;

  @ApiProperty({ type: Date, description: '定时发布时间（提交时选定并随记录冻结；通过时尚未到点则文章转待发布）', required: false })
  @Column({
    type: 'datetime',
    name: 'scheduled_publish_time',
    nullable: true,
    comment: '定时发布时间（提交时选定并冻结；通过时尚未到点则文章转待发布，已过点则通过即发布）',
  })
  public scheduledPublishTime: Date;

  @ApiProperty({ type: Number, description: '审核人ID', required: false })
  @Column({ type: 'int', name: 'review_user_id', nullable: true, comment: '审核人ID' })
  public reviewUserId: number;

  @ApiProperty({ type: Date, description: '审核时间', required: false })
  @Column({ type: 'datetime', name: 'review_time', nullable: true, comment: '审核时间' })
  public reviewTime: Date;

  @ApiProperty({ type: String, description: '审核备注（驳回理由）', required: false })
  @Column({ type: 'varchar', name: 'review_remark', length: 500, nullable: true, comment: '审核备注（驳回理由）' })
  public reviewRemark: string;

  @ApiProperty({ description: '审核人逐条批注处理结果（JSON 数组：hitIndex/decision/tag/label/excerpt/note）', required: false })
  @Column({ type: 'json', name: 'review_annotations', nullable: true, comment: '审核批注处理结果（JSON 数组：hitIndex/decision/tag/label/excerpt/note）' })
  public reviewAnnotations: AuditReviewAnnotation[];

  @ApiProperty({ type: String, description: 'AI 分析状态（0 排队 1 分析中 2 完成 3 失败 4 未启用）' })
  @Column({ type: 'char', name: 'ai_status', length: 1, default: '0', comment: 'AI 分析状态（0 排队 1 分析中 2 完成 3 失败 4 未启用）' })
  public aiStatus: string;

  @ApiProperty({ type: String, description: 'AI 风险等级（0 无 1 低 2 中 3 高）', required: false })
  @Column({ type: 'char', name: 'risk_level', length: 1, nullable: true, comment: 'AI 风险等级（0 无 1 低 2 中 3 高）' })
  public riskLevel: string;

  @ApiProperty({ type: [String], description: 'AI 命中的分类 key（JSON 数组）', required: false })
  @Column({ type: 'json', name: 'risk_tags', nullable: true, comment: 'AI 命中的分类 key（JSON 数组）' })
  public riskTags: string[];

  @ApiProperty({ type: String, description: 'AI 理由', required: false })
  @Column({ type: 'varchar', name: 'ai_reason', length: 1000, nullable: true, comment: 'AI 理由' })
  public aiReason: string;

  @ApiProperty({ description: 'AI 命中文案（JSON 数组）', required: false })
  @Column({ type: 'json', name: 'ai_hits', nullable: true, comment: 'AI 命中文案（JSON 数组：excerpt/tag/note）' })
  public aiHits: AuditAiHit[];

  @ApiProperty({ type: String, description: 'AI 模型名', required: false })
  @Column({ type: 'varchar', name: 'ai_model', length: 64, nullable: true, comment: 'AI 模型名' })
  public aiModel: string;

  @ApiProperty({ type: Number, description: 'AI 使用的规则版本 id', required: false })
  @Column({ type: 'int', name: 'ai_rule_id', nullable: true, comment: 'AI 使用的规则版本 id' })
  public aiRuleId: number;

  @ApiProperty({ type: String, description: '送审正文是否截断（0 否 1 是）' })
  @Column({ type: 'char', name: 'ai_truncated', length: 1, default: '0', comment: '送审正文是否截断（0 否 1 是）' })
  public aiTruncated: string;

  @ApiProperty({ type: Number, description: 'AI 分析尝试次数' })
  @Column({ type: 'tinyint', name: 'ai_attempts', default: 0, comment: 'AI 分析尝试次数' })
  public aiAttempts: number;

  @ApiProperty({ type: String, description: 'AI 失败原因', required: false })
  @Column({ type: 'varchar', name: 'ai_error', length: 500, nullable: true, comment: 'AI 失败原因' })
  public aiError: string;

  @ApiProperty({ type: Date, description: 'AI 分析开始时间', required: false })
  @Column({ type: 'datetime', name: 'ai_started_at', nullable: true, comment: 'AI 分析开始时间' })
  public aiStartedAt: Date;

  @ApiProperty({ type: Date, description: 'AI 分析结束时间', required: false })
  @Column({ type: 'datetime', name: 'ai_finished_at', nullable: true, comment: 'AI 分析结束时间' })
  public aiFinishedAt: Date;

  @ApiProperty({ type: Date, description: '提交时间' })
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'create_time', comment: '提交时间（毫秒粒度）' })
  public createTime: Date;

  @ApiProperty({ type: Date, description: '办结时间（通过/未通过/撤回）', required: false })
  @Column({ type: 'datetime', precision: 3, name: 'finish_time', nullable: true, comment: '办结时间（通过/未通过/撤回，毫秒粒度）' })
  public finishTime: Date;
}
