import { CacheEnum, DelFlagEnum } from 'src/common/enum/index';
import { AuthService } from './auth.service';

const OK_MSG = '如果该邮箱已注册，重置邮件已发送，请查收';

describe('AuthService.forgotPassword 防账号枚举', () => {
  let service: AuthService;
  let userRepo: { findOne: jest.Mock };
  let redisService: Record<string, jest.Mock>;
  let mailService: Record<string, jest.Mock>;
  let logger: Record<string, jest.Mock>;

  const flushBackground = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };

  beforeEach(() => {
    userRepo = { findOne: jest.fn() };
    redisService = {
      incr: jest.fn().mockResolvedValue(1),
      ttl: jest.fn().mockResolvedValue(60),
      keys: jest.fn().mockResolvedValue([]),
      mget: jest.fn().mockResolvedValue([]),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
    };
    mailService = {
      isEnabled: jest.fn().mockReturnValue(true),
      sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
    };
    const nestConfigService = {
      get: jest.fn((key: string) => (key === 'app.clientBaseUrl' ? 'http://localhost:8888' : undefined)),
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
      nestConfigService as any,
    );
    logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    (service as any).logger = logger;
  });

  it('已注册、未注册、已注销返回一致的响应，只有已注册账号触发发信', async () => {
    userRepo.findOne
      .mockResolvedValueOnce({ userId: 7, email: 'real@example.com', userName: 'real', delFlag: DelFlagEnum.NORMAL })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: 8, email: 'gone@example.com', userName: 'gone', delFlag: DelFlagEnum.DELETE });

    const existed = await service.forgotPassword('real@example.com', '10.0.0.1');
    const missing = await service.forgotPassword('none@example.com', '10.0.0.1');
    const deleted = await service.forgotPassword('gone@example.com', '10.0.0.1');

    for (const result of [existed, missing, deleted]) {
      expect(result.code).toBe(200);
      expect(result.msg).toBe(OK_MSG);
      expect(result.data).toBeNull();
    }

    // 跳过发信的路径同样执行令牌清理扫描，响应耗时执行等价 Redis 操作
    expect(redisService.keys).toHaveBeenCalledTimes(3);
    expect(redisService.set).toHaveBeenCalledTimes(1);
    expect(redisService.set.mock.calls[0][0]).toMatch(/^pwd_reset_token:[a-f0-9]{64}$/);

    await flushBackground();
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith(
      'real@example.com',
      expect.stringMatching(/^http:\/\/localhost:8888\/reset-password#token=[a-f0-9]{64}$/),
      30,
    );
  });

  it('请求在发信完成前返回，发信在后台执行', async () => {
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      email: 'real@example.com',
      userName: 'real',
      delFlag: DelFlagEnum.NORMAL,
    });
    let releaseMail: () => void;
    mailService.sendPasswordResetEmail.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseMail = resolve;
        }),
    );

    const result = await service.forgotPassword('real@example.com', '10.0.0.2');

    expect(result.msg).toBe(OK_MSG);
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();

    await new Promise((resolve) => setImmediate(resolve));
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

    releaseMail!();
    await flushBackground();
  });

  it('SMTP 发送失败不影响响应，后台回收令牌与邮箱冷却', async () => {
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      email: 'real@example.com',
      userName: 'real',
      delFlag: DelFlagEnum.NORMAL,
    });
    mailService.sendPasswordResetEmail.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:2525'));

    const result = await service.forgotPassword('real@example.com', '10.0.0.3');
    expect(result.code).toBe(200);
    expect(result.msg).toBe(OK_MSG);

    await flushBackground();

    const tokenKey = redisService.set.mock.calls[0][0];
    expect(redisService.del).toHaveBeenCalledWith(tokenKey);
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.PWD_RESET_SEND_RATE_KEY + 'real@example.com');
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('密码重置邮件发送失败'));
  });
});
