import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * AI 接入配置的密钥加解密（AES-256-GCM）
 *
 * 目的：管理端保存的 API Key 不落明文。加密密钥由服务端已有的 JWT_SECRETKEY 派生（HKDF，固定盐与用途串），
 * AI 配置全部在管理端维护，部署侧不需要新增任何环境变量。
 * 注意：轮换 JWT_SECRETKEY 会导致已保存的密钥解不开，需要在管理端重新填一次（CHANGELOG 已写明）。
 */

/** HKDF 的盐与用途串：固定值，改动会让已保存的密文解不开（等同轮换密钥） */
const KDF_SALT = 'nest-article.ai-audit.config';
const KDF_INFO = 'ai-audit-config-v1';

/** 密文载荷版本前缀：为将来换算法/换派生方式预留（解不开时可直接报错而不是静默） */
const PAYLOAD_VERSION = 'v1';

/** 派生 32 字节 AES 密钥：调用方保证 secret 非空（JWT_SECRETKEY 是启动必填项） */
export const deriveKey = (secret: string): Buffer => Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from(KDF_SALT, 'utf8'), Buffer.from(KDF_INFO, 'utf8'), 32));

/**
 * 加密明文，返回 `v1:<base64(iv|tag|ciphertext)>`
 * 空串原样返回空串（表示未配置密钥）
 */
export const encryptSecret = (plain: string, secret: string): string => {
  if (!plain) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const payload = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
  return `${PAYLOAD_VERSION}:${payload}`;
};

/**
 * 解密：失败（JWT_SECRETKEY 轮换 / 密文被改）时抛错，由调用方提示重新填写
 */
export const decryptSecret = (encoded: string, secret: string): string => {
  if (!encoded) return '';
  const [version, payload] = encoded.split(':');
  if (version !== PAYLOAD_VERSION || !payload) {
    throw new Error('密钥密文格式不认识（可能来自更早的版本）');
  }
  const raw = Buffer.from(payload, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
};

/** 密钥掩码：保留前 8 位与末四位（与 DeepSeek 控制台的展示方式一致），如 sk-12345*****abcd；过短的密钥整体打码 */
export const maskSecret = (key: string): string => {
  if (!key) return '';
  if (key.length <= 12) return '****';
  return `${key.slice(0, 8)}*****${key.slice(-4)}`;
};
