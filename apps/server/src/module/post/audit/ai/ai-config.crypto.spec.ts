import { decryptSecret, deriveKey, encryptSecret, maskSecret } from './ai-config.crypto';

/**
 * AI 接入密钥加解密：AES-256-GCM，密钥由服务端密钥（JWT_SECRETKEY / AI_AUDIT_SECRET）派生
 * - 同一密钥可往返、密文带随机 iv（同明文两次加密结果不同）
 * - 换密钥后解密必须失败（提示重新填写，而不是把密文当明文用）
 */
describe('AI 接入密钥加解密', () => {
  const secret = 'unit-test-jwt-secret';
  const apiKey = 'sk-1234567890abcdef';

  it('加解密往返；同一明文两次加密的密文不同（随机 iv）', () => {
    const first = encryptSecret(apiKey, secret);
    const second = encryptSecret(apiKey, secret);

    expect(first).toMatch(/^v1:/);
    expect(first).not.toBe(second);
    expect(decryptSecret(first, secret)).toBe(apiKey);
    expect(decryptSecret(second, secret)).toBe(apiKey);
  });

  it('空串表示未配置：加密解密都原样返回空串', () => {
    expect(encryptSecret('', secret)).toBe('');
    expect(decryptSecret('', secret)).toBe('');
  });

  it('换密钥后解密失败（轮换 JWT_SECRETKEY 的预期行为）', () => {
    const cipher = encryptSecret(apiKey, secret);
    expect(() => decryptSecret(cipher, 'another-secret')).toThrow();
  });

  it('密文格式不认识时明确报错', () => {
    expect(() => decryptSecret('v2:xxx', secret)).toThrow('格式');
    expect(() => decryptSecret('garbage', secret)).toThrow('格式');
  });

  it('派生密钥固定 32 字节（AES-256）', () => {
    expect(deriveKey(secret)).toHaveLength(32);
  });

  it('掩码保留前缀与末四位；过短的密钥整体打码', () => {
    expect(maskSecret(apiKey)).toBe('sk-****cdef');
    expect(maskSecret('short')).toBe('****');
    expect(maskSecret('')).toBe('');
  });
});
