import { maskSensitiveData, maskSensitiveUrl } from './mask';

describe('maskSensitiveUrl', () => {
  it('对 token/password/code 等 query 参数打码，保留其他参数', () => {
    const url = '/api/resetPassword/verify?token=abc123&password=pass&oldPassword=old&newPassword=new&code=888888&pageNum=1';
    const masked = maskSensitiveUrl(url);

    expect(masked).not.toContain('token=abc123');
    expect(masked).not.toContain('password=pass');
    expect(masked).not.toContain('code=888888');
    expect(masked).toContain('token=***');
    expect(masked).toContain('password=***');
    expect(masked).toContain('oldPassword=***');
    expect(masked).toContain('newPassword=***');
    expect(masked).toContain('code=***');
    expect(masked).toContain('pageNum=1');
  });

  it('字段名大小写不敏感', () => {
    const masked = maskSensitiveUrl('/api/test?TOKEN=secret&Old_Password=secret2&SessionId=secret3');
    expect(masked).toBe('/api/test?TOKEN=***&Old_Password=***&SessionId=***');
  });

  it('不含敏感参数时原样返回', () => {
    const url = '/api/article/list?pageNum=1&pageSize=10';
    expect(maskSensitiveUrl(url)).toBe(url);
  });

  it('没有 query 时原样返回', () => {
    expect(maskSensitiveUrl('/api/getInfo')).toBe('/api/getInfo');
    expect(maskSensitiveUrl('/api/test#token=abc')).toBe('/api/test#token=abc');
  });

  it('可对回显 URL 的异常文案打码', () => {
    expect(maskSensitiveUrl('Cannot GET /api/resetPassword/verify?token=abc&page=1')).toBe(
      'Cannot GET /api/resetPassword/verify?token=***&page=1',
    );
  });
});

describe('maskSensitiveData', () => {
  it('深度打码对象和数组中的敏感字段', () => {
    const input = {
      oldPassword: 'old',
      newPassword: 'new',
      confirmPassword: 'new',
      profile: { email: 'user@example.com', token: 'abc' },
      codes: [{ code: '123456', name: 'mail' }],
    };
    const masked = maskSensitiveData(input);

    expect(masked).toEqual({
      oldPassword: '***',
      newPassword: '***',
      confirmPassword: '***',
      profile: { email: 'user@example.com', token: '***' },
      codes: [{ code: '***', name: 'mail' }],
    });
    expect(input.oldPassword).toBe('old');
    expect(input.profile.token).toBe('abc');
  });

  it('保留非敏感字段与空值', () => {
    const input = { username: 'admin', remark: null, enabled: false, count: 0 };
    expect(maskSensitiveData(input)).toEqual(input);
  });
});
