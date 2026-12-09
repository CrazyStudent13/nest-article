const MASK = '***';

// 命中以下片段或精确名单的字段一律打码，覆盖 password/token 类及验证码、会话等一次性凭证
const SENSITIVE_KEY_FRAGMENTS = ['password', 'passwd', 'token', 'secret', 'session', 'credential'];
const SENSITIVE_KEYS = new Set(['code', 'captcha', 'jwt', 'authorization', 'auth']);

function isSensitiveKey(key: string): boolean {
  const normalized = key.replace(/[_-]/g, '').toLowerCase();
  return SENSITIVE_KEYS.has(normalized) || SENSITIVE_KEY_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

/**
 * 对 URL query 中的敏感参数值打码（大小写不敏感），路径、hash 及其他参数保持不变
 */
export function maskSensitiveUrl(url: string): string {
  if (typeof url !== 'string' || !url.includes('?')) return url;

  const hashIndex = url.indexOf('#');
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const queryIndex = withoutHash.indexOf('?');
  if (queryIndex < 0) return url;

  const path = withoutHash.slice(0, queryIndex);
  const params = new URLSearchParams(withoutHash.slice(queryIndex + 1));
  let changed = false;
  for (const key of Array.from(new Set(params.keys()))) {
    if (isSensitiveKey(key)) {
      params.set(key, MASK);
      changed = true;
    }
  }

  return changed ? `${path}?${params.toString()}${hash}` : url;
}

/**
 * 深度遍历对象/数组，对敏感字段打码；不修改入参，返回可用于序列化的副本
 */
export function maskSensitiveData<T = any>(data: T): T {
  return maskValue(data, new WeakSet()) as T;
}

function maskValue(value: any, seen: WeakSet<object>): any {
  if (Array.isArray(value)) {
    return value.map((item) => maskValue(item, seen));
  }
  if (!value || typeof value !== 'object' || value instanceof Date) {
    return value;
  }
  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);
  const result: Record<string, any> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = isSensitiveKey(key) ? MASK : maskValue(item, seen);
  }
  seen.delete(value);
  return result;
}
