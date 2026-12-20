// 图片统一上传：压缩编码（@nest-article/utils compressImage，WebP q0.9 + 1600px 上限）→ 按实际类型命名 → common/upload
// 供 ImageUploadCover（封面/头像外的通用封面）与 editor（正文插图）等场景共用；失败信封由 useRequest
// 拦截器统一 message 提示并 throw，编码失败回落原图不阻塞上传
import { UPLOAD_TIMEOUT_MS } from '@nest-article/shared';
import { compressImage } from '@nest-article/utils';

import request from '@/composables/common/useRequest';

export interface UploadCommonImageOptions {
  /** 上传归档子目录（common/upload 的 path 参数，如 article） */
  path?: string;
  /** 目标文件名主干（不含扩展名）；缺省取原 File 名主干，Blob 源用 image */
  baseName?: string;
  /** 请求超时 ms（大图上传放宽），默认 60000 */
  timeout?: number;
}

/** 按实际编码类型落扩展名（与 client 裁剪导出同口径） */
const extOf = (type: string) => (type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : 'png');

/**
 * 统一图片上传：compressImage 编码（失败回落原图不阻塞）→ FormData → common/upload
 * @param source 待上传图片（原图 File 或裁剪编码产物 Blob）
 * @param options path / baseName / timeout
 * @returns 后端保存的地址（data.url || data.fileName）；空串表示未取到地址
 */
export async function uploadCommonImage(source: Blob | File, options: UploadCommonImageOptions = {}): Promise<string> {
  const { path, timeout = UPLOAD_TIMEOUT_MS } = options;

  let payload: Blob = source;
  try {
    payload = await compressImage(source);
  } catch (error) {
    console.error('图片编码失败，使用原图上传:', error);
    ElMessage.warning('图片编码失败，将使用原图上传');
  }

  // 回落时保持原 File（原名原类型）；编码成功（或 Blob 源）按实际类型重命名
  const ext = extOf(payload.type || 'image/png');
  const baseName = options.baseName || (source instanceof File ? source.name.replace(/\.[^.]+$/, '') : 'image');
  const uploadFile = payload === source && source instanceof File ? source : new File([payload], `${baseName}.${ext}`, { type: payload.type || 'image/png' });

  const formData = new FormData();
  formData.append('file', uploadFile);
  if (path) {
    formData.append('path', path);
  }

  // 默认请求超时 10s 对大图上传偏紧，单独放宽；失败信封由 useRequest 统一 message 提示并 throw
  const res = await request({ url: '/common/upload', method: 'post', data: formData, timeout });
  return res?.data?.url || res?.data?.fileName || '';
}
