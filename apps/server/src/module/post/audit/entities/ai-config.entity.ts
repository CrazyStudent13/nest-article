import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';

/**
 * AI 辅助审核接入配置实体（单行表，id 固定 1）
 * 对应数据库表：post_ai_audit_config
 *
 * 密钥加密后落库（AES-256-GCM，密钥由 AI_AUDIT_SECRET 或 JWT_SECRETKEY 派生），
 * 接口只回显掩码；环境变量仍作为兜底，优先级：数据库配置（启用且有密钥） > 环境变量 > 未启用。
 */
@Entity('post_ai_audit_config', {
  comment: 'AI 辅助审核接入配置库（单行）',
})
export class PostAiAuditConfigEntity {
  @ApiProperty({ type: Number, description: '配置ID（固定 1）' })
  @PrimaryColumn({ type: 'int', name: 'id', comment: '固定 1（单行配置）' })
  public id: number;

  @ApiProperty({ type: String, description: '是否启用（0 否 1 是）' })
  @Column({ type: 'char', name: 'enabled', length: 1, default: '0', comment: '是否启用（0 否 1 是）' })
  public enabled: string;

  @ApiProperty({ type: String, description: '接口地址' })
  @Column({ type: 'varchar', name: 'base_url', length: 255, default: '', comment: 'OpenAI 兼容接口地址' })
  public baseUrl: string;

  @ApiProperty({ type: String, description: '模型名' })
  @Column({ type: 'varchar', name: 'model', length: 64, default: '', comment: '模型名' })
  public model: string;

  @ApiProperty({ type: String, description: '加密后的 API Key' })
  @Column({ type: 'varchar', name: 'api_key_cipher', length: 1024, default: '', comment: '加密后的 API Key（AES-256-GCM）' })
  public apiKeyCipher: string;

  @ApiProperty({ type: String, description: 'API Key 末四位（展示用）' })
  @Column({ type: 'varchar', name: 'api_key_last4', length: 8, default: '', comment: 'API Key 末四位（掩码展示）' })
  public apiKeyLast4: string;

  @ApiProperty({ type: Number, description: '单次请求超时（毫秒）' })
  @Column({ type: 'int', name: 'timeout_ms', default: 60000, comment: '单次请求超时（毫秒）' })
  public timeoutMs: number;

  @ApiProperty({ type: String, description: '附加请求体（JSON 字符串）' })
  @Column({ type: 'varchar', name: 'extra_body', length: 500, default: '', comment: '附加请求体（JSON 字符串）' })
  public extraBody: string;

  @ApiProperty({ type: Number, description: '送审正文上限（字符数）' })
  @Column({ type: 'int', name: 'max_input_chars', default: 20000, comment: '送审正文上限（字符数）' })
  public maxInputChars: number;

  @ApiProperty({ type: Number, description: '后台分析轮询间隔（毫秒）' })
  @Column({ type: 'int', name: 'poll_ms', default: 15000, comment: '后台分析轮询间隔（毫秒）' })
  public pollMs: number;

  @ApiProperty({ type: String, description: '最后修改人' })
  @Column({ type: 'varchar', name: 'update_by', length: 64, default: '', comment: '最后修改人' })
  public updateBy: string;

  @ApiProperty({ type: Date, description: '最后修改时间' })
  @UpdateDateColumn({ type: 'datetime', name: 'update_time', comment: '最后修改时间' })
  public updateTime: Date;
}
