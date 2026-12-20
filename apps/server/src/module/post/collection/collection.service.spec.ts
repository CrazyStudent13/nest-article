import { PostCollectionService } from './collection.service';
import { BusinessException } from 'src/common/exceptions/business.exception';

/**
 * 订阅写路径守卫：
 * - 自订阅拦截：订阅是「关注他人动态」语义，收藏集创建者不能订阅自己的收藏集
 * - 私密集不可订阅
 * - unsubscribe 对自订阅脏数据容忍：物理删行 + GREATEST 回减有 0 下限，脏数据可自愈不漂移
 */
describe('PostCollectionService.subscribe / unsubscribe（自订阅拦截与容忍）', () => {
  const manager = {
    findOne: jest.fn(),
    query: jest.fn(),
    increment: jest.fn(),
    delete: jest.fn(),
    // qb 链即 manager 自身：update/set/where 自返回，末端 execute
    createQueryBuilder: jest.fn(),
    update: jest.fn(),
    set: jest.fn(),
    where: jest.fn(),
    execute: jest.fn(),
  };
  const repos = {
    collectionRepo: {} as Record<string, any>,
    relationRepo: {} as Record<string, any>,
    subRepo: {} as Record<string, any>,
    articleRepo: { manager: { transaction: jest.fn() } },
  };
  const spacePrivacy = {
    assertVisible: jest.fn(),
    findHiddenUserIds: jest.fn(),
  };
  let service: PostCollectionService;

  const makeQueryChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['innerJoin', 'leftJoin', 'addSelect', 'select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
    chain.getCount = jest.fn().mockResolvedValue(0);
    return chain;
  };

  beforeEach(() => {
    jest.resetAllMocks();
    // transaction 直接以 mock manager 执行回调
    repos.articleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    for (const step of ['update', 'set', 'where']) {
      manager[step].mockReturnValue(manager);
    }
    manager.createQueryBuilder.mockReturnValue(manager);
    spacePrivacy.assertVisible.mockResolvedValue(undefined);
    spacePrivacy.findHiddenUserIds.mockResolvedValue([]);
    service = new PostCollectionService(repos.collectionRepo as any, repos.relationRepo as any, repos.subRepo as any, repos.articleRepo as any, spacePrivacy as any);
  });

  it('自订阅：400 拒绝，不落订阅行不增计数', async () => {
    manager.findOne.mockResolvedValueOnce({ id: 5, userId: 7, visibility: '0', subscriberCount: 3, delFlag: '0' });

    await expect(service.subscribe(5, 7)).rejects.toMatchObject({ code: 400, msg: '不能订阅自己的收藏集' });

    expect(manager.query).not.toHaveBeenCalled();
    expect(manager.increment).not.toHaveBeenCalled();
  });

  it('订阅他人公开收藏集：INSERT IGNORE 落行并增计数', async () => {
    manager.findOne
      .mockResolvedValueOnce({ id: 5, userId: 99, visibility: '0', subscriberCount: 3, delFlag: '0' })
      .mockResolvedValueOnce({ subscriberCount: 4 });
    manager.query.mockResolvedValue({ affectedRows: 1 });

    const res = await service.subscribe(5, 7);

    expect(manager.query).toHaveBeenCalledWith('INSERT IGNORE INTO post_collection_sub (collection_id, user_id) VALUES (?, ?)', [5, 7]);
    expect(manager.increment).toHaveBeenCalledWith(expect.any(Function), { id: 5 }, 'subscriberCount', 1);
    expect(spacePrivacy.assertVisible).toHaveBeenCalledWith(99, 'collect', 7);
    expect(res.data).toEqual({ subscribed: true, subscriberCount: 4 });
  });

  it('收藏集主人隐藏 collect：不可新订阅，不落订阅行也不暴露订阅数', async () => {
    manager.findOne.mockResolvedValueOnce({ id: 5, userId: 99, visibility: '0', subscriberCount: 3, delFlag: '0' });
    spacePrivacy.assertVisible.mockRejectedValueOnce(new BusinessException(403, '该用户的收藏集仅自己可见'));

    await expect(service.subscribe(5, 7)).rejects.toMatchObject({ code: 403 });

    expect(spacePrivacy.assertVisible).toHaveBeenCalledWith(99, 'collect', 7);
    expect(manager.query).not.toHaveBeenCalled();
    expect(manager.increment).not.toHaveBeenCalled();
  });

  it('私密集不可订阅：500 拒绝', async () => {
    manager.findOne.mockResolvedValueOnce({ id: 5, userId: 99, visibility: '1', subscriberCount: 0, delFlag: '0' });

    await expect(service.subscribe(5, 7)).rejects.toMatchObject({ code: 500, msg: '私密收藏集不可订阅' });
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('历史自订阅脏数据退订：物理删行 + GREATEST 回减（0 下限，账目不漂移）', async () => {
    manager.findOne
      .mockResolvedValueOnce({ id: 5, userId: 7, visibility: '0', subscriberCount: 1, delFlag: '0' })
      .mockResolvedValueOnce({ subscriberCount: 0 });
    manager.delete.mockResolvedValue({ affected: 1 });
    manager.execute.mockResolvedValue(undefined);

    const res = await service.unsubscribe(5, 7);

    expect(manager.delete).toHaveBeenCalledWith(expect.any(Function), { collectionId: 5, userId: 7 });
    // 回减表达式必须带 0 下限：计数已漂移为 0 时再退订不会被减成负数
    expect(manager.set).toHaveBeenCalledWith({ subscriberCount: expect.any(Function) });
    expect(manager.execute).toHaveBeenCalled();
    expect(res.data).toEqual({ subscribed: false, subscriberCount: 0 });
  });

  it('未订阅直接退订：不回减计数（幂等）', async () => {
    manager.findOne.mockResolvedValueOnce({ id: 5, userId: 99, visibility: '0', subscriberCount: 3, delFlag: '0' });
    manager.delete.mockResolvedValue({ affected: 0 });

    const res = await service.unsubscribe(5, 7);

    expect(manager.update).not.toHaveBeenCalled();
    expect(res.data).toEqual({ subscribed: false, subscriberCount: 3 });
  });

  describe('收藏集隐私在跨用户读路径上的投影过滤', () => {
    beforeEach(() => {
      repos.collectionRepo.manager = {
        getRepository: jest.fn().mockReturnValue({ find: jest.fn().mockResolvedValue([]) }),
      };
    });

    it('我的订阅列表：创建者把 collect 设为仅自己可见时，在分页前排除其收藏集（本人收藏自己的脏行不受影响由隐私服务处理）', async () => {
      const candidateQb = makeQueryChain();
      candidateQb.getRawMany.mockResolvedValue([{ ownerId: 99 }, { ownerId: 100 }]);
      const mainQb = makeQueryChain();
      repos.subRepo.createQueryBuilder = jest.fn().mockReturnValueOnce(candidateQb).mockReturnValueOnce(mainQb);
      spacePrivacy.findHiddenUserIds.mockResolvedValue([99]);

      const res = await service.findGuestSubscribed({ userId: 7, pageNum: 1, pageSize: 10 } as any, { userId: 7 } as any);

      expect(candidateQb.where).toHaveBeenCalledWith('candidateSub.userId = :subscriberId', { subscriberId: 7 });
      expect(spacePrivacy.assertVisible).toHaveBeenCalledWith(7, 'collect', 7);
      expect(spacePrivacy.findHiddenUserIds).toHaveBeenCalledWith([99, 100], 'collect', 7);
      expect(mainQb.andWhere).toHaveBeenCalledWith('collection.userId NOT IN (:...hiddenOwnerIds)', { hiddenOwnerIds: [99] });
      expect(mainQb.getCount).toHaveBeenCalled();
      expect(res.data).toEqual({ list: [], total: 0 });
    });

    it('我的订阅列表：没有任何隐藏创建者时不追加空 NOT IN 条件', async () => {
      const candidateQb = makeQueryChain();
      const mainQb = makeQueryChain();
      repos.subRepo.createQueryBuilder = jest.fn().mockReturnValueOnce(candidateQb).mockReturnValueOnce(mainQb);
      spacePrivacy.findHiddenUserIds.mockResolvedValue([]);

      await service.findGuestSubscribed({ userId: 7, pageNum: 1, pageSize: 10 } as any, { userId: 7 } as any);

      const conditions = mainQb.andWhere.mock.calls.map((call) => String(call[0]));
      expect(conditions.some((condition) => condition.includes('hiddenOwnerIds'))).toBe(false);
    });

    it('收到的收藏列表：和订阅列表同口径排除隐藏创建者，并同时作用于 total 计数', async () => {
      const candidateQb = makeQueryChain();
      candidateQb.getRawMany.mockResolvedValue([{ ownerId: 99 }, { ownerId: 100 }]);
      const mainQb = makeQueryChain();
      repos.relationRepo.createQueryBuilder = jest.fn().mockReturnValueOnce(candidateQb).mockReturnValueOnce(mainQb);
      spacePrivacy.findHiddenUserIds.mockResolvedValue([99]);

      const res = await service.findReceivedList(7, { pageNum: 1, pageSize: 10 } as any);

      expect(spacePrivacy.findHiddenUserIds).toHaveBeenCalledWith([99, 100], 'collect', 7);
      expect(mainQb.andWhere).toHaveBeenCalledWith('collection.userId NOT IN (:...hiddenOwnerIds)', { hiddenOwnerIds: [99] });
      expect(mainQb.getCount).toHaveBeenCalled();
      expect(res.data).toEqual({ list: [], total: 0 });
    });
  });
});
