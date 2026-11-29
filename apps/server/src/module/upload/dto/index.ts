import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, Matches } from 'class-validator';

/**
 * 存储路径约束：仅允许字母数字、下划线、中划线、斜杠，阻断空路径与 ../ 路径穿越
 */
const PATH_PATTERN = /^[a-zA-Z0-9_/-]{1,50}$/;

/** multipart 表单里的空字符串统一转为 undefined，让 @IsOptional 生效 */
const emptyToUndefined = ({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

export class FileUploadDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file: any;

  @ApiProperty({
    type: 'string',
    required: false,
    description: '文件存储路径（如：avatar、article、document），缺省时服务端落到 uploads 目录',
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(PATH_PATTERN, { message: 'path 仅允许字母数字、下划线、中划线、斜杠，长度 1-50' })
  path: string;
}
