import { IsString, IsNumber, IsOptional, IsEnum, Length, IsDateString, IsInt, Min, Max } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { PagingDto } from 'src/common/dto/index';
import { Transform } from 'class-transformer';
import { AuditStatusEnum, PublishStatusEnum } from '@nest-acticle/shared';

// 枚举取值定义收敛到共享契约包，保持与文章 dto 相同的单一来源
export { AuditStatusEnum, PublishStatusEnum };

export class CreatePostSubjectDto {
  @ApiProperty({ required: true, description: '专栏标题' })
  @IsString()
  @Length(1, 64)
  title: string;

  @ApiProperty({ required: false, description: '专栏简介' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  desc?: string;

  @ApiProperty({ required: false, description: '专栏封面' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  cover?: string;

  @ApiProperty({ required: false, description: '作者昵称' })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  author?: string;

  @ApiProperty({ required: false, description: '发布状态', enum: PublishStatusEnum })
  @IsOptional()
  @IsEnum(PublishStatusEnum)
  publishStatus?: string;

  @ApiProperty({ required: false, description: '审核状态（仅后台专栏管理角色可写，普通用户提交会被忽略）', enum: AuditStatusEnum })
  @IsOptional()
  @IsEnum(AuditStatusEnum)
  auditStatus?: string;

  @ApiProperty({ required: false, description: '定时发布时间（ISO 8601 日期字符串）' })
  @IsOptional()
  @IsDateString()
  scheduledPublishTime?: string;

  @ApiProperty({ required: false, description: '排序' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  sort?: number;
}

export class UpdatePostSubjectDto extends CreatePostSubjectDto {
  @ApiProperty({ required: true, description: '专栏ID' })
  @IsNumber()
  id: number;
}

export class ListPostSubjectDto extends PagingDto {
  @ApiProperty({ required: false, description: '专栏标题' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiProperty({ required: false, description: '创建者用户ID' })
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
}
