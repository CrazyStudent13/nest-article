import { createHash } from 'crypto';
import { CacheEnum } from 'src/common/enum/index';
import { EMAIL_CODE_EXPIRESIN } from 'src/common/constant/index';
import { AuthService } from './auth.service';

const OK_MSG = '验证码已发送，请查收邮件';

describe('AuthService.sendEmailCode 防账号枚举', () => {
  let service: AuthService;
  let userRepo: { findOne: jest.Mock };
  let redisService: Record<string, jest.Mock>;
  let mailService: Record<string, jest.Mock>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    userRepo = { findOne: jest.fn() };
    redisService = {
      incr: jest.fn().mockResolvedValue(1),
      ttl: jest.fn().mockResolvedValue(60),
      set: jest.fn().mockResolvedValue('OK'),
      get: jest.fn(),
      del: jest.fn().mockResolvedValue(1),
    };
    mailService = {
      isEnabled: jest.fn().mockReturnValue(true),
      sendVerificationCode: jest.fn().mockResolvedValue(undefined),
      sendAccountExistsEmail: jest.fn().mockResolvedValue(undefined),
    };
    service = new AuthService(
      userRepo as any,
      {} as any,
      redisService as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      mailService as any,
      {} as any,
    );
  });

  it('已注册、未注册、已注销返回一致响应：注册发码，已注册发提醒，已注销静默', async () => {
    userRepo.findOne
      .mockResolvedValueOnce({ userId: 1, delFlag: '0' })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: 2, delFlag: '1' });

    const registered = await service.sendEmailCode('used@example.com', '10.0.1.1');
    const fresh = await service.sendEmailCode('new@example.com', '10.0.1.1');
    const deleted = await service.sendEmailCode('gone@example.com', '10.0.1.1');

    for (const result of [registered, fresh, deleted]) {
      expect(result.code).toBe(200);
      expect(result.msg).toBe(OK_MSG);
      expect(result.data).toBeNull();
    }

    // 只有未注册邮箱真的发码；已注册邮箱发「账号已存在」提醒；已注销账号历史行静默（其邮箱需按发布说明清理）
    expect(mailService.sendVerificationCode).toHaveBeenCalledTimes(1);
    expect(mailService.sendAccountExistsEmail).toHaveBeenCalledTimes(1);
    expect(mailService.sendAccountExistsEmail).toHaveBeenCalledWith('used@example.com');
    expect(redisService.set).toHaveBeenCalledTimes(1);
    expect(redisService.set).toHaveBeenCalledWith(
      CacheEnum.EMAIL_CODE_KEY + 'new@example.com',
      expect.stringMatching(/^[a-f0-9]{64}$/),
      EMAIL_CODE_EXPIRESIN,
    );
    expect(mailService.sendVerificationCode).toHaveBeenCalledWith(
      'new@example.com',
      expect.stringMatching(/^\d{6}$/),
      EMAIL_CODE_EXPIRESIN / 1000 / 60,
    );
  });

  it('注册校验按 SHA-256 比对验证码，错误验证码被拒', async () => {
    const code = '123456';
    const codeHash = createHash('sha256').update(code).digest('hex');
    redisService.get.mockResolvedValue(codeHash);

    await expect(
      (service as any).validateRegisterVerification({ email: 'new@example.com', emailCode: code }),
    ).resolves.toBeUndefined();
    expect(redisService.get).toHaveBeenCalledWith(CacheEnum.EMAIL_CODE_KEY + 'new@example.com');

    await expect(
      (service as any).validateRegisterVerification({ email: 'new@example.com', emailCode: '654321' }),
    ).rejects.toMatchObject({ msg: '邮箱验证码错误' });
  });

  it('限流先于账号查询，存在与不存在都走同一计数路径', async () => {
    redisService.incr.mockResolvedValueOnce(2);

    await expect(service.sendEmailCode('any@example.com', '10.0.1.2')).rejects.toMatchObject({
      code: 429,
      msg: expect.stringContaining('验证码发送过于频繁'),
    });
    expect(userRepo.findOne).not.toHaveBeenCalled();
    expect(mailService.sendVerificationCode).not.toHaveBeenCalled();
  });

  it('发信失败仍返回统一成功响应，并清理验证码与邮箱冷却', async () => {
    userRepo.findOne.mockResolvedValueOnce(null);
    mailService.sendVerificationCode.mockRejectedValueOnce(new Error('SMTP connect ECONNREFUSED'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.sendEmailCode('new@example.com', '10.0.1.3');

    expect(result.code).toBe(200);
    expect(result.msg).toBe(OK_MSG);
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.EMAIL_CODE_KEY + 'new@example.com');
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.EMAIL_SEND_RATE_KEY + 'new@example.com');
    consoleError.mockRestore();
  });

  it('账号已存在提醒发信失败仍返回统一成功响应并释放冷却', async () => {
    userRepo.findOne.mockResolvedValueOnce({ userId: 1, delFlag: '0' });
    mailService.sendAccountExistsEmail.mockRejectedValueOnce(new Error('SMTP connect ECONNREFUSED'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.sendEmailCode('used@example.com', '10.0.1.5');

    expect(result.code).toBe(200);
    expect(result.msg).toBe(OK_MSG);
    expect(mailService.sendVerificationCode).not.toHaveBeenCalled();
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.EMAIL_SEND_RATE_KEY + 'used@example.com');
    consoleError.mockRestore();
  });

  it('大小写与首尾空格归一化后共用限流与验证码 key', async () => {
    userRepo.findOne.mockResolvedValueOnce(null);

    await service.sendEmailCode(' New@Example.COM ', '10.0.1.4');

    expect(redisService.incr).toHaveBeenNthCalledWith(
      1,
      CacheEnum.EMAIL_SEND_RATE_KEY + 'new@example.com',
      expect.any(Number),
    );
    expect(redisService.incr).toHaveBeenNthCalledWith(
      2,
      CacheEnum.EMAIL_SEND_HOURLY_KEY + 'new@example.com',
      expect.any(Number),
    );
    expect(redisService.set).toHaveBeenCalledWith(
      CacheEnum.EMAIL_CODE_KEY + 'new@example.com',
      expect.stringMatching(/^[a-f0-9]{64}$/),
      EMAIL_CODE_EXPIRESIN,
    );
    expect(mailService.sendVerificationCode).toHaveBeenCalledWith(
      'new@example.com',
      expect.stringMatching(/^\d{6}$/),
      EMAIL_CODE_EXPIRESIN / 1000 / 60,
    );
  });
});
