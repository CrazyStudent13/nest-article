import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { VerifyResetTokenDto } from './index';

describe('VerifyResetTokenDto', () => {
  const validateToken = async (token: unknown) => {
    const dto = plainToInstance(VerifyResetTokenDto, { token });
    return validate(dto);
  };

  it('接受 64 位小写十六进制令牌', async () => {
    const errors = await validateToken('a1'.repeat(32));
    expect(errors).toHaveLength(0);
  });

  it.each([
    ['长度不足', 'a'.repeat(63)],
    ['长度超出', 'a'.repeat(65)],
    ['包含非十六进制字符', `${'a'.repeat(63)}g`],
    ['大写十六进制', 'A'.repeat(64)],
    ['缺少令牌', undefined],
  ])('拒绝%s', async (_name, token) => {
    const errors = await validateToken(token);
    expect(errors.length).toBeGreaterThan(0);
  });
});
