import { isExternalUrl } from '@nest-acticle/utils';

import defAva from '@/assets/images/avatar.webp';

/**
 * 图片资源统一处理工具：地址补全与头像默认值
 * 解决开发环境图片请求不走 API 代理的问题
 */

// 获取环境变量（兼容 TS 类型检查）
const env = import.meta.env as any;
const VITE_APP_ENV = env?.VITE_APP_ENV;
const VITE_APP_BASE_API = env?.VITE_APP_BASE_API || '';

/**
 * 判断是否为本地相对路径（/uploads|profile|static 开头——前两者为服务端落盘目录，
 * static 为 admin 构建资产目录；不纳入的话默认头像 defAva 会被错拼 /api 前缀 404）
 * 仅本文件内使用（getImageUrl 判定），不导出
 * @param path 要判断的路径
 * @returns 是否为本地相对路径
 */
function isLocalImagePath(path: string): boolean {
  if (!path) return false;
  return /^\/?(uploads|profile|static)\//.test(path);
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
 * 获取用户头像 URL（处理空值和默认头像）
 * @param avatarPath 用户头像路径
 * @param options 配置选项
 * @returns 用户头像 URL
 */
export function getUserAvatar(avatarPath: string, options: { forceAbsolute?: boolean } = {}): string {
  // 如果头像路径为空，返回默认头像
  if (!avatarPath || avatarPath.trim() === '') {
    return defAva;
  }
  return getImageUrl(avatarPath, options);
}
