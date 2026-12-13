import { IsIn, IsOptional, IsString, IsNumber, Length, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { PagingDto } from 'src/common/dto/index';
import type { LikeType } from '@nest-article/shared';

/**
 * 点赞管理列表查询 DTO（管理端）：文章赞与评论赞并成一条时间线
 * 类型字面量统一来自 shared 的 LikeType（管理端 LikeQueryParams / LikeAdminItem 同源），不在 server 再抄一份
 */
export class ListLikeDto extends PagingDto {
  @ApiProperty({ required: false, description: '点赞类型：all 全部（文章赞 + 评论赞）/ article 文章赞 / comment 评论赞，缺省 all' })
  @IsOptional()
  @IsIn(['all', 'article', 'comment'])
  type?: 'all' | LikeType;

  @ApiProperty({ required: false, description: '关键字（模糊搜索：文章标题 + 被点赞评论的内容，任一命中即出；文章赞只比标题）' })
  @IsOptional()
  @IsString()
  @Length(0, 100)
  keyword?: string;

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
