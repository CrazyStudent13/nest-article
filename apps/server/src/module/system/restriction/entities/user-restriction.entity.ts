import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * 用户发言处罚记录（禁评 / 禁言）
 * 一行 = 一次处罚；不软删，历史保留。是否生效由 revoked_at 与 end_time 实时推导：
 * - revoked_at 非空：已解除 / 被同档顺延或升级的新处罚替代；
 * - revoked_at 为空且 end_time 为空：永久生效；
 * - revoked_at 为空且 end_time <= NOW()：已到期（无需定时任务改状态）。
 * 同一用户同一时刻至多一条生效记录，由 UserRestrictionService 在事务内关旧插新保证。
 */
@Entity('sys_user_restriction', { comment: '用户发言处罚记录表' })
@Index('idx_restriction_user', ['userId', 'revokedAt', 'endTime'])
@Index('idx_restriction_source', ['source', 'sourceId'])
export class UserRestrictionEntity {
  @PrimaryGeneratedColumn({ type: 'int', name: 'id', comment: '处罚记录ID' })
  public id: number;

  @Column({ type: 'int', name: 'user_id', comment: '被处罚用户ID' })
  public userId: number;

  @Column({ type: 'varchar', name: 'type', length: 16, comment: '处罚类型（comment 禁评 / mute 禁言）' })
  public type: string;

  @Column({ type: 'varchar', name: 'reason', length: 255, comment: '对用户展示的处罚原因' })
  public reason: string;

  @Column({ type: 'datetime', precision: 3, name: 'start_time', comment: '生效时间（毫秒粒度）' })
  public startTime: Date;

  @Column({ type: 'datetime', precision: 3, name: 'end_time', nullable: true, default: null, comment: '到期时间（NULL=永久）' })
  public endTime: Date | null;

  @Column({ type: 'int', name: 'granted_by', comment: '操作管理员用户ID' })
  public grantedBy: number;

  @Column({ type: 'varchar', name: 'source', length: 16, default: 'manual', comment: '来源（manual 手动 / report 举报处理）' })
  public source: string;

  @Column({ type: 'int', name: 'source_id', nullable: true, default: null, comment: '来源举报单ID（source=report 时）' })
  public sourceId: number | null;

  @Column({ type: 'datetime', precision: 3, name: 'revoked_at', nullable: true, default: null, comment: '提前解除 / 被新处罚替代时间' })
  public revokedAt: Date | null;

  @Column({ type: 'int', name: 'revoked_by', nullable: true, default: null, comment: '解除 / 替代操作人用户ID' })
  public revokedBy: number | null;

  @Column({ type: 'varchar', name: 'revoke_reason', length: 255, nullable: true, default: null, comment: '解除或替代原因' })
  public revokeReason: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'create_time', comment: '记录创建时间（毫秒粒度）' })
  public createTime: Date;
}
