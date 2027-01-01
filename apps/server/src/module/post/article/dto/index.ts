import { IsString, IsNumber, IsOptional, IsEnum, IsBoolean, IsArray, ArrayNotEmpty, IsInt, Min } from 'class-validator';
import { ApiProperty, OmitType } from '@nestjs/swagger';
import { PagingDto } from 'src/common/dto/index';
import { Transform } from 'class-transformer';
import { ArticleSourceEnum, AuditStatusEnum, PublishStatusEnum } from '@nest-article/shared';

// 发布/审核状态与文章来源枚举收敛到共享契约包，server 与前端共用同一份取值定义
export { ArticleSourceEnum, AuditStatusEnum, PublishStatusEnum };

/**
 * 创建文章 DTO
 */
export class CreatePostArticleDto {
  @ApiProperty({ required: true, description: '文章标题' })
  @IsString()
  title: string;

  @ApiProperty({ required: false, description: '文章简介' })
  @IsOptional()
  @IsString()
  desc?: string;

  @ApiProperty({ required: false, description: '专栏ID（无可用专栏时可省略，落库为 0 表示未归类）' })
  @IsOptional()
  @IsNumber()
  subjectId?: number;

  @ApiProperty({ required: false, description: '游戏ID（可省略，落库为 0 表示未关联；游戏库为全局目录，任何作者可关联）' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  gameId?: number;

  @ApiProperty({ required: false, description: '文章内容' })
  @IsOptional()
  @IsString()
  content?: string;

  @ApiProperty({ required: false, description: '封面图片' })
  @IsOptional()
  @IsString()
  cover?: string;

  @ApiProperty({ required: false, description: '作者昵称' })
  @IsOptional()
  @IsString()
  author?: string;

  @ApiProperty({ required: false, description: '文章来源', enum: ArticleSourceEnum })
  @IsOptional()
  @IsEnum(ArticleSourceEnum)
  source?: string;

  /**
   * 发布状态/审核状态/发布时间/点赞数/阅读数/评论数不在创建可写 DTO 内：
   * 创建时由 service 写死，计数由点赞/评论事务维护，
   * 防止请求体伪造状态绕过审核（mass assignment）；更新路径的状态编辑见 UpdatePostArticleDto
   */

  /**
   * 管理端「存草稿」标记（2026-11-30）：isDraft=true 时落草稿（publish_status=0、
   * audit_status=0、publish_time 为 null）。文章审核上线后注册用户创建的文章一律落草稿
   * （在创作者中心编辑并提交审核），isDraft 只对管理角色有意义——
   * 持 post:article:publish 的角色缺省免审直发，传 isDraft=true 才落草稿。
   * publishStatus/auditStatus 依旧不收请求体，isDraft 是布尔标记，无法携带伪造的状态值
   */
  @ApiProperty({
    required: false,
    description: '是否存为草稿（管理端专用，需 post:article:publish 权限）：true 落草稿态且不落发布时间，缺省免审直发；注册用户创建的文章一律为草稿',
  })
  @IsOptional()
  @IsBoolean()
  isDraft?: boolean;

  /**
   * 定时发布时间：第一期不消费（保留字段兼容管理端编辑器既有表单）。定时发布走提交审核
   * （SubmitArticleAuditDto.scheduledPublishTime，随审核记录冻结）；create / update 在服务端剥离此字段，
   * 管理端直发定时的打通见第二期
   */
  @ApiProperty({ required: false, description: '定时发布时间（当前不生效：定时发布请走提交审核的 scheduledPublishTime）' })
  @IsOptional()
  scheduledPublishTime?: Date;

  @ApiProperty({ required: false, description: '排序' })
  @IsOptional()
  @IsNumber()
  sort?: number;
}

/**
 * 更新文章 DTO
 */
export class UpdatePostArticleDto extends CreatePostArticleDto {
  @ApiProperty({ required: true, description: '文章ID' })
  @IsNumber()
  id: number;

  // 发布状态有条件放开（管理端抽屉/创作者中心上下架共用本端点），service 按权限串把关：
  // - 持 post:article:publish 的管理角色可任意流转（直接发布 = 免审直发，自动留通过记录）
  // - 作者仅能对自己的文章做已发布↔已下架自管理，重新上架要求当前内容已有通过结论；
  //   举报下架的文章不能自行恢复发布
  // 进入「已发布」的另一个入口是审核记录被人工通过（/post/article/audit/review）。
  // auditStatus 已不在可写 DTO 内（2026-12 文章审核上线）：审核结论只随审核记录流转，
  // 文章表上的审核四列是缓存；publishTime 依旧不收请求体（服务端按发布状态落值）
  // isDraft 随 Create 继承入参但仅在创建时生效：update() 服务端剥离，更新路径不能借它改状态
  @ApiProperty({ required: false, description: '发布状态（0 草稿 1 待发布 2 已发布 3 已下架），按权限校验后生效', enum: PublishStatusEnum })
  @IsOptional()
  @IsEnum(PublishStatusEnum)
  publishStatus?: string;
}

/**
 * 批量设置文章专栏归属 DTO（专栏侧「管理文章」弹窗：勾选加入，取消勾选移出）
 * subjectId=0 表示移出专栏；articleIds 只允许本人的未删除文章（服务端二次校验归属）
 */
export class UpdateArticleSubjectDto {
  @ApiProperty({ required: true, description: '目标专栏ID（0 表示移出专栏）' })
  @Transform(({ value }) => (value === '' || value === undefined || value === null ? undefined : parseInt(value, 10)))
  @IsNumber()
  @Min(0)
  subjectId: number;

  @ApiProperty({ required: true, type: [Number], description: '文章ID列表' })
  @IsArray()
  @ArrayNotEmpty({ message: '请选择文章' })
  @IsInt({ each: true })
  articleIds: number[];
}

/**
 * 文章列表查询 DTO
 */
export class ListPostArticleDto extends PagingDto {
  @ApiProperty({ required: false, description: '文章标题（模糊搜索）' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiProperty({ required: false, description: '专栏ID' })
  @IsOptional()
  @Transform(({ value }) => (value ? parseInt(value, 10) : undefined))
  @IsNumber()
  subjectId?: number;

  @ApiProperty({ required: false, description: '游戏ID' })
  @IsOptional()
  @Transform(({ value }) => (value ? parseInt(value, 10) : undefined))
  @IsNumber()
  gameId?: number;

  @ApiProperty({ required: false, description: '作者用户ID' })
  @IsOptional()
  @Transform(({ value }) => (value ? parseInt(value, 10) : undefined))
  @IsNumber()
  userId?: number;

  @ApiProperty({ required: false, description: '发布状态', enum: PublishStatusEnum })
  @IsOptional()
  @IsEnum(PublishStatusEnum)
  publishStatus?: string;

  @ApiProperty({ required: false, description: '审核状态', enum: AuditStatusEnum })
  @IsOptional()
  @IsEnum(AuditStatusEnum)
  auditStatus?: string;

  @ApiProperty({ required: false, description: '文章来源', enum: ArticleSourceEnum })
  @IsOptional()
  @IsEnum(ArticleSourceEnum)
  source?: string;
}

/**
 * 文章详情 DTO
 */
export class DetailPostArticleDto {
  @ApiProperty({ required: true, description: '文章ID' })
  @IsNumber()
  id: number;
}
