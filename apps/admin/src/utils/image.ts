import { isExternalUrl } from '@nest-acticle/utils';

import defAva from '@/assets/images/avatar.webp';

/**
 * 图片资源统一处理工具
 * 解决开发环境图片请求不走 API 代理的问题
 */

// 获取环境变量（兼容 TS 类型检查）
const env = import.meta.env as any;
const VITE_APP_ENV = env?.VITE_APP_ENV;
const VITE_APP_BASE_API = env?.VITE_APP_BASE_API || '';

// 外部 URL 判断收敛到共享工具包，re-export 维持本模块既有导出形状
export { isExternalUrl };

/**
 * 判断是否为本地相对路径（以 /uploads/ 或 uploads/ 开头）
 * @param path 要判断的路径
 * @returns 是否为本地相对路径
 */
export function isLocalImagePath(path: string): boolean {
  if (!path) return false;
  return /^\/?(uploads|profile)\//.test(path);
}

/**
 * 构建完整的图片 URL
 * @param path 图片路径或 URL
 * @param options 配置选项
 * @param options.forceAbsolute 是否强制返回绝对 URL
 * @returns 完整的图片 URL
 */
export function getImageUrl(path: string, options: { forceAbsolute?: boolean } = {}): string {
  const { forceAbsolute = false } = options;

  // 1. 空值处理
  if (!path) return '';

  // 2. 外部 URL 直接返回
  if (isExternalUrl(path)) {
    return path;
  }

  // 3. 处理本地路径
  let normalizedPath = path;
  // 确保路径以 / 开头
  if (!normalizedPath.startsWith('/')) {
    normalizedPath = `/${normalizedPath}`;
  }

  // 处理双斜杠问题（保留协议部分，只处理路径部分）
  normalizedPath = normalizedPath.replace(/(?<!:)\//g, '/');

  // 4. 开发环境：返回相对路径，走 Vite 代理
  // 生产环境或强制绝对路径：拼接完整 URL
  if (VITE_APP_ENV === 'development' && !forceAbsolute) {
    return normalizedPath;
  } else {
    // /profile 和 /uploads 由前端站点自身代理，不应再拼接 /api
    if (isLocalImagePath(normalizedPath)) {
      return normalizedPath;
    }
    // 生产环境：拼接基础 URL
    const baseUrl = VITE_APP_BASE_API.replace(/\/$/, '');
    return `${baseUrl}${normalizedPath}`;
  }
}

/**
 * 批量处理图片 URL 数组
 * @param paths 图片路径数组
 * @param options 配置选项
 * @returns 完整的图片 URL 数组
 */
export function getImageUrlList(paths: string[], options: { forceAbsolute?: boolean } = {}): string[] {
  if (!Array.isArray(paths)) return [];
  return paths.map((path) => getImageUrl(path, options));
}

/**
 * 将逗号分隔的图片路径字符串转换为 URL 数组
 * @param paths 逗号分隔的图片路径字符串
 * @param options 配置选项
 * @returns 图片 URL 数组
 */
export function parseImageUrlList(paths: string, options: { forceAbsolute?: boolean } = {}): string[] {
  if (!paths) return [];
  return getImageUrlList(paths.split(','), options);
}

/**
 * 将图片 URL 数组转换为逗号分隔的字符串
 * @param urls 图片 URL 数组
 * @returns 逗号分隔的图片 URL 字符串
 */
export function stringifyImageUrlList(urls: string[]): string {
  if (!Array.isArray(urls) || urls.length === 0) return '';
  return urls.join(',');
}

/**
 * 获取默认头像
 * @returns 默认头像 URL
 */
export function getDefaultAvatar(): string {
  return defAva;
}

/**
 * 获取用户头像 URL（处理空值和默认头像）
 * @param avatarPath 用户头像路径
 * @param options 配置选项
 * @returns 用户头像 URL
 */
export function getUserAvatar(avatarPath: string, options: { forceAbsolute?: boolean } = {}): string {
  // 如果头像路径为空，返回默认头像
  if (!avatarPath || avatarPath.trim() === '') {
    return getDefaultAvatar();
  }
  return getImageUrl(avatarPath, options);
}

// ==================== 图片压缩编码（admin 收敛版，参数口径与 client 裁剪导出一致） ====================

/**
 * 图片编码统一参数：
 * - format/quality：统一编码 WebP q0.9（近无损，同观感体积比 PNG/JPEG 小 30-50%）
 * - maxWidth/maxHeight：输出尺寸上限（等比缩小、只缩不放），大图不再只转格式不降尺寸
 */
export interface ImageEncodeOptions {
  format?: string;
  quality?: number;
  maxWidth?: number;
  maxHeight?: number;
  smoothing?: ImageSmoothingQuality;
}

export const IMAGE_ENCODE_DEFAULTS: Required<ImageEncodeOptions> = {
  format: 'image/webp',
  quality: 0.9,
  maxWidth: 1600,
  maxHeight: 1600,
  smoothing: 'high'
};

/**
 * 图片压缩：解码后等比缩放至尺寸上限内，再按统一参数编码
 * @param source 原始图片（File/Blob，裁剪产物或原图均可）
 * @param options 编码参数，缺省用 IMAGE_ENCODE_DEFAULTS
 * @returns 编码后的 Blob（失败 reject，调用方决定是否回落原图上传）
 */
export function compressImage(source: Blob | File, options: ImageEncodeOptions = {}): Promise<Blob> {
  const { format, quality, maxWidth, maxHeight, smoothing } = { ...IMAGE_ENCODE_DEFAULTS, ...options };
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(source);
    const img = new Image();
    const cleanup = () => URL.revokeObjectURL(objectUrl);

    img.onload = () => {
      // 等比缩放至尺寸上限内（仅缩小不放大）
      const scale = Math.min(1, maxWidth / img.naturalWidth, maxHeight / img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        cleanup();
        reject(new Error('canvas 上下文获取失败'));
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = smoothing;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(
        (blob) => {
          cleanup();
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('图片编码失败'));
          }
        },
        format,
        quality
      );
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('图片解码失败'));
    };

    img.src = objectUrl;
  });
}
