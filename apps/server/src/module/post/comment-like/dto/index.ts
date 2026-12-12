import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Length, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { PagingDto } from 'src/common/dto/index';

/**
 * 评论点赞管理列表查询 DTO（管理端）
 */
export class ListCommentLikeDto extends PagingDto {
  @ApiProperty({ required: false, description: '文章标题（模糊搜索，联 post_article）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  title?: string;

  @ApiProperty({ required: false, description: '被点赞评论的内容（模糊搜索，联 post_comment）' })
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
 * 收到的评论赞列表查询 DTO（通知中心「赞和收藏」栏）
 * 排序固定按点赞时间倒序，无额外筛选
 */
export class ListMyCommentLikeDto extends PagingDto {}

/**
 * 批量点赞状态查询 DTO：当前用户在一批评论中已赞过的评论 id
 * ids 支持逗号分隔（?ids=1,2,3）或重复参数；非法项静默剔除，剔空后按校验失败处理
 */
export class CommentLikeStatusDto {
  @ApiProperty({ required: true, description: '评论 id 列表（逗号分隔，1-500 个）' })
  @Transform(({ value }) => {
    const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
    return raw.map((item) => parseInt(String(item), 10)).filter((item) => Number.isInteger(item) && item > 0);
  })
  @IsArray()
  @ArrayMinSize(1, { message: '评论 id 列表不能为空' })
  @ArrayMaxSize(500, { message: '一次最多查询 500 条评论' })
  @IsInt({ each: true })
  @Min(1, { each: true })
  ids: number[];
}
