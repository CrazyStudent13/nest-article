import { IsIn, IsOptional, IsString, IsNumber, Length, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { PagingDto } from 'src/common/dto/index';

/** 点赞记录的类型（管理列表行上的 likeType）：文章赞 / 评论赞 */
export type LikeType = 'article' | 'comment';

/**
 * 点赞管理列表查询 DTO（管理端）：文章赞与评论赞并成一条时间线
 */
export class ListLikeDto extends PagingDto {
  @ApiProperty({ required: false, description: '点赞类型：all 全部（文章赞 + 评论赞）/ article 文章赞 / comment 评论赞，缺省 all' })
  @IsOptional()
  @IsIn(['all', 'article', 'comment'])
  type?: 'all' | LikeType;

  @ApiProperty({ required: false, description: '文章标题（模糊搜索，联 post_article）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  title?: string;

  @ApiProperty({ required: false, description: '被点赞评论的内容（模糊搜索，联 post_comment；文章赞不参与该筛选）' })
  @IsOptional()
  @IsString()
  @Length(0, 100)
  content?: string;

  @ApiProperty({ required: false, description: '点赞人昵称（模糊搜索，联 sys_user）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  nickName?: string;
}

/**
 * 我的/收到的点赞列表查询 DTO（个人空间点赞栏与通知中心赞和收藏栏共用）
 * 排序固定按点赞时间，方向走 PagingDto.isAsc（ascending/descending）
 */
export class ListMyLikeDto extends PagingDto {
  @ApiProperty({ required: false, description: '文章标题（模糊搜索）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  title?: string;
}

/**
 * 他人点赞列表查询 DTO（公开：个人空间点赞栏对访客开放，同掘金「赞」栏）
 */
export class ListGuestLikeDto extends ListMyLikeDto {
  @ApiProperty({ required: true, description: '空间主人的用户ID' })
  @Transform(({ value }) => (value ? parseInt(value, 10) : undefined))
  @IsNumber()
  @Min(1)
  userId: number;
}
