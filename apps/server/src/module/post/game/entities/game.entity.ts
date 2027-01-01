import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { BaseEntity } from 'src/common/entities/base';
import { ApiProperty } from '@nestjs/swagger';
import type { GameStoreLink } from '@nest-article/shared';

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

  @ApiProperty({ type: String, description: '游戏主名称（前台与列表展示名）' })
  @Column({ type: 'varchar', name: 'name', length: 128, comment: '游戏主名称（展示名）' })
  public name: string;

  @ApiProperty({ type: String, description: '封面', required: false })
  @Column({ type: 'varchar', name: 'cover', length: 255, nullable: true, comment: '封面' })
  public cover: string;

  @ApiProperty({ type: String, description: '游戏图标（方形小图，用于列表缩略与外部应用对齐）', required: false })
  @Column({ type: 'varchar', name: 'icon', length: 255, nullable: true, comment: '游戏图标' })
  public icon: string;

  @ApiProperty({ type: String, description: '别名/译名（简体中文，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'aliases_zh_hans', length: 255, nullable: true, comment: '别名/译名（简体中文，多个用逗号分隔）' })
  public aliasesZhHans: string;

  @ApiProperty({ type: String, description: '别名/译名（繁体中文，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'aliases_zh_hant', length: 255, nullable: true, comment: '别名/译名（繁体中文，多个用逗号分隔）' })
  public aliasesZhHant: string;

  @ApiProperty({ type: String, description: '别名/译名（英文，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'aliases_en', length: 255, nullable: true, comment: '别名/译名（英文，多个用逗号分隔）' })
  public aliasesEn: string;

  @ApiProperty({ type: String, description: '别名/译名（日文，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'aliases_ja', length: 255, nullable: true, comment: '别名/译名（日文，多个用逗号分隔）' })
  public aliasesJa: string;

  @ApiProperty({ type: String, description: '别名/译名（韩文，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'aliases_ko', length: 255, nullable: true, comment: '别名/译名（韩文，多个用逗号分隔）' })
  public aliasesKo: string;

  @ApiProperty({ type: String, description: '发售平台（售卖商店，字典 game_platform 值，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'platforms', length: 128, nullable: true, comment: '发售平台（售卖商店，字典 game_platform，多个用逗号分隔）' })
  public platforms: string;

  @ApiProperty({ type: String, description: '发售日期（YYYY-MM-DD）', required: false })
  // 用 varchar 而非 date 列：TypeORM 按进程时区格式化 date，UTC 容器经 +08:00 连接读出的日期会少一天
  @Column({ type: 'varchar', name: 'release_date', length: 10, nullable: true, comment: '发售日期' })
  public releaseDate: string;

  @ApiProperty({ type: String, description: '首条商店链接（由 storeLinks 自动同步）', required: false })
  @Column({ type: 'varchar', name: 'store_url', length: 512, nullable: true, comment: '首条商店链接（由 store_links 首项同步）' })
  public storeUrl: string;

  @ApiProperty({ type: Array, description: '商店链接列表（[{platform, url}]）', required: false })
  @Column({ type: 'json', name: 'store_links', nullable: true, comment: '商店链接列表（[{platform, url}]）' })
  public storeLinks: GameStoreLink[] | null;

  @ApiProperty({ type: Number, description: 'Steam AppID（外部应用匹配键）', required: false })
  @Column({ type: 'int', name: 'steam_app_id', nullable: true, comment: 'Steam AppID（外部应用匹配键）' })
  public steamAppId: number;

  @ApiProperty({ type: String, description: 'DLsite 作品编号（外部来源匹配键，如 RJ01234567）', required: false })
  @Column({ type: 'varchar', name: 'dlsite_id', length: 32, nullable: true, comment: 'DLsite 作品编号（外部来源匹配键）' })
  public dlsiteId: string;

  @ApiProperty({ type: String, description: '首发名（游戏首发时的原始名称）', required: false })
  @Column({ type: 'varchar', name: 'original_name', length: 255, nullable: true, comment: '首发名（游戏首发原名）' })
  public originalName: string;

  @ApiProperty({ type: String, description: '类型（字典 game_genre 值，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'genres', length: 255, nullable: true, comment: '类型（字典 game_genre，多个用逗号分隔）' })
  public genres: string;

  @ApiProperty({ type: String, description: '年龄判定（字典 game_age_rating 值）', required: false })
  @Column({ type: 'varchar', name: 'age_rating', length: 32, nullable: true, comment: '年龄判定（字典 game_age_rating）' })
  public ageRating: string;

  @ApiProperty({ type: String, description: '支持语言（字典 game_language 值，多个用逗号分隔）', required: false })
  @Column({ type: 'varchar', name: 'languages', length: 128, nullable: true, comment: '支持语言（字典 game_language，多个用逗号分隔）' })
  public languages: string;

  @ApiProperty({ type: String, description: '游戏容量（如 1.12 GB）', required: false })
  @Column({ type: 'varchar', name: 'file_size', length: 32, nullable: true, comment: '游戏容量' })
  public fileSize: string;

  @ApiProperty({ type: String, description: '版本号（如 v1.0）', required: false })
  @Column({ type: 'varchar', name: 'version', length: 32, nullable: true, comment: '版本号' })
  public version: string;

  @ApiProperty({ type: String, description: '发行商', required: false })
  @Column({ type: 'varchar', name: 'publisher', length: 128, nullable: true, comment: '发行商' })
  public publisher: string;

  @ApiProperty({ type: String, description: '开发商', required: false })
  @Column({ type: 'varchar', name: 'developer', length: 128, nullable: true, comment: '开发商' })
  public developer: string;

  @ApiProperty({ type: String, description: '游戏简介（简体中文）', required: false })
  @Column({ type: 'text', name: 'description_zh_hans', nullable: true, comment: '游戏简介（简体中文）' })
  public descriptionZhHans: string;

  @ApiProperty({ type: String, description: '游戏简介（繁体中文）', required: false })
  @Column({ type: 'text', name: 'description_zh_hant', nullable: true, comment: '游戏简介（繁体中文）' })
  public descriptionZhHant: string;

  @ApiProperty({ type: String, description: '游戏简介（英文）', required: false })
  @Column({ type: 'text', name: 'description_en', nullable: true, comment: '游戏简介（英文）' })
  public descriptionEn: string;

  @ApiProperty({ type: String, description: '游戏简介（日文）', required: false })
  @Column({ type: 'text', name: 'description_ja', nullable: true, comment: '游戏简介（日文）' })
  public descriptionJa: string;

  @ApiProperty({ type: String, description: '游戏简介（韩文）', required: false })
  @Column({ type: 'text', name: 'description_ko', nullable: true, comment: '游戏简介（韩文）' })
  public descriptionKo: string;

  @ApiProperty({ type: Number, description: '排序', required: false })
  @Column({ type: 'int', name: 'sort', nullable: true, comment: '排序' })
  public sort: number;

  /** 关联文章数量（非表列：列表/详情按文章表实时统计回填，guest 口径只计已发布文章） */
  public articleCount?: number;

  /** 游戏简介解析值（非表列：按 lang 或默认回退链从 5 个语言列解析，服务端返回时挂载） */
  public description?: string | null;

  /** 全部语言别名/译名聚合串（非表列：兼容旧字段，服务端按语言列拼接返回） */
  public aliases?: string | null;
}
