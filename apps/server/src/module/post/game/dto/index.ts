import { IsString, IsNumber, IsOptional, IsInt, IsIn, Length, Matches, Min, Max, ValidateIf } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { PagingDto } from 'src/common/dto/index';
import { Transform } from 'class-transformer';

export class CreatePostGameDto {
  @ApiProperty({ required: true, description: '游戏名称' })
  @IsString()
  @Length(1, 128)
  name: string;

  @ApiProperty({ required: false, description: '封面' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  cover?: string;

  @ApiProperty({ required: false, description: '游戏图标（方形小图）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  icon?: string;

  @ApiProperty({ required: false, description: '别名（多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliases?: string;

  @ApiProperty({ required: false, description: '发售平台（售卖商店，字典 game_platform 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  platforms?: string;

  @ApiProperty({ required: false, description: '发售日期（YYYY-MM-DD，空串表示未定）' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: '发售日期格式须为 YYYY-MM-DD' })
  @ValidateIf((o) => !!o.releaseDate)
  releaseDate?: string;

  @ApiProperty({ required: false, description: '商店或官网链接（http/https）' })
  @IsOptional()
  @IsString()
  @Length(0, 512)
  @ValidateIf((o) => !!o.storeUrl)
  @Matches(/^https?:\/\/\S+$/, { message: '商店链接须以 http:// 或 https:// 开头' })
  storeUrl?: string;

  @ApiProperty({ required: false, description: '原名' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  originalName?: string;

  @ApiProperty({ required: false, description: '官方译名' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  officialName?: string;

  @ApiProperty({ required: false, description: '英文名' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  englishName?: string;

  @ApiProperty({ required: false, description: '类型（字典 game_genre 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  genres?: string;

  @ApiProperty({ required: false, description: '年龄判定（字典 game_age_rating 值）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  ageRating?: string;

  @ApiProperty({ required: false, description: '支持语言（字典 game_language 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  languages?: string;

  @ApiProperty({ required: false, description: '游戏容量（如 1.12 GB）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  fileSize?: string;

  @ApiProperty({ required: false, description: '版本号（如 v1.0）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  version?: string;

  @ApiProperty({ required: false, description: '发行商' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  publisher?: string;

  @ApiProperty({ required: false, description: '开发商' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  developer?: string;

  @ApiProperty({ required: false, description: '游戏简介' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  description?: string;

  @ApiProperty({ required: false, description: '排序' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  sort?: number;

  @ApiProperty({ required: false, description: '数据状态（0 正常 1 停用）' })
  @IsOptional()
  @IsIn(['0', '1'])
  status?: string;
}

export class UpdatePostGameDto extends CreatePostGameDto {
  @ApiProperty({ required: true, description: '游戏ID' })
  @IsNumber()
  id: number;
}

export class ListPostGameDto extends PagingDto {
  @ApiProperty({ required: false, description: '游戏名称（模糊搜索，同时匹配别名、原名、英文名）' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ required: false, description: '数据状态（0 正常 1 停用）' })
  @IsOptional()
  @IsIn(['0', '1'])
  status?: string;

  @ApiProperty({ required: false, description: '类型（字典值，包含匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @ValidateIf((o) => !!o.genres)
  genres?: string;

  @ApiProperty({ required: false, description: '发售平台（字典值，包含匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @ValidateIf((o) => !!o.platforms)
  platforms?: string;

  @ApiProperty({ required: false, description: '年龄判定（字典值，精确匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  @ValidateIf((o) => !!o.ageRating)
  ageRating?: string;

  @ApiProperty({ required: false, description: '支持语言（字典值，包含匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @ValidateIf((o) => !!o.languages)
  languages?: string;

  @ApiProperty({ required: false, description: '发售日期起（YYYY-MM-DD，含当天）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ValidateIf((o) => !!o.releaseDateBegin)
  releaseDateBegin?: string;

  @ApiProperty({ required: false, description: '发售日期止（YYYY-MM-DD，含当天）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ValidateIf((o) => !!o.releaseDateEnd)
  releaseDateEnd?: string;

  @ApiProperty({ required: false, description: '录入时间起（YYYY-MM-DD 或完整时间，含当天起）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/)
  @ValidateIf((o) => !!o.createTimeBegin)
  createTimeBegin?: string;

  @ApiProperty({ required: false, description: '录入时间止（YYYY-MM-DD 或完整时间，纯日期自动含当天收尾）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/)
  @ValidateIf((o) => !!o.createTimeEnd)
  createTimeEnd?: string;
}