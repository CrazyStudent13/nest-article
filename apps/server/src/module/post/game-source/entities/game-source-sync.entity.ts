import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import type { GameSyncAutoFilledItem, GameSyncConflictItem, GameSyncTriggerType } from '@nest-article/shared';

/**
 * 游戏资料同步记录（每次单游戏同步的暂存快照与冲突处理结果）
 * 对应数据库表：post_game_source_sync
 */
@Entity('post_game_source_sync', { comment: '游戏资料同步记录' })
export class GameSourceSyncEntity {
  @ApiProperty({ type: Number, description: '同步记录ID' })
  @PrimaryGeneratedColumn({ name: 'id', comment: '同步记录ID' })
  public id: number;

  @ApiProperty({ type: Number, description: '游戏ID' })
  @Index('idx_game_sync_game')
  @Column({ type: 'int', name: 'game_id', comment: '游戏ID' })
  public gameId: number;

  @ApiProperty({ type: String, description: '游戏名称快照' })
  @Column({ type: 'varchar', name: 'game_name', length: 128, default: '', comment: '游戏名称快照' })
  public gameName: string;

  @ApiProperty({ type: String, description: '游戏图标快照', required: false })
  @Column({ type: 'varchar', name: 'game_icon', length: 255, nullable: true, comment: '游戏图标快照' })
  public gameIcon: string | null;

  @ApiProperty({ type: String, description: '资料来源（steam）' })
  @Column({ type: 'varchar', name: 'source', length: 32, default: 'steam', comment: '资料来源' })
  public source: string;

  @ApiProperty({ type: String, description: '来源匹配键（Steam AppID）', required: false })
  @Column({ type: 'varchar', name: 'source_key', length: 64, nullable: true, comment: '来源匹配键（Steam AppID）' })
  public sourceKey: string | null;

  @ApiProperty({ type: String, description: '触发方式（manual 手动 / schedule 定时）' })
  @Column({ type: 'varchar', name: 'trigger_type', length: 16, default: 'manual', comment: '触发方式（manual/schedule）' })
  public triggerType: GameSyncTriggerType;

  @ApiProperty({ type: String, description: '同步状态（success/failed）' })
  @Column({ type: 'varchar', name: 'status', length: 16, default: 'success', comment: '同步状态（success/failed）' })
  public status: 'success' | 'failed';

  @ApiProperty({ type: String, description: '失败原因', required: false })
  @Column({ type: 'varchar', name: 'error_message', length: 500, nullable: true, comment: '失败原因' })
  public errorMessage: string | null;

  @ApiProperty({ type: Array, description: '自动补齐字段列表', required: false })
  @Column({ type: 'json', name: 'auto_filled', nullable: true, comment: '自动补齐字段列表' })
  public autoFilled: GameSyncAutoFilledItem[] | null;

  @ApiProperty({ type: Array, description: '冲突字段列表（含待处理/采用/忽略状态）', required: false })
  @Column({ type: 'json', name: 'conflicts', nullable: true, comment: '冲突字段列表' })
  public conflicts: GameSyncConflictItem[] | null;

  @ApiProperty({ type: String, description: '操作人' })
  @Column({ type: 'varchar', name: 'operator', length: 64, default: '', comment: '操作人' })
  public operator: string;

  @ApiProperty({ type: Date, description: '同步时间', required: false })
  @Index('idx_game_sync_synced')
  @Column({ type: 'datetime', name: 'synced_at', nullable: true, comment: '同步时间' })
  public syncedAt: Date | null;

  @ApiProperty({ type: Date, description: '创建时间' })
  @CreateDateColumn({ type: 'datetime', name: 'create_time', comment: '创建时间' })
  public createTime: Date;
}
