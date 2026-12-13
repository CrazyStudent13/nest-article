import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import type { AuditRuleCategory } from '@nest-article/shared';

/**
 * 文章审核规则实体类（一行 = 一个版本）
 * 对应数据库表：post_article_audit_rule
 *
 * 审核标准与风险分类由站长在管理端维护：保存一次生成一个新版本，同时只有一条生效；
 * 审核记录的 ai_rule_id 记下当时用的是哪一版，结论可追溯
 */
@Entity('post_article_audit_rule', {
  comment: '文章审核规则库',
})
@Index('uk_audit_rule_version', ['version'], { unique: true })
export class PostArticleAuditRuleEntity {
  @ApiProperty({ type: Number, description: '规则版本ID' })
  @PrimaryGeneratedColumn({ type: 'int', comment: '规则版本 id' })
  public id: number;

  @ApiProperty({ type: Number, description: '版本号' })
  @Column({ type: 'int', name: 'version', comment: '版本号' })
  public version: number;

  @ApiProperty({ type: String, description: '审核标准' })
  @Column({ type: 'text', name: 'standards', comment: '审核标准（自由文本）' })
  public standards: string;

  @ApiProperty({ description: '风险分类（JSON 数组）' })
  @Column({ type: 'json', name: 'categories', comment: '风险分类（JSON 数组：key/name/level/description）' })
  public categories: AuditRuleCategory[];

  @ApiProperty({ type: String, description: '版本说明', required: false })
  @Column({ type: 'varchar', name: 'note', length: 500, nullable: true, comment: '版本说明' })
  public note: string;

  @ApiProperty({ type: String, description: '是否生效（0 否 1 是）' })
  @Column({ type: 'char', name: 'is_active', length: 1, default: '0', comment: '是否生效（0 否 1 是）' })
  public isActive: string;

  @ApiProperty({ type: String, description: '创建者' })
  @Column({ type: 'varchar', name: 'create_by', length: 64, default: '', comment: '创建者' })
  public createBy: string;

  @ApiProperty({ type: Date, description: '创建时间' })
  @CreateDateColumn({ type: 'datetime', name: 'create_time', default: null, comment: '创建时间' })
  public createTime: Date;
}
