import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { CacheEnum, DelFlagEnum } from 'src/common/enum/index';
import { PWD_RESET_TOKEN_EXPIRESIN, PWD_RESET_TOKEN_INDEX_EXPIRESIN, PWD_RESET_VERIFY_IP_LIMIT } from 'src/common/constant/index';
import { AuthService } from './auth.service';

const OK_MSG = '如果该邮箱已注册，重置邮件已发送，请查收';
const TOKEN = 'a'.repeat(64);
const HASHED_TOKEN = createHash('sha256').update(TOKEN).digest('hex');

describe('AuthService.forgotPassword 防账号枚举与令牌索引', () => {
  let service: AuthService;
  let userRepo: { findOne: jest.Mock; update: jest.Mock };
  let redisService: Record<string, any>;
  let mailService: Record<string, jest.Mock>;
  let userService: { kickUserSessions: jest.Mock };
  let logger: Record<string, jest.Mock>;

  const flushBackground = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };

  beforeEach(() => {
    userRepo = { findOne: jest.fn(), update: jest.fn().mockResolvedValue({ affected: 1 }) };
    redisService = {
      incr: jest.fn().mockResolvedValue(1),
      ttl: jest.fn().mockResolvedValue(60),
      smembers: jest.fn().mockResolvedValue([]),
      sadd: jest.fn().mockResolvedValue(1),
      srem: jest.fn().mockResolvedValue(1),
      pexpire: jest.fn().mockResolvedValue(1),
      set: jest.fn().mockResolvedValue('OK'),
      get: jest.fn(),
      del: jest.fn().mockResolvedValue(1),
      getClient: jest.fn(),
    };
    mailService = {
      isEnabled: jest.fn().mockReturnValue(true),
      sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
    };
    userService = { kickUserSessions: jest.fn().mockResolvedValue(undefined) };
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
    (service as any).userService = userService;
    logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    (service as any).logger = logger;
    jest.spyOn(service as any, 'sleep').mockResolvedValue(undefined);
  });

  it('已注册、未注册、已注销返回一致的响应，仅已注册账号触发发信', async () => {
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

    // 三条路径都执行索引清理 + 建令牌，保持 Redis 操作成本一致
    expect(redisService.smembers).toHaveBeenCalledTimes(3);
    expect(redisService.sadd).toHaveBeenCalledTimes(3);
    expect(redisService.pexpire).toHaveBeenCalledTimes(3);
    expect(redisService.set).toHaveBeenCalledTimes(3);
    expect(redisService.pexpire).toHaveBeenCalledWith(
      CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + 7,
      PWD_RESET_TOKEN_INDEX_EXPIRESIN,
    );
    expect(redisService.set).toHaveBeenCalledWith(
      expect.stringMatching(/^pwd_reset_token:[a-f0-9]{64}$/),
      expect.objectContaining({ userId: 7, email: 'real@example.com' }),
      PWD_RESET_TOKEN_EXPIRESIN,
    );

    await flushBackground();
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith(
      'real@example.com',
      expect.stringMatching(/^http:\/\/localhost:8888\/reset-password#token=[a-f0-9]{64}$/),
      30,
    );

    // Redis 只落哈希：索引成员与令牌键均为邮件中原始令牌的 SHA-256，任何 Redis 命令都不出现原始令牌
    const mailLink = mailService.sendPasswordResetEmail.mock.calls[0][1] as string;
    const rawToken = mailLink.split('#token=')[1];
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    expect(redisService.sadd).toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + 7, [tokenHash]);
    expect(redisService.set).toHaveBeenCalledWith(
      CacheEnum.PWD_RESET_TOKEN_KEY + tokenHash,
      expect.objectContaining({ userId: 7, email: 'real@example.com' }),
      PWD_RESET_TOKEN_EXPIRESIN,
    );
    const redisCalls = [
      ...redisService.sadd.mock.calls,
      ...redisService.set.mock.calls,
      ...redisService.pexpire.mock.calls,
      ...redisService.del.mock.calls,
    ].flat(2);
    expect(redisCalls).not.toContain(rawToken);
    expect(redisCalls.some((arg) => typeof arg === 'string' && arg.includes(rawToken))).toBe(false);
  });

  it('重新申请只按 userId 索引作废旧令牌，不再全库扫描', async () => {
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      email: 'real@example.com',
      userName: 'real',
      delFlag: DelFlagEnum.NORMAL,
    });
    redisService.smembers.mockResolvedValueOnce([HASHED_TOKEN]);

    await service.forgotPassword('real@example.com', '10.0.0.4');

    expect(redisService.smembers).toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + 7);
    expect(redisService.del).toHaveBeenCalledWith([CacheEnum.PWD_RESET_TOKEN_KEY + HASHED_TOKEN]);
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + 7);

    await flushBackground();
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

  it('发信失败按指数退避重试，重试成功则保留令牌', async () => {
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      email: 'real@example.com',
      userName: 'real',
      delFlag: DelFlagEnum.NORMAL,
    });
    mailService.sendPasswordResetEmail.mockRejectedValueOnce(new Error('ETIMEDOUT')).mockResolvedValueOnce(undefined);

    await service.forgotPassword('real@example.com', '10.0.0.5');
    await flushBackground();

    const tokenKey = redisService.set.mock.calls[0][0];
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(2);
    expect(redisService.del).not.toHaveBeenCalledWith(tokenKey);
    expect(redisService.del).not.toHaveBeenCalledWith(CacheEnum.PWD_RESET_SEND_RATE_KEY + 'real@example.com');
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('500ms 后重试'));
  });

  it('重试仍失败不影响响应，后台回收令牌与邮箱冷却', async () => {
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
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(3);
    expect(redisService.del).toHaveBeenCalledWith(tokenKey);
    expect(redisService.del).toHaveBeenCalledWith(CacheEnum.PWD_RESET_SEND_RATE_KEY + 'real@example.com');
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('重试 3 次仍失败'));
  });

  it('发信失败时若用户已重新申请，不删除新请求的邮箱冷却', async () => {
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      email: 'real@example.com',
      userName: 'real',
      delFlag: DelFlagEnum.NORMAL,
    });
    mailService.sendPasswordResetEmail.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:2525'));
    // 本次令牌已被新一次申请作废：del(令牌) 返回 0，此时冷却键属于新请求，不能删
    redisService.del.mockImplementation(async (keys: any) => {
      const key = Array.isArray(keys) ? keys.join(',') : String(keys);
      return key.startsWith(`${CacheEnum.PWD_RESET_TOKEN_KEY}`) ? 0 : 1;
    });

    await service.forgotPassword('real@example.com', '10.0.0.10');
    await flushBackground();

    expect(redisService.del).not.toHaveBeenCalledWith(CacheEnum.PWD_RESET_SEND_RATE_KEY + 'real@example.com');
  });

  it('verifyResetToken 按 IP 限流，超限直接 429 且不查令牌', async () => {
    redisService.incr.mockResolvedValueOnce(PWD_RESET_VERIFY_IP_LIMIT + 1);

    await expect(service.verifyResetToken(TOKEN, '10.0.0.9')).rejects.toMatchObject({ code: 429 });

    expect(redisService.get).not.toHaveBeenCalled();
  });

  it('verifyResetToken 只按哈希键只读校验，不消费令牌', async () => {
    redisService.get.mockResolvedValue({ userId: 7, email: 'real@example.com' });

    const result = await service.verifyResetToken(TOKEN, '10.0.0.1');

    expect(result.code).toBe(200);
    expect(result.data).toEqual({ valid: true });
    expect(redisService.get).toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_KEY + HASHED_TOKEN);
    expect(redisService.get).not.toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_KEY + TOKEN);
    expect(redisService.getClient).not.toHaveBeenCalled();
  });

  it('改密消费令牌后从用户索引移除', async () => {
    const oldPassword = 'oldPass#123';
    const oldHash = await bcrypt.hash(oldPassword, 4);
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      userName: 'real',
      password: oldHash,
      delFlag: DelFlagEnum.NORMAL,
    });
    redisService.get.mockResolvedValue({ userId: 7, email: 'real@example.com' });
    redisService.getClient.mockReturnValue({
      getdel: jest.fn().mockResolvedValue(JSON.stringify({ userId: 7, email: 'real@example.com' })),
    });

    const result = await service.resetPassword({ token: TOKEN, newPassword: 'newPass#456' } as any, '10.0.0.6');

    expect(result.code).toBe(200);
    expect(redisService.get).toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_KEY + HASHED_TOKEN);
    expect(redisService.srem).toHaveBeenCalledWith(CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + 7, [HASHED_TOKEN]);
    expect(userRepo.update).toHaveBeenCalledWith({ userId: 7 }, { password: expect.any(String) });
    expect(userService.kickUserSessions).toHaveBeenCalledWith([7]);
  });

  it('索引清理失败不阻断改密', async () => {
    const oldHash = await bcrypt.hash('oldPass#123', 4);
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      userName: 'real',
      password: oldHash,
      delFlag: DelFlagEnum.NORMAL,
    });
    redisService.get.mockResolvedValue({ userId: 7, email: 'real@example.com' });
    redisService.getClient.mockReturnValue({
      getdel: jest.fn().mockResolvedValue(JSON.stringify({ userId: 7, email: 'real@example.com' })),
    });
    redisService.srem.mockRejectedValueOnce(new Error('redis unavailable'));

    const result = await service.resetPassword({ token: TOKEN, newPassword: 'newPass#456' } as any, '10.0.0.7');

    expect(result.code).toBe(200);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('重置令牌索引清理失败'));
  });

  it('大小写与首尾空格归一化后共用限流 key 与账号查询', async () => {
    userRepo.findOne.mockResolvedValue({
      userId: 7,
      email: 'real@example.com',
      userName: 'real',
      delFlag: DelFlagEnum.NORMAL,
    });

    await service.forgotPassword(' Real@Example.COM ', '10.0.0.8');

    expect(redisService.incr).toHaveBeenNthCalledWith(
      1,
      CacheEnum.PWD_RESET_SEND_RATE_KEY + 'real@example.com',
      expect.any(Number),
    );
    expect(redisService.incr).toHaveBeenNthCalledWith(
      2,
      CacheEnum.PWD_RESET_SEND_HOURLY_KEY + 'real@example.com',
      expect.any(Number),
    );
    expect(userRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'real@example.com' } }),
    );
    expect(redisService.set).toHaveBeenCalledWith(
      expect.stringMatching(/^pwd_reset_token:/),
      expect.objectContaining({ email: 'real@example.com' }),
      expect.any(Number),
    );

    await flushBackground();
  });
});
