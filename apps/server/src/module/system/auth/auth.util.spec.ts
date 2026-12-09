import { buildResetPasswordLink } from './auth.util';

describe('buildResetPasswordLink', () => {
  it('令牌放在 URL fragment 中，不出现在 query', () => {
    const token = 'a'.repeat(64);
    const link = buildResetPasswordLink('https://example.com', token);

    expect(link).toBe(`https://example.com/reset-password#token=${token}`);
    expect(link).not.toContain('?');
  });
});
