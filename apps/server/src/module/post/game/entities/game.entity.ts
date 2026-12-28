import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { BaseEntity } from 'src/common/entities/base';
import { ApiProperty } from '@nestjs/swagger';

/**
 * 游戏实体类
 * 对应数据库表：post_game
 *
 * 管理端维护的全局游戏目录：无归属用户、无发布/审核流程（区别于专栏），
 * 任何作者都可把文章关联到正常状态（delFlag='0' 且 status='0'）的游戏
 */
@Entity('post_game', {
  comment: '游戏库',
})
export class PostGameEntity extends BaseEntity {
  @ApiProperty({ type: Number, description: '游戏ID' })
  @PrimaryGeneratedColumn({ name: 'id', comment: '游戏ID' })
  public id: number;

  @ApiProperty({ type: String, description: '游戏名称' })
  @Column({ type: 'varchar', name: 'name', length: 128, comment: '游戏名称' })
  public name: string;

  @ApiProperty({ type: String, description: '封面', required: false })
  @Column({ type: 'varchar', name: 'cover', length: 255, nullable: true, comment: '封面' })
  public cover: string;

  @ApiProperty({ type: String, description: '别名（多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'aliases', length: 255, nullable: true, comment: '别名（多个用逗号分隔）' })
  public aliases: string;

  @ApiProperty({ type: String, description: '平台（多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'platforms', length: 128, nullable: true, comment: '平台（多个用逗号分隔）' })
  public platforms: string;

  @ApiProperty({ type: String, description: '发售日期（YYYY-MM-DD）', required: false })
  // 用 varchar 而非 date 列：TypeORM 按进程时区格式化 date，UTC 容器经 +08:00 连接读出的日期会少一天
  @Column({ type: 'varchar', name: 'release_date', length: 10, nullable: true, comment: '发售日期' })
  public releaseDate: string;

  @ApiProperty({ type: String, description: '商店或官网链接', required: false })
  @Column({ type: 'varchar', name: 'store_url', length: 512, nullable: true, comment: '商店或官网链接' })
  public storeUrl: string;

  @ApiProperty({ type: Number, description: '排序', required: false })
  @Column({ type: 'int', name: 'sort', nullable: true, comment: '排序' })
  public sort: number;

  /** 关联文章数量（非表列：列表/详情按文章表实时统计回填，guest 口径只计已发布文章） */
  public articleCount?: number;
}