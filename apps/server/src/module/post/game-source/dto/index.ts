import { IsIn, IsInt, IsOptional, IsString, Length, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ResolveGameSyncConflictDto {
  @ApiProperty({ description: '同步记录 ID' })
  @IsInt()
  @Min(1)
  recordId: number;

  @ApiProperty({ required: false, description: '冲突字段名；不传表示处理该记录全部待处理冲突' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  field?: string;

  @ApiProperty({ enum: ['adopt', 'ignore'], description: '处理动作：adopt 采用抓取值 / ignore 忽略' })
  @IsIn(['adopt', 'ignore'])
  action: 'adopt' | 'ignore';
}
