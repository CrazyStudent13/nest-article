/**
 * 图片压缩编码纯函数：admin/client 两端上传链路共用
 *
 * canvas 是函数体内才调用的浏览器 API，import 无副作用（SSR 安全）；
 * 公共参数类型自带字面量联合，不依赖 DOM lib 类型。
 */

/** 图片编码参数（缺省值见 IMAGE_ENCODE_DEFAULTS） */
export interface ImageEncodeOptions {
  /** 输出格式，默认 image/webp */
  format?: string;
  /** 编码质量 0-1，默认 0.9（近无损，同观感体积比 PNG/JPEG 小 30-50%） */
  quality?: number;
  /** 输出最大宽度（等比缩小、只缩不放），默认 1600 */
  maxWidth?: number;
  /** 输出最大高度，默认 1600 */
  maxHeight?: number;
  /** canvas 缩放平滑质量 */
  smoothing?: 'high' | 'medium' | 'low';
}

/** 图片编码统一默认值：两端共用口径（取 client 裁剪导出参数——比 admin 原值多尺寸上限、质量更优） */
export const IMAGE_ENCODE_DEFAULTS: Required<ImageEncodeOptions> = {
  format: 'image/webp',
  quality: 0.9,
  maxWidth: 1600,
  maxHeight: 1600,
  smoothing: 'high'
};

/**
 * 图片压缩：解码后等比缩放至尺寸上限内，再按参数编码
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
