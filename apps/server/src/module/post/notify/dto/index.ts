import { IsIn, IsOptional, IsArray, IsInt, IsString, ArrayMaxSize, Length, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { PagingDto } from 'src/common/dto/index';

/**
 * 标记已读 DTO（互动分类水位打点）
 * 通知中心逐栏清零：带 category 只推该分类水位，缺省=全部互动分类一次推平；
 * 系统通知不走水位（逐条已读见 MarkNoticesDto）
 */
export class MarkReadDto {
  @ApiProperty({ required: false, enum: ['comment', 'like', 'collect', 'follow', 'update'], description: '通知分类（缺省标记全部互动分类）' })
  @IsOptional()
  @IsIn(['comment', 'like', 'collect', 'follow', 'update'], { message: '通知分类仅支持 comment/like/collect/follow/update' })
  category?: string;
}

/**
 * 更新通知列表查询 DTO（分页 + 关键字）
 * keyword 同时匹配文章标题、作者当前昵称与发布时冗余的作者名
 */
export class UpdateListDto extends PagingDto {
  @ApiProperty({ required: false, description: '文章标题或作者昵称（模糊搜索）' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  keyword?: string;
}

/**
 * 系统通知逐条已读 DTO（进系统通知栏标当前页、进详情页标单条）
 */
export class MarkNoticesDto {
  @ApiProperty({ required: true, type: [Number], description: '系统通知 id 列表（最多 100 条）' })
  @Type(() => Number)
  @IsArray()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  noticeIds: number[];
}
