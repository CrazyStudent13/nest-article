import { Injectable, Inject } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Like, In, Between, MoreThanOrEqual, LessThanOrEqual } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { SysUploadEntity } from './entities/upload.entity';
import { GenerateUUID } from 'src/common/utils/index';
import { UPLOAD_DEFAULT_ALLOWED_EXTS } from 'src/common/constant/index';
import path from 'path';
import { FileStorageFactory } from '../common/file-storage/file-storage.factory';
import { UploadResult } from '../common/file-storage/interfaces/file-storage.interface';

@Injectable()
export class UploadService {
  constructor(
    @InjectRepository(SysUploadEntity)
    private readonly sysUploadEntityRep: Repository<SysUploadEntity>,
    @Inject(ConfigService)
    private config: ConfigService,
    private readonly fileStorageFactory: FileStorageFactory,
  ) {}

  /**
   * 读取 yml 扩展名白名单（app.file.allowedExts，逗号分隔字符串或数组），未配置时回退默认名单
   */
  private getAllowedUploadExts(): string[] {
    const raw = this.config.get('app.file.allowedExts');
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' && raw.trim() ? raw.split(',') : [];
    const normalized = list
      .map((ext) => String(ext).trim().toLowerCase())
      .filter(Boolean)
      .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`));
    return normalized.length ? normalized : UPLOAD_DEFAULT_ALLOWED_EXTS;
  }

  /**
   * 扩展名白名单校验：不通过直接 throw BusinessException
   */
  private checkUploadExt(fileName: string): void {
    const ext = path.extname(fileName || '').toLowerCase();
    if (!ext) {
      throw new BusinessException(500, '文件缺少扩展名，已拒绝上传');
    }
    if (!this.getAllowedUploadExts().includes(ext)) {
      throw new BusinessException(500, `不支持的文件类型 '${ext}'，允许的类型：${this.getAllowedUploadExts().join(' ')}`);
    }
  }

  /**
   * 单文件上传
   * @param file
   * @param customPath 自定义存储路径
   * @param authorName 作者名称（可选，用于生成文件名）
   * @returns
   */
  async singleFileUpload(file: Express.Multer.File, customPath?: string, authorName?: string): Promise<UploadResult | any> {
    // 数值比较后再格式化展示：先 toFixed(2) 会变字符串且舍入（如 10.004MB 被舍成 10.00 放行）
    const fileSizeMb = file.size / 1024 / 1024;
    const maxSizeMb = Number(this.config.get('app.file.maxSize'));
    if (fileSizeMb > maxSizeMb) {
      throw new BusinessException(500, `文件大小不能超过${maxSizeMb}MB`);
    }

    // 扩展名白名单：拒绝 .html/.svg 等可内联执行类型，防止经静态服务造成存储型 XSS（头像上传复用此方法一并生效）
    this.checkUploadExt(file?.originalname);

    // 使用默认路径或自定义路径
    const storagePath = customPath || 'uploads';

    // 使用文件存储工厂统一处理上传，传递作者名
    const res = await this.fileStorageFactory.uploadFile(file.buffer, file.originalname, file.mimetype, storagePath, authorName);

    const uploadId = GenerateUUID();
    await this.sysUploadEntityRep.save({ uploadId, ...res, ext: path.extname(res.newFileName), size: file.size });
    return res;
  }

  async findAll(query: { pageNum?: number; pageSize?: number; fileName?: string; ext?: string; beginTime?: string; endTime?: string; orderByColumn?: string; isAsc?: string }) {
    const pageNum = Math.max(Number(query.pageNum) || 1, 1);
    const pageSize = Math.min(Math.max(Number(query.pageSize) || 10, 1), 100);
    const where: any = { delFlag: '0' };
    if (query.fileName) where.newFileName = Like(`%${query.fileName}%`);
    if (query.ext) where.ext = query.ext.startsWith('.') ? query.ext : `.${query.ext}`;
    // 时间区间支持单边查询
    if (query.beginTime && query.endTime) where.createTime = Between(query.beginTime, query.endTime);
    else if (query.beginTime) where.createTime = MoreThanOrEqual(query.beginTime);
    else if (query.endTime) where.createTime = LessThanOrEqual(query.endTime);
    // 排序字段走白名单，防止 orderBy 拼接注入；默认按上传时间倒序
    let order: any = { createTime: 'DESC' };
    if (query.orderByColumn && query.isAsc && ['size', 'createTime'].includes(query.orderByColumn)) {
      order = { [query.orderByColumn]: query.isAsc === 'ascending' ? 'ASC' : 'DESC' };
    }
    const [list, total] = await this.sysUploadEntityRep.findAndCount({ where, order, skip: (pageNum - 1) * pageSize, take: pageSize });
    return ResultData.ok({ list, total, pageNum, pageSize });
  }

  /**
   * 扩展名下拉选项：库内实际存在的扩展名去重
   */
  async findExts() {
    const rows = await this.sysUploadEntityRep
      .createQueryBuilder('upload')
      .select('DISTINCT upload.ext', 'ext')
      .where('upload.delFlag = :delFlag', { delFlag: '0' })
      .orderBy('ext', 'ASC')
      .getRawMany();
    return ResultData.ok(rows.map((row) => row.ext).filter(Boolean));
  }

  async remove(ids: string[]) {
    const records = await this.sysUploadEntityRep.findBy({ uploadId: In(ids) });
    for (const record of records) {
      await this.fileStorageFactory.deleteFile(record.fileName).catch(() => undefined);
      await this.sysUploadEntityRep.update({ uploadId: record.uploadId }, { delFlag: '1' });
    }
    return ResultData.ok();
  }
}
