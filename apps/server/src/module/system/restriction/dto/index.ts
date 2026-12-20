import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Length, Min } from 'class-validator';
import {
  UserRestrictionDurationEnum,
  UserRestrictionStatusEnum,
  UserRestrictionTypeEnum,
} from '@nest-article/shared';
import { PagingDto } from 'src/common/dto/index';

/**
 * 新增处罚载荷（POST /system/restriction，也作为举报处理联动的内置入参）
 */
export class GrantUserRestrictionDto {
  @ApiProperty({ required: true, description: '被处罚用户ID（仅注册会员）' })
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  userId: number;

  @ApiProperty({ required: true, enum: UserRestrictionTypeEnum, description: 'comment 禁评（轻档，仅拦评论/回复） / mute 禁言（重档，同时拦文章专栏发布更新与审核提交）' })
  @IsEnum(UserRestrictionTypeEnum)
  type: string;

  @ApiProperty({ required: true, description: '对用户展示的处罚原因（必填，通知和前端提示都会明确展示）' })
  @IsString()
  @Length(1, 255)
  reason: string;

  @ApiProperty({ required: true, enum: UserRestrictionDurationEnum, description: '时长选项：1h/1d/7d/30d/permanent/custom' })
  @IsEnum(UserRestrictionDurationEnum)
  duration: string;

  @ApiProperty({ required: false, description: '自定义截止时间（ISO 8601，仅 duration=custom 时必填且必须晚于当前时间）' })
  @IsOptional()
  @IsDateString()
  endTime?: string;
}

export class RevokeUserRestrictionDto {
  @ApiProperty({ required: false, description: '解除原因（可选，会记录在历史与通知中）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  reason?: string;
}

export class ListUserRestrictionDto extends PagingDto {
  @ApiProperty({ required: false, description: '被处罚用户ID' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  userId?: number;

  @ApiProperty({ required: false, description: '被处罚用户关键词（昵称或登录账号，模糊）' })
  @IsOptional()
  @IsString()
  @Length(0, 50)
  keyword?: string;

  @ApiProperty({ required: false, description: '被处罚用户昵称（模糊）' })
  @IsOptional()
  @IsString()
  @Length(0, 50)
  nickName?: string;

  @ApiProperty({ required: false, description: '被处罚用户账号（模糊）' })
  @IsOptional()
  @IsString()
  @Length(0, 50)
  userName?: string;

  @ApiProperty({ required: false, enum: UserRestrictionTypeEnum, description: '处罚类型' })
  @IsOptional()
  @IsEnum(UserRestrictionTypeEnum)
  type?: string;

  @ApiProperty({ required: false, enum: UserRestrictionStatusEnum, description: '记录状态：active 生效中 / expired 已到期 / revoked 已解除或被替代' })
  @IsOptional()
  @IsEnum(UserRestrictionStatusEnum)
  status?: string;

  @ApiProperty({ required: false, description: '来源：manual 手动 / report 举报处理联动' })
  @IsOptional()
  @IsString()
  @Length(0, 16)
  source?: string;
}
