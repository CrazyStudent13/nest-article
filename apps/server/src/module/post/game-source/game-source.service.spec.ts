import { BusinessException } from 'src/common/exceptions/business.exception';
import { GAME_SYNC_BUSY_MESSAGE, GameSourceService } from './game-source.service';

describe('GameSourceService', () => {
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getMany = jest.fn().mockResolvedValue([]);
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    chain.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    return chain;
  };

  let gameChain: ReturnType<typeof makeChain>;
  let syncChain: ReturnType<typeof makeChain>;
  const gameRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const syncRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const steamProvider = {
    source: 'steam',
    fetchGame: jest.fn(),
  };

  let service: GameSourceService;

  const baseGame = () => ({
    id: 48,
    name: '剑星',
    icon: 'https://example.com/icon.png',
    steamAppId: 3489700,
    delFlag: '0',
    originalName: null,
    developer: '',
    publisher: null,
    releaseDate: null,
    languages: null,
    ageRating: null,
    fileSize: null,
    genres: null,
    platforms: 'Steam',
    aliasesZhHans: null,
    aliasesZhHant: null,
    aliasesEn: null,
    aliasesJa: null,
    aliasesKo: null,
    cover: '',
    storeUrl: null,
    storeLinks: null,
    descriptionZhHans: '',
    descriptionZhHant: null,
    descriptionEn: null,
    descriptionJa: null,
    descriptionKo: null,
  });

  const fetchedBase = () => ({
    originalName: 'Stellar Blade™',
    developer: 'SHIFT UP Corporation',
    publisher: 'PlayStation Publishing LLC',
    releaseDate: '2025-06-11',
    languages: '简体中文,英语',
    ageRating: '18+',
    fileSize: '75 GB',
    genres: '动作,冒险,角色扮演',
    platforms: 'Steam',
    aliasesZhHans: '剑星',
    aliasesZhHant: '劍星',
    aliasesEn: 'Stellar Blade™',
    aliasesJa: 'Stellar Blade™',
    aliasesKo: '스텔라 블레이드™',
    cover: 'https://example.com/header.jpg',
    storeUrl: 'https://store.steampowered.com/app/3489700/',
    descriptionZhHans: '中文简介',
  });

  beforeEach(() => {
    jest.resetAllMocks();
    gameChain = makeChain();
    syncChain = makeChain();
    gameRepo.createQueryBuilder.mockReturnValue(gameChain);
    syncRepo.createQueryBuilder.mockReturnValue(syncChain);
    syncRepo.create.mockImplementation((entity) => entity);
    syncRepo.save.mockImplementation(async (entity) => ({ ...entity, id: 10 }));
    gameRepo.update.mockResolvedValue({ affected: 1 });
    syncRepo.update.mockResolvedValue({ affected: 1 });
    service = new GameSourceService(gameRepo as any, syncRepo as any, steamProvider as any);
  });

  describe('syncGame', () => {
    it('成功同步：空字段自动写入、落成功记录并刷新校对时间', async () => {
      gameRepo.findOne.mockResolvedValue(baseGame());
      steamProvider.fetchGame.mockResolvedValue(fetchedBase());

      const result = await service.syncGame(48, 'manual', '管理员');

      expect(steamProvider.fetchGame).toHaveBeenCalledWith(3489700);
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 48 },
        expect.objectContaining({
          originalName: 'Stellar Blade™',
          developer: 'SHIFT UP Corporation',
          publisher: 'PlayStation Publishing LLC',
          releaseDate: '2025-06-11',
          languages: '简体中文,英语',
          ageRating: '18+',
          fileSize: '75 GB',
          genres: '动作,冒险,角色扮演',
          aliasesZhHant: '劍星',
          aliasesEn: 'Stellar Blade™',
          aliasesJa: 'Stellar Blade™',
          aliasesKo: '스텔라 블레이드™',
          cover: 'https://example.com/header.jpg',
          storeUrl: 'https://store.steampowered.com/app/3489700/',
          storeLinks: [{ platform: 'Steam', url: 'https://store.steampowered.com/app/3489700/' }],
          descriptionZhHans: '中文简介',
          updateBy: '管理员',
          updateTime: expect.any(Date),
        }),
      );
      expect(syncRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          gameId: 48,
          gameName: '剑星',
          gameIcon: 'https://example.com/icon.png',
          source: 'steam',
          sourceKey: '3489700',
          triggerType: 'manual',
          status: 'success',
          operator: '管理员',
          autoFilled: expect.arrayContaining([expect.objectContaining({ field: 'developer' })]),
          conflicts: [],
        }),
      );
      expect(result.recordId).toBe(10);
      expect(result.conflicts).toEqual([]);
      expect(result.autoFilled.length).toBeGreaterThan(0);
    });

    it('已有值冲突时保留现值，不把冲突字段写入更新', async () => {
      gameRepo.findOne.mockResolvedValue({ ...baseGame(), developer: '其他开发商' });
      steamProvider.fetchGame.mockResolvedValue({
        developer: 'SHIFT UP Corporation',
        publisher: 'PlayStation Publishing LLC',
      });

      const result = await service.syncGame(48, 'manual', '管理员');

      const payload = gameRepo.update.mock.calls[0][1];
      expect(payload.developer).toBeUndefined();
      expect(payload.publisher).toBe('PlayStation Publishing LLC');
      expect(result.conflicts).toEqual([
        expect.objectContaining({
          field: 'developer',
          currentValue: '其他开发商',
          suggestedValue: 'SHIFT UP Corporation',
          status: 'pending',
        }),
      ]);
    });

    it('无字段变化也刷新 updateTime 校对时间', async () => {
      gameRepo.findOne.mockResolvedValue({ ...baseGame(), developer: 'SHIFT UP Corporation' });
      steamProvider.fetchGame.mockResolvedValue({ developer: 'SHIFT UP Corporation' });

      await service.syncGame(48, 'manual', '管理员');

      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 48 },
        expect.objectContaining({ updateBy: '管理员', updateTime: expect.any(Date) }),
      );
      expect(gameRepo.update.mock.calls[0][1].developer).toBeUndefined();
    });

    it('缺少 Steam AppID 直接报错且不请求外部接口', async () => {
      gameRepo.findOne.mockResolvedValue({ ...baseGame(), steamAppId: null });

      await expect(service.syncGame(48)).rejects.toMatchObject({ msg: '该游戏未设置 Steam AppID，无法同步' });
      expect(steamProvider.fetchGame).not.toHaveBeenCalled();
      expect(syncRepo.save).not.toHaveBeenCalled();
    });

    it('抓取失败时落 failed 记录并抛出异常，不更新游戏字段', async () => {
      gameRepo.findOne.mockResolvedValue(baseGame());
      steamProvider.fetchGame.mockRejectedValue(new BusinessException(500, 'Steam 请求超时（AppID 3489700）'));

      await expect(service.syncGame(48, 'manual', '管理员')).rejects.toMatchObject({
        msg: 'Steam 请求超时（AppID 3489700）',
      });

      expect(gameRepo.update).not.toHaveBeenCalled();
      expect(syncRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'failed',
          errorMessage: 'Steam 请求超时（AppID 3489700）',
          conflicts: [],
          autoFilled: [],
          operator: '管理员',
        }),
      );
    });

    it('同一时间只允许一个同步任务，执行结束后释放锁', async () => {
      let resolveFetch: (value: ReturnType<typeof fetchedBase>) => void = () => {};
      gameRepo.findOne.mockResolvedValue(baseGame());
      steamProvider.fetchGame.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
      );

      const first = service.syncGame(48, 'manual', '管理员');
      await Promise.resolve();

      await expect(service.syncGame(48, 'manual', '管理员')).rejects.toMatchObject({ msg: GAME_SYNC_BUSY_MESSAGE });
      resolveFetch(fetchedBase());
      await expect(first).resolves.toMatchObject({ gameId: 48 });

      steamProvider.fetchGame.mockResolvedValueOnce({});
      await expect(service.syncGame(48, 'manual', '管理员')).resolves.toMatchObject({ gameId: 48 });
    });
  });

  describe('resolveConflict', () => {
    const makeRecord = () => ({
      id: 10,
      gameId: 48,
      conflicts: [
        {
          field: 'developer',
          label: '开发商',
          currentValue: '旧开发商',
          suggestedValue: '新开发商',
          status: 'pending',
        },
        {
          field: 'publisher',
          label: '发行商',
          currentValue: '旧发行商',
          suggestedValue: '新发行商',
          status: 'pending',
        },
        {
          field: 'releaseDate',
          label: '发售日期',
          currentValue: '2024-01-01',
          suggestedValue: '2025-06-11',
          status: 'ignored',
        },
      ],
    });

    it('采用单个字段：写入游戏并刷新校对时间，仅标记该冲突为 adopted', async () => {
      syncRepo.findOne.mockResolvedValue(makeRecord());
      gameRepo.findOne.mockResolvedValue(baseGame());

      const res = await service.resolveConflict({ recordId: 10, field: 'developer', action: 'adopt' }, '管理员');

      expect(res).toEqual({ resolved: 1, action: 'adopt' });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 48 },
        expect.objectContaining({ developer: '新开发商', updateBy: '管理员', updateTime: expect.any(Date) }),
      );
      expect(gameRepo.update.mock.calls[0][1].publisher).toBeUndefined();
      const nextConflicts = syncRepo.update.mock.calls[0][1].conflicts;
      expect(nextConflicts.map((item: any) => [item.field, item.status])).toEqual([
        ['developer', 'adopted'],
        ['publisher', 'pending'],
        ['releaseDate', 'ignored'],
      ]);
    });

    it('不传 field 时采用该记录全部待处理冲突', async () => {
      syncRepo.findOne.mockResolvedValue(makeRecord());
      gameRepo.findOne.mockResolvedValue(baseGame());

      const res = await service.resolveConflict({ recordId: 10, action: 'adopt' });

      expect(res).toEqual({ resolved: 2, action: 'adopt' });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 48 },
        expect.objectContaining({ developer: '新开发商', publisher: '新发行商' }),
      );
      const nextConflicts = syncRepo.update.mock.calls[0][1].conflicts;
      expect(nextConflicts.map((item: any) => item.status)).toEqual(['adopted', 'adopted', 'ignored']);
    });

    it('采用年龄分级/游戏容量等新增冲突字段：写入游戏并刷新校对时间', async () => {
      syncRepo.findOne.mockResolvedValue({
        id: 10,
        gameId: 48,
        conflicts: [
          {
            field: 'ageRating',
            label: '年龄分级',
            currentValue: '12+',
            suggestedValue: '18+',
            status: 'pending',
          },
          {
            field: 'fileSize',
            label: '游戏容量',
            currentValue: '60 GB',
            suggestedValue: '75 GB',
            status: 'pending',
          },
        ],
      });
      gameRepo.findOne.mockResolvedValue(baseGame());

      const res = await service.resolveConflict({ recordId: 10, action: 'adopt' }, '管理员');

      expect(res).toEqual({ resolved: 2, action: 'adopt' });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 48 },
        expect.objectContaining({
          ageRating: '18+',
          fileSize: '75 GB',
          updateBy: '管理员',
          updateTime: expect.any(Date),
        }),
      );
    });

    it('忽略冲突：不更新游戏字段，仅记录 ignored', async () => {
      syncRepo.findOne.mockResolvedValue(makeRecord());

      const res = await service.resolveConflict({ recordId: 10, field: 'publisher', action: 'ignore' }, '管理员');

      expect(res).toEqual({ resolved: 1, action: 'ignore' });
      expect(gameRepo.update).not.toHaveBeenCalled();
      const nextConflicts = syncRepo.update.mock.calls[0][1].conflicts;
      expect(nextConflicts.map((item: any) => [item.field, item.status])).toEqual([
        ['developer', 'pending'],
        ['publisher', 'ignored'],
        ['releaseDate', 'ignored'],
      ]);
    });

    it('记录不存在、无待处理冲突或目标已处理时抛业务异常', async () => {
      syncRepo.findOne.mockResolvedValue(null);
      await expect(service.resolveConflict({ recordId: 10, action: 'adopt' })).rejects.toMatchObject({
        msg: '同步记录不存在',
      });

      syncRepo.findOne.mockResolvedValue({
        id: 10,
        gameId: 48,
        conflicts: [{ field: 'developer', status: 'ignored' }],
      });
      await expect(service.resolveConflict({ recordId: 10, action: 'ignore' })).rejects.toMatchObject({
        msg: '该同步记录没有待处理的冲突',
      });

      syncRepo.findOne.mockResolvedValue(makeRecord());
      await expect(
        service.resolveConflict({ recordId: 10, field: 'descriptionEn', action: 'adopt' }),
      ).rejects.toMatchObject({ msg: '冲突项不存在或已处理' });
    });

    it('采用时游戏已删除则拒绝写入且不标记冲突状态', async () => {
      syncRepo.findOne.mockResolvedValue(makeRecord());
      gameRepo.findOne.mockResolvedValue(null);

      await expect(
        service.resolveConflict({ recordId: 10, field: 'developer', action: 'adopt' }),
      ).rejects.toMatchObject({ msg: '游戏不存在或已删除，无法采用抓取值' });
      expect(gameRepo.update).not.toHaveBeenCalled();
      expect(syncRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('getSummary / getOverview', () => {
    const latestSuccess = {
      id: 10,
      gameId: 48,
      gameName: '记录快照名',
      gameIcon: null,
      source: 'steam',
      sourceKey: '3489700',
      triggerType: 'manual',
      status: 'success',
      errorMessage: null,
      operator: 'admin',
      syncedAt: new Date('2026-12-31T10:00:00.000Z'),
      autoFilled: [{ field: 'cover', label: '封面', value: 'https://example.com/c.jpg' }],
      conflicts: [
        {
          field: 'developer',
          label: '开发商',
          currentValue: '旧',
          suggestedValue: '新',
          status: 'pending',
        },
        {
          field: 'publisher',
          label: '发行商',
          currentValue: '旧',
          suggestedValue: '新',
          status: 'ignored',
        },
      ],
    };
    const latestFailed = {
      id: 9,
      gameId: 47,
      gameName: '失败游戏',
      gameIcon: null,
      source: 'steam',
      sourceKey: '111',
      triggerType: 'schedule',
      status: 'failed',
      errorMessage: 'Steam 接口返回 HTTP 500',
      operator: 'system',
      syncedAt: new Date('2026-12-31T09:00:00.000Z'),
      autoFilled: null,
      conflicts: null,
    };

    beforeEach(() => {
      syncChain.getRawMany.mockResolvedValue([{ id: '10' }, { id: '9' }]);
      syncRepo.find.mockResolvedValueOnce([latestSuccess, latestFailed]).mockResolvedValueOnce([latestSuccess, latestFailed]);
      syncRepo.count.mockImplementation((options?: { where?: unknown }) =>
        Promise.resolve(options?.where ? 1 : 12),
      );
      gameRepo.find.mockResolvedValue([{ id: 48, name: '剑星', icon: 'https://example.com/icon.png' }]);
    });

    it('摘要统计待处理冲突游戏数、冲突数与失败记录数', async () => {
      const summary = await service.getSummary();

      expect(summary).toEqual({
        pendingGames: 1,
        pendingConflicts: 1,
        totalRecords: 12,
        failedRecords: 1,
      });
    });

    it('总览按游戏取最新记录生成冲突分组，并返回最近记录（含补齐/失败信息）', async () => {
      const overview = await service.getOverview();

      expect(overview.summary.pendingConflicts).toBe(1);
      expect(overview.conflictGroups).toEqual([
        expect.objectContaining({
          gameId: 48,
          gameName: '剑星',
          gameIcon: 'https://example.com/icon.png',
          recordId: 10,
          syncedAt: '2026-12-31T10:00:00.000Z',
        }),
      ]);
      expect(overview.conflictGroups[0].conflicts).toEqual([
        expect.objectContaining({
          recordId: 10,
          field: 'developer',
          currentValue: '旧',
          suggestedValue: '新',
          status: 'pending',
        }),
        expect.objectContaining({
          recordId: 10,
          field: 'publisher',
          status: 'ignored',
        }),
      ]);
      expect(overview.records).toEqual([
        expect.objectContaining({
          id: 10,
          gameName: '剑星',
          status: 'success',
          autoFilledCount: 1,
          conflictCount: 2,
          pendingConflictCount: 1,
          errorMessage: null,
        }),
        expect.objectContaining({
          id: 9,
          gameName: '失败游戏',
          status: 'failed',
          autoFilledCount: 0,
          conflictCount: 0,
          errorMessage: 'Steam 接口返回 HTTP 500',
          triggerType: 'schedule',
        }),
      ]);
    });

    it('冲突全部处理完后保留分组可回看，但不再计入待处理摘要', async () => {
      const resolved = {
        ...latestSuccess,
        conflicts: latestSuccess.conflicts.map((item) => ({ ...item, status: 'adopted' })),
      };
      syncChain.getRawMany.mockResolvedValue([{ id: '10' }]);
      syncRepo.find.mockReset().mockResolvedValueOnce([resolved]).mockResolvedValueOnce([resolved]);

      const overview = await service.getOverview();

      expect(overview.conflictGroups).toHaveLength(1);
      expect(overview.conflictGroups[0].conflicts.map((item) => item.status)).toEqual(['adopted', 'adopted']);
      expect(overview.summary.pendingConflicts).toBe(0);
      expect(overview.summary.pendingGames).toBe(0);
    });
  });

  describe('syncOneBySchedule', () => {
    it('每次只同步一条：优先选择从未同步或最久未同步的游戏', async () => {
      gameChain.getMany.mockResolvedValue([
        { id: 1, name: '已同步游戏', steamAppId: 111 },
        { id: 2, name: '待同步游戏', steamAppId: 222 },
      ]);
      syncChain.getRawMany.mockResolvedValue([{ gameId: 1, lastSyncedAt: '2026-12-31T10:00:00.000Z' }]);
      gameRepo.findOne.mockResolvedValue({ ...baseGame(), id: 2, name: '待同步游戏', steamAppId: 222 });
      steamProvider.fetchGame.mockResolvedValue({});

      await service.syncOneBySchedule();

      expect(steamProvider.fetchGame).toHaveBeenCalledTimes(1);
      expect(steamProvider.fetchGame).toHaveBeenCalledWith(222);
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 2 },
        expect.objectContaining({ updateBy: 'system', updateTime: expect.any(Date) }),
      );
      expect(syncRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ gameId: 2, triggerType: 'schedule', operator: 'system', status: 'success' }),
      );
    });

    it('没有可同步游戏时直接跳过', async () => {
      gameChain.getMany.mockResolvedValue([]);

      await service.syncOneBySchedule();

      expect(steamProvider.fetchGame).not.toHaveBeenCalled();
      expect(syncRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('所有游戏最近同步时间相同时按游戏 ID 升序轮转', async () => {
      gameChain.getMany.mockResolvedValue([
        { id: 5, name: '游戏5', steamAppId: 555 },
        { id: 3, name: '游戏3', steamAppId: 333 },
      ]);
      syncChain.getRawMany.mockResolvedValue([
        { gameId: 5, lastSyncedAt: '2026-12-31T10:00:00.000Z' },
        { gameId: 3, lastSyncedAt: '2026-12-31T10:00:00.000Z' },
      ]);
      gameRepo.findOne.mockResolvedValue({ ...baseGame(), id: 3, name: '游戏3', steamAppId: 333 });
      steamProvider.fetchGame.mockResolvedValue({});

      await service.syncOneBySchedule();

      expect(steamProvider.fetchGame).toHaveBeenCalledWith(333);
    });

    it('已被手动同步占用锁时跳过本次定时同步', async () => {
      let resolveFetch: (value: Record<string, never>) => void = () => {};
      gameRepo.findOne.mockResolvedValue(baseGame());
      steamProvider.fetchGame.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
      );

      const manual = service.syncGame(48, 'manual', '管理员');
      await Promise.resolve();
      gameChain.getMany.mockResolvedValue([{ id: 48, name: '剑星', steamAppId: 3489700 }]);
      syncChain.getRawMany.mockResolvedValue([]);

      await expect(service.syncOneBySchedule()).resolves.toBeUndefined();
      resolveFetch({});
      await manual;

      expect(steamProvider.fetchGame).toHaveBeenCalledTimes(1);
    });
  });
});
