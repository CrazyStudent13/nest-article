import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';

/**
 * 评论点赞实体类
 * 对应数据库表：post_comment_like
 * 一人对一条评论只能有一条点赞记录（uk_comment_user 唯一索引），取消点赞物理删除；
 * 点赞数不落冗余列，展示时读时 COUNT（同粉丝数口径）——删记录不需要回减计数
 */
@Entity('post_comment_like', { comment: '评论点赞库' })
@Index('uk_comment_user', ['commentId', 'userId'], { unique: true })
export class PostCommentLikeEntity {
  @ApiProperty({ type: Number, description: '评论点赞 id' })
  @PrimaryGeneratedColumn({ name: 'id', comment: '评论点赞 id' })
  public id: number;

  @ApiProperty({ type: Number, description: '被点赞的评论 id' })
  @Column({ type: 'int', name: 'comment_id', comment: '被点赞的评论 id' })
  public commentId: number;

  @ApiProperty({ type: Number, description: '点赞用户ID' })
  @Column({ type: 'int', name: 'user_id', comment: '点赞用户ID' })
  public userId: number;

  @ApiProperty({ type: Date, description: '点赞时间' })
  // precision 3 → datetime(3) 毫秒粒度：此列为互动通知未读水位比较列（create_time > read_time），
  // 秒级粒度会使 markRead 同秒互动被严格 > 永久排除
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'create_time', comment: '点赞时间' })
  public createTime: Date;
}
