import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';

/**
 * 专栏订阅实体类
 * 对应数据库表：post_subject_sub
 * 一人一专栏只能有一条订阅记录（uk_subject_user 唯一索引），退订物理删除；
 * 仅已发布专栏可被订阅，作者不能订阅自己的专栏
 */
@Entity('post_subject_sub', { comment: '专栏订阅库' })
@Index('uk_subject_user', ['subjectId', 'userId'], { unique: true })
export class PostSubjectSubEntity {
  @ApiProperty({ type: Number, description: '订阅记录 id' })
  @PrimaryGeneratedColumn({ name: 'id', comment: '订阅记录 id' })
  public id: number;

  @ApiProperty({ type: Number, description: '专栏 id' })
  @Column({ type: 'int', name: 'subject_id', comment: '专栏 id' })
  public subjectId: number;

  @ApiProperty({ type: Number, description: '订阅用户ID' })
  @Column({ type: 'int', name: 'user_id', comment: '订阅用户ID' })
  public userId: number;

  @ApiProperty({ type: Date, description: '订阅时间' })
  @CreateDateColumn({ type: 'datetime', name: 'create_time', comment: '订阅时间' })
  public createTime: Date;
}
