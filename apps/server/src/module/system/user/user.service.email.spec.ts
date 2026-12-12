import { UserService } from './user.service';

const createService = () => {
  const userRepo = { findOne: jest.fn() };
  const dataSource = { transaction: jest.fn() };
  const redisService = { del: jest.fn().mockResolvedValue(1) };
  const service = Object.assign(Object.create(UserService.prototype), {
    userRepo,
    dataSource,
    redisService,
    redis: redisService,
    logger: { warn: jest.fn() },
  }) as UserService;
  return { service, userRepo, dataSource };
};

describe('UserService 邮箱归一化与唯一性', () => {
  it('后台创建用户时归一化邮箱、查重并以归一化值入库', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const manager = { save: jest.fn().mockResolvedValue({ userId: 11 }), insert: jest.fn() };
    dataSource.transaction.mockImplementation(async (callback) => callback(manager));

    await service.create({
      userName: 'new-user',
      nickName: '新用户',
      password: 'abc123',
      email: ' New@Example.COM ',
    } as any);

    expect(userRepo.findOne).toHaveBeenNthCalledWith(2, {
      where: { email: 'new@example.com' },
      select: ['userId'],
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ email: 'new@example.com' }),
    );
  });

  it('后台创建用户遇到不同大小写/空格的同一邮箱时拒绝', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 5 });

    await expect(
      service.create({
        userName: 'another-user',
        nickName: '另一个用户',
        password: 'abc123',
        email: ' USER@example.COM ',
      } as any),
    ).rejects.toThrow(`新增用户'another-user'失败，邮箱已被其他账号使用`);

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('空邮箱不查重并以 NULL 入库（避免唯一索引空串冲突）', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce(null);
    const manager = { save: jest.fn().mockResolvedValue({ userId: 12 }), insert: jest.fn() };
    dataSource.transaction.mockImplementation(async (callback) => callback(manager));

    await service.create({
      userName: 'no-email',
      nickName: '无邮箱用户',
      password: 'abc123',
      email: '   ',
    } as any);

    expect(userRepo.findOne).toHaveBeenCalledTimes(1);
    expect(manager.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ email: null }),
    );
  });

  it('后台创建用户时校验邮箱格式，非法邮箱直接拒绝且不落库', async () => {
    const { service, dataSource } = createService();

    await expect(
      service.create({
        userName: 'bad-email',
        nickName: '非法邮箱用户',
        password: 'abc123',
        email: 'not-an-email',
      } as any),
    ).rejects.toThrow(`新增用户'bad-email'失败，邮箱格式不正确`);

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('编辑用户时邮箱查重排除自身，冲突则拒绝', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce({ userId: 9 });

    await expect(
      service.update({ userId: 10, email: ' User@Example.COM ' } as any, 1),
    ).rejects.toThrow('该邮箱已被其他账号使用');

    const args = userRepo.findOne.mock.calls[0][0];
    expect(args.where.email).toBe('user@example.com');
    expect(args.where.userId).toBeDefined();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('编辑用户提交自身邮箱不误判冲突', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce(null);
    const manager = { delete: jest.fn(), update: jest.fn().mockResolvedValue({ affected: 1 }) };
    dataSource.transaction.mockImplementation(async (callback) => callback(manager));

    await service.update({ userId: 10, nickName: '改名', email: 'own@example.com' } as any, 1);

    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 10 },
      expect.not.objectContaining({ email: expect.anything() }),
    );
  });
});

describe('UserService 登录名与邮箱解耦保护', () => {
  it('登录名与邮箱一致的账号拒绝改名（避免找回邮件仍发旧邮箱）', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce({ userId: 10, userName: 'user@example.com', email: 'user@example.com' });

    await expect(service.update({ userId: 10, userName: 'renamed' } as any, 1)).rejects.toThrow(
      '不能单独修改登录名',
    );

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('登录名与邮箱不一致的账号允许改名', async () => {
    const { service, userRepo, dataSource } = createService();
    userRepo.findOne.mockResolvedValueOnce({ userId: 10, userName: 'alice', email: 'alice@example.com' });
    const manager = { delete: jest.fn(), insert: jest.fn(), update: jest.fn().mockResolvedValue({ affected: 1 }) };
    dataSource.transaction.mockImplementation(async (callback) => callback(manager));

    await service.update({ userId: 10, userName: 'alice-new' } as any, 1);

    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 10 },
      expect.objectContaining({ userName: 'alice-new' }),
    );
  });
});

describe('UserService 删除用户释放邮箱', () => {
  const createRemoveService = (targets: Array<{ userId: number }>) => {
    const userRepo = {
      find: jest.fn().mockResolvedValue(targets),
      update: jest.fn().mockResolvedValue({ affected: targets.length }),
    };
    const service = Object.assign(Object.create(UserService.prototype), {
      userRepo,
      redisService: { keys: jest.fn().mockResolvedValue([]) },
      logger: { warn: jest.fn() },
    }) as UserService;
    const kick = jest.spyOn(service, 'kickUserSessions').mockResolvedValue(undefined);
    return { service, userRepo, kick };
  };

  it('软删除时释放邮箱与登录名唯一索引，并踢掉该用户会话', async () => {
    const { service, userRepo, kick } = createRemoveService([{ userId: 10 }]);

    await service.remove([10]);

    const [, patch] = userRepo.update.mock.calls[0];
    expect(patch).toEqual(expect.objectContaining({ delFlag: '1', email: null }));
    // 登录名同样要释放：前台账号即邮箱，只清 email 的话同邮箱仍会撞 uniq_user_name
    expect(typeof patch.userName).toBe('function');
    expect(patch.userName()).toBe("CONCAT('deleted_', UNIX_TIMESTAMP(), '_', user_id)");
    expect(kick).toHaveBeenCalledWith([10]);
  });

  it('系统用户等不可删除目标不触发更新', async () => {
    const { service, userRepo, kick } = createRemoveService([]);

    await service.remove([1]);

    expect(userRepo.update).not.toHaveBeenCalled();
    expect(kick).not.toHaveBeenCalled();
  });
});
