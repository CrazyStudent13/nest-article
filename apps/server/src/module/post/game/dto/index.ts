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

  @ApiProperty({ required: false, description: '别名（多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliases?: string;

  @ApiProperty({ required: false, description: '平台（多个用逗号分隔）' })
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
  @ApiProperty({ required: false, description: '游戏名称（模糊搜索，同时匹配别名）' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ required: false, description: '数据状态（0 正常 1 停用）' })
  @IsOptional()
  @IsIn(['0', '1'])
  status?: string;
}