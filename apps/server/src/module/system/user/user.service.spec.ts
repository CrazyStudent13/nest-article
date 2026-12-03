import * as bcrypt from 'bcryptjs';
import { CacheEnum } from 'src/common/enum/index';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { UserService } from './user.service';

describe('UserService.updatePwd', () => {
  const createService = () => {
    const userRepo = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const redisService = {
      keys: jest.fn().mockResolvedValue([]),
      mget: jest.fn().mockResolvedValue([]),
      del: jest.fn().mockResolvedValue(1),
    };
    const logger = { warn: jest.fn() };
    const service = Object.assign(Object.create(UserService.prototype), {
      userRepo,
      redisService,
      logger,
    }) as UserService;
    return { service, userRepo, redisService, logger };
  };

  it('修改密码成功后更新密码并清理该用户全部旧登录会话（不影响其他用户）', async () => {
    const { service, userRepo, redisService } = createService();
    const oldHash = await bcrypt.hash('oldPass123', 4);
    const keys = [
      `${CacheEnum.LOGIN_TOKEN_KEY}tok-self-1`,
      `${CacheEnum.LOGIN_TOKEN_KEY}tok-self-2`,
      `${CacheEnum.LOGIN_TOKEN_KEY}tok-other`,
    ];
    redisService.keys.mockResolvedValue(keys);
    redisService.mget.mockResolvedValue([
      { userId: 42 },
      { userId: 42 },
      { userId: 99 },
    ]);

    const res = await service.updatePwd(
      { user: { userId: 42, password: oldHash } } as any,
      { oldPassword: 'oldPass123', newPassword: 'newPass456' },
    );

    expect(res.code).toBe(200);
    expect(userRepo.update).toHaveBeenCalledWith(
      { userId: 42 },
      expect.objectContaining({ password: expect.any(String) }),
    );
    expect(redisService.del).toHaveBeenCalledWith([
      `${CacheEnum.LOGIN_TOKEN_KEY}tok-self-1`,
      `${CacheEnum.LOGIN_TOKEN_KEY}tok-self-2`,
    ]);
  });

  it('旧密码错误时抛出异常且不清理会话', async () => {
    const { service, userRepo, redisService } = createService();
    const oldHash = await bcrypt.hash('oldPass123', 4);

    await expect(
      service.updatePwd(
        { user: { userId: 42, password: oldHash } } as any,
        { oldPassword: 'wrongPass', newPassword: 'newPass456' },
      ),
    ).rejects.toThrow(BusinessException);

    expect(userRepo.update).not.toHaveBeenCalled();
    expect(redisService.keys).not.toHaveBeenCalled();
    expect(redisService.del).not.toHaveBeenCalled();
  });

  it('踢会话失败时仍返回成功（密码已更新，不能误报失败）', async () => {
    const { service, userRepo, redisService, logger } = createService();
    const oldHash = await bcrypt.hash('oldPass123', 4);
    redisService.keys.mockRejectedValue(new Error('redis down'));

    const res = await service.updatePwd(
      { user: { userId: 42, password: oldHash } } as any,
      { oldPassword: 'oldPass123', newPassword: 'newPass456' },
    );

    expect(res.code).toBe(200);
    expect(userRepo.update).toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('新旧密码相同时抛出异常且不清理会话', async () => {
    const { service, userRepo, redisService } = createService();

    await expect(
      service.updatePwd(
        { user: { userId: 42, password: 'hash' } } as any,
        { oldPassword: 'samePass123', newPassword: 'samePass123' },
      ),
    ).rejects.toThrow(BusinessException);

    expect(userRepo.update).not.toHaveBeenCalled();
    expect(redisService.del).not.toHaveBeenCalled();
  });
});
