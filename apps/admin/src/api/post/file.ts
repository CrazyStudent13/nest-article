import { requestEnvelope } from '@/composables/common/useRequest';

import type { PageResult } from '@nest-article/shared';

/**
 * 上传文件记录行（server SysUploadEntity 的 JSON 序列化形状 + BaseEntity 通用列）
 * 注意：/common/upload 属 common 模块（非 /post 资源），仅管理端消费，契约类型在本文件内联维护
 */
export interface UploadFileItem {
  /** 任务 id（主键，删除按它批量传） */
  uploadId: string;
  /** 文件大小（字节） */
  size: number;
  /** 存储路径（落盘名） */
  fileName: string;
  /** 原始文件名 */
  newFileName: string;
  /** 访问地址（/profile/ 前缀相对 URL） */
  url: string;
  /** 扩展名（含点，如 .png） */
  ext: string;
  createBy?: string;
  createTime?: string | null;
  updateBy?: string;
  updateTime?: string | null;
  remark?: string;
  delFlag?: string;
}

/**
 * 上传文件列表查询参数（server findAll 手写 query：文件名/扩展名过滤 + 单/双边时间区间 + 排序白名单 size/createTime）
 */
export interface UploadFileQueryParams {
  pageNum?: number;
  pageSize?: number;
  /** 原始文件名（模糊搜索） */
  fileName?: string;
  /** 扩展名（缺点自动补，精确匹配） */
  ext?: string;
  beginTime?: string;
  endTime?: string;
  orderByColumn?: string;
  isAsc?: string;
}

// 查询上传文件列表（分页信封额外捎回 pageNum/pageSize 回显）
export function listFile(query: UploadFileQueryParams) {
  return requestEnvelope<PageResult<UploadFileItem> & { pageNum: number; pageSize: number }>({
    url: '/common/upload/list',
    method: 'get',
    params: query
  });
}

// 扩展名下拉选项：库内实际存在的扩展名去重（升序）
export function listFileExts() {
  return requestEnvelope<string[]>({
    url: '/common/upload/exts',
    method: 'get'
  });
}

// 批量删除上传文件（软删记录 + 服务端删物理文件；支持逗号分隔批量 id）
export function delFile(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/common/upload/${ids}`,
    method: 'delete'
  });
}
