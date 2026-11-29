import { Controller, Get, Post, Body, Query, UploadedFile, UseInterceptors, HttpCode, Delete, Param } from '@nestjs/common';
import { UploadService } from './upload.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBody } from '@nestjs/swagger';
import { FileUploadDto } from './dto/index';
import { ResultData } from 'src/common/utils/result';
import { User, UserDto } from 'src/module/system/user/user.decorator';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { UPLOAD_MAX_SIZE_BYTES } from 'src/common/constant/index';

@ApiTags('通用-文件上传')
@Controller('common/upload')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  @Get('/list')
  @RequirePermission('post:file:list')
  findAll(@Query() query: any) { return this.uploadService.findAll(query); }

  @Get('/exts')
  @RequirePermission('post:file:list')
  findExts() { return this.uploadService.findExts(); }

  @Delete(':ids')
  @RequirePermission('post:file:remove')
  remove(@Param('ids') ids: string) { return this.uploadService.remove(ids.split(',')); }

  /**
   * 文件上传
   * @param file
   * @param body
   * @returns
   */
  @ApiOperation({
    summary: '文件上传',
  })
  @ApiBody({
    type: FileUploadDto,
    required: true,
  })
  @HttpCode(200)
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_MAX_SIZE_BYTES } }))
  async singleFileUpload(@UploadedFile() file: Express.Multer.File, @Body() body: FileUploadDto, @User() user?: UserDto) {
    // path 已由 FileUploadDto 校验（可选，缺省时服务端落到 uploads 目录）
    const customPath = body.path;

    // 从用户信息中获取作者名（如果有登录用户）
    const authorName = user?.user?.nickName || user?.user?.userName;

    const res = await this.uploadService.singleFileUpload(file, customPath, authorName);
    // 服务层校验失败（如超限）时返回的是失败信封，直接透传，避免 ok() 把失败包进外层成功
    if (res?.code && res.code !== 200) {
      return res;
    }
    return ResultData.ok(res);
  }
}
