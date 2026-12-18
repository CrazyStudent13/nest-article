import { DEFAULT_SPACE_PRIVACY, PRIVATE_SPACE_PRIVACY, SPACE_PRIVACY_KEYS, type SpacePrivacyModule, type SpacePrivacySettings } from '@nest-article/shared';
import { In } from 'typeorm';
import { SpacePrivacyService } from './space-privacy.service';

const settingsWith = (patch: Partial<SpacePrivacySettings>): string => JSON.stringify({ ...DEFAULT_SPACE_PRIVACY, ...patch });

describe('SpacePrivacyService', () => {
  const txRepo = {
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const userRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  let service: SpacePrivacyService;
  let loggerWarn: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    txRepo.update.mockResolvedValue({ affected: 1 });
    userRepo.manager.transaction.mockImplementation((cb: (manager: unknown) => unknown) => cb({ getRepository: jest.fn().mockReturnValue(txRepo) }));
    userRepo.find.mockResolvedValue([]);
    service = new SpacePrivacyService(userRepo as any);
    loggerWarn = jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
  });

  describe('getSettings', () => {
    it('库中未设置（NULL）时回退全公开', async () => {
      userRepo.findOne.mockResolvedValue({ userId: 7, spacePrivacy: null });

      await expect(service.getSettings(7)).resolves.toEqual(DEFAULT_SPACE_PRIVACY);
      expect(loggerWarn).not.toHaveBeenCalled();
    });

    it('已有值但 JSON 损坏/不是对象时 fail-closed 为全部仅自己可见并告警', async () => {
      for (const raw of ['{bad json', 'null', '[]', 'true']) {
        userRepo.findOne.mockResolvedValueOnce({ userId: 7, spacePrivacy: raw });
        await expect(service.getSettings(7)).resolves.toEqual(PRIVATE_SPACE_PRIVACY);
      }
      expect(loggerWarn).toHaveBeenCalledTimes(4);
    });

    it('合法 JSON 中只信任真实布尔值：缺字段/非布尔项仅自己可见，显式 true/false 保留', async () => {
      userRepo.findOne.mockResolvedValue({
        userId: 7,
        spacePrivacy: JSON.stringify({ collect: true, like: false, follow: 'no' }),
      });

      await expect(service.getSettings(7)).resolves.toEqual({ collect: true, follow: false, fans: false, like: false });
      expect(loggerWarn).toHaveBeenCalledWith(expect.stringContaining('follow, fans'));
    });

    it('非法 userId 直接返回默认值，不查库', async () => {
      await expect(service.getSettings(0)).resolves.toEqual(DEFAULT_SPACE_PRIVACY);
      expect(userRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('findHiddenUserIds', () => {
    it('批量识别隐藏模块：本人跳过、缺失/已删用户按公开、损坏数据按全部隐藏、重复/非法 id 忽略', async () => {
      userRepo.find.mockResolvedValue([
        { userId: 7, spacePrivacy: settingsWith({ collect: false }) },
        { userId: 8, spacePrivacy: settingsWith({ collect: true }) },
        { userId: 10, spacePrivacy: '{bad json' },
      ]);

      await expect(service.findHiddenUserIds([7, 8, 9, 10, 7, 0, -1, 8], 'collect', 8)).resolves.toEqual([7, 10]);

      expect(userRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          select: ['userId', 'spacePrivacy'],
          where: expect.objectContaining({ delFlag: '0' }),
        }),
      );
      const where = userRepo.find.mock.calls[0][0].where;
      expect(where.userId).toEqual(In([7, 9, 10]));
    });

    it('只按指定模块判断，模块公开时不会被其他模块的隐藏设置误伤', async () => {
      userRepo.find.mockResolvedValue([{ userId: 7, spacePrivacy: settingsWith({ collect: false, like: true }) }]);

      await expect(service.findHiddenUserIds([7], 'like', 9)).resolves.toEqual([]);
      await expect(service.findHiddenUserIds([7], 'collect', 9)).resolves.toEqual([7]);
    });

    it('无有效他人 id（为空或只有本人）直接返回空，不查库', async () => {
      await expect(service.findHiddenUserIds([], 'collect', 8)).resolves.toEqual([]);
      await expect(service.findHiddenUserIds([8, 0, -1], 'collect', 8)).resolves.toEqual([]);
      expect(userRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('updateSettings', () => {
    it('在事务内锁用户行后读改写：只覆盖布尔字段并持久化完整 JSON', async () => {
      txRepo.findOne.mockResolvedValue({ userId: 7, spacePrivacy: settingsWith({ collect: false }) });

      const res = await service.updateSettings(7, { like: false, collect: 'bad' as any, anything: false } as any);

      expect(res).toEqual({ collect: false, follow: true, fans: true, like: false });
      expect(userRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(txRepo.findOne).toHaveBeenCalledWith({
        where: { userId: 7, delFlag: '0' },
        select: ['userId', 'spacePrivacy'],
        lock: { mode: 'pessimistic_write' },
      });
      expect(txRepo.update).toHaveBeenCalledWith({ userId: 7, delFlag: '0' }, { spacePrivacy: JSON.stringify(res) });
      // 更新不再走事务外的普通读，避免并发请求都读到旧快照
      expect(userRepo.findOne).not.toHaveBeenCalled();
    });

    it('库值损坏时只开放本次显式设为 true 的模块，其余保持 fail-closed', async () => {
      txRepo.findOne.mockResolvedValue({ userId: 7, spacePrivacy: '{bad json' });

      await expect(service.updateSettings(7, { like: true })).resolves.toEqual({ ...PRIVATE_SPACE_PRIVACY, like: true });
    });

    it('用户不存在或已软删时拒绝，不伪装成功保存', async () => {
      txRepo.findOne.mockResolvedValue(null);

      await expect(service.updateSettings(7, { like: false })).rejects.toMatchObject({ code: 400, msg: '用户不存在' });
      expect(txRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('assertVisible', () => {
    it('本人访问隐藏模块放行且不查库', async () => {
      await expect(service.assertVisible(7, 'like', 7)).resolves.toBeUndefined();
      expect(userRepo.findOne).not.toHaveBeenCalled();
    });

    it('访客/游客访问隐藏模块抛 403 业务异常', async () => {
      userRepo.findOne.mockResolvedValue({ userId: 7, spacePrivacy: settingsWith({ like: false }) });

      await expect(service.assertVisible(7, 'like', 9)).rejects.toMatchObject({ code: 403, msg: '该用户的点赞仅自己可见' });
      await expect(service.assertVisible(7, 'like')).rejects.toMatchObject({ code: 403 });
    });

    it('公开模块对访客放行', async () => {
      userRepo.findOne.mockResolvedValue({ userId: 7, spacePrivacy: settingsWith({ like: false }) });

      await expect(service.assertVisible(7, 'collect', 9)).resolves.toBeUndefined();
    });

    it('每个可配置模块都有独立开关，只拦截自己对应的模块', async () => {
      for (const module of SPACE_PRIVACY_KEYS) {
        userRepo.findOne.mockResolvedValueOnce({ userId: 7, spacePrivacy: settingsWith({ [module]: false }) });
        await expect(service.assertVisible(7, module, 9)).rejects.toMatchObject({ code: 403 });
        for (const other of SPACE_PRIVACY_KEYS.filter((key) => key !== module)) {
          userRepo.findOne.mockResolvedValueOnce({ userId: 7, spacePrivacy: settingsWith({ [module]: false }) });
          await expect(service.assertVisible(7, other as SpacePrivacyModule, 9)).resolves.toBeUndefined();
        }
      }
    });
  });
});
