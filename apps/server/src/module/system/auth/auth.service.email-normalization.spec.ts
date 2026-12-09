import { ACCOUNT_EXISTS_CODE } from '@nest-article/shared';
import { normalizeEmail } from '@nest-article/utils';
import { CacheEnum } from 'src/common/enum/index';
import { AuthService } from './auth.service';

describe('AuthService 注册邮箱归一化', () => {
  let service: AuthService;
  let userRepo: { findOne: jest.Mock; manager: { transaction: jest.Mock } };
  let redisService: Record<string, jest.Mock>;
  let mailService: Record<string, jest.Mock>;

  beforeEach(() => {
    userRepo = { findOne: jest.fn(), manager: { transaction: jest.fn() } };
    redisService = {
      incr: jest.fn().mockResolvedValue(1),
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn().mockResolvedValue(1),
      ttl: jest.fn().mockResolvedValue(60),
    };
    mailService = {
      isEnabled: jest.fn().mockReturnValue(true),
      sendVerificationCode: jest.fn().mockResolvedValue(undefined),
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
    jest.spyOn(service as any, 'validateRegisterVerification').mockResolvedValue(undefined);
  });

  it('normalizeEmail 统一去首尾空格并转小写', () => {
    expect(normalizeEmail('  User@Example.COM ')).toBe('user@example.com');
    expect(normalizeEmail('')).toBe('');
    expect(normalizeEmail(null)).toBe('');
    expect(normalizeEmail(undefined)).toBe('');
  });

  it('注册查重、入库与验证码作废均使用归一化邮箱', async () => {
    const manager = {
      save: jest.fn().mockResolvedValue({ userId: 10 }),
      findOne: jest.fn().mockResolvedValue(null),
      insert: jest.fn(),
      query: jest.fn().mockResolvedValue(undefined),
    };
    userRepo.manager.transaction.mockImplementation(async (callback) => callback(manager));
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await service.register(
      {
        username: 'new-user',
        password: 'abc123',
        email: ' New@Example.COM ',
        emailCode: '123456',
      } as any,
      '10.0.0.1',
    );

    expect(userRepo.findOne).toHaveBeenNthCalledWith(2, {
      where: { email: 'new@example.com' },
      select: ['userId'],
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ email: 'new@example.com' }),
    );
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.EMAIL_CODE_KEY + 'new@example.com');
  });

  it('不同大小写/空格的同一邮箱注册被拒绝', async () => {
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 5 });

    await expect(
      service.register(
        {
          username: 'another-user',
          password: 'abc123',
          email: ' USER@example.COM ',
          emailCode: '123456',
        } as any,
        '10.0.0.2',
      ),
    ).rejects.toMatchObject({
      code: ACCOUNT_EXISTS_CODE,
      msg: '该邮箱已被其他账号使用',
    });

    expect(userRepo.manager.transaction).not.toHaveBeenCalled();
  });

  it('图形验证码模式未传 email 时，username 为邮箱格式则补存为邮箱', async () => {
    mailService.isEnabled.mockReturnValue(false);
    const manager = {
      save: jest.fn().mockResolvedValue({ userId: 13 }),
      findOne: jest.fn().mockResolvedValue(null),
      insert: jest.fn(),
      query: jest.fn().mockResolvedValue(undefined),
    };
    userRepo.manager.transaction.mockImplementation(async (callback) => callback(manager));
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await service.register(
      {
        username: ' Captcha@Example.COM ',
        password: 'abc123',
        code: '8888',
        uuid: 'uuid-1',
      } as any,
      '10.0.0.3',
    );

    // 补存前按归一化值查重，入库同样用归一化值——账号仍是邮箱身份，找回密码通道不被悄悄丢掉
    expect(userRepo.findOne).toHaveBeenNthCalledWith(2, {
      where: { email: 'captcha@example.com' },
      select: ['userId'],
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ email: 'captcha@example.com' }),
    );
  });

  it('图形验证码模式 username 不是邮箱格式时仍以 NULL 入库', async () => {
    mailService.isEnabled.mockReturnValue(false);
    const manager = {
      save: jest.fn().mockResolvedValue({ userId: 14 }),
      findOne: jest.fn().mockResolvedValue(null),
      insert: jest.fn(),
      query: jest.fn().mockResolvedValue(undefined),
    };
    userRepo.manager.transaction.mockImplementation(async (callback) => callback(manager));
    userRepo.findOne.mockResolvedValueOnce(null);

    await service.register(
      {
        username: 'plainname',
        password: 'abc123',
        code: '8888',
        uuid: 'uuid-2',
      } as any,
      '10.0.0.4',
    );

    expect(userRepo.findOne).toHaveBeenCalledTimes(1);
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ email: null }),
    );
  });
});
