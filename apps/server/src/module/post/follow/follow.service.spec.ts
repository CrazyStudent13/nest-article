import { In } from 'typeorm';
import { PostFollowService } from './follow.service';
import { MutualFilterEnum } from './dto/index';

/**
 * 关注服务核心路径：
 * - 写路径幂等（INSERT IGNORE + 唯一索引）、自关注/目标不存在拦截、fanNum 读时 COUNT
 * - status 的互关短路（未关注不再回查反向关系）
 * - 管理删除纯明细删除（无计数回减）
 * 查询构建器 mock 与 notify spec 同款：链式自返回 + 末端取数
 */
describe('PostFollowService', () => {
  // qb 链工厂：select/addSelect/where/andWhere/leftJoin/groupBy/skip/take/orderBy/addOrderBy 自返回
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy', 'skip', 'take', 'orderBy', 'addOrderBy']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
    chain.getCount = jest.fn().mockResolvedValue(0);
    return chain;
  };

  const followChain = makeChain();
  const countChain = makeChain();

  const followRepo = {
    // guest list 主链与 countFans 聚合链各取各的 builder
    createQueryBuilder: jest.fn().mockImplementation(() => (followChain as any)),
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    count: jest.fn().mockResolvedValue(0),
    query: jest.fn().mockResolvedValue([]),
    manager: { transaction: jest.fn() },
  };
  const userRepo = {
    manager: { transaction: jest.fn() },
  };
  let service: PostFollowService;

  beforeEach(() => {
    jest.resetAllMocks();
    followRepo.createQueryBuilder.mockImplementation(() => followChain);
    followRepo.find.mockResolvedValue([]);
    followRepo.findOne.mockResolvedValue(null);
    followRepo.count.mockResolvedValue(0);
    followRepo.query.mockResolvedValue([]);
    for (const step of ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy', 'skip', 'take', 'orderBy', 'addOrderBy']) {
      followChain[step].mockReturnValue(followChain);
      countChain[step].mockReturnValue(countChain);
    }
    followChain.getRawMany.mockResolvedValue([]);
    followChain.getRawAndEntities.mockResolvedValue({ raw: [], entities: [] });
    followChain.getCount.mockResolvedValue(0);
    countChain.getRawMany.mockResolvedValue([]);
    countChain.getCount.mockResolvedValue(0);
    // 事务直接以 mock manager 执行回调（follow/unfocus 用 userRepo.manager，removeByIds 用 followRepo.manager）
    const manager = makeManager();
    userRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    followRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    service = new PostFollowService(followRepo as any, userRepo as any, { assertVisible: jest.fn().mockResolvedValue(undefined) } as any);
  });

  // 事务内 manager：findOne/query/count/delete 各自独立 mock，测试内按需覆写
  const makeManager = () => ({
    findOne: jest.fn().mockResolvedValue(null),
    query: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    count: jest.fn().mockResolvedValue(0),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    find: jest.fn().mockResolvedValue([]),
  });

  describe('follow', () => {
    it('不能关注自己：直接抛业务异常，不发任何查询', async () => {
      await expect(service.follow(7, 7)).rejects.toMatchObject({ msg: '不能关注自己' });
      expect(userRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('目标用户不存在：抛业务异常', async () => {
      const manager = makeManager();
      manager.findOne.mockResolvedValue(null);
      userRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await expect(service.follow(404, 7)).rejects.toMatchObject({ msg: '用户不存在' });
    });

    it('关注成功：INSERT IGNORE 参数为（关注人, 被关注人），fanNum 读时 COUNT', async () => {
      const manager = makeManager();
      manager.findOne.mockResolvedValue({ userId: 8 }); // 目标用户存在
      manager.query.mockResolvedValue({ affectedRows: 1 }); // 新插入
      manager.count.mockResolvedValue(2);
      userRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      const res = await service.follow(8, 7);

      expect(manager.query).toHaveBeenCalledWith('INSERT IGNORE INTO post_follow (follower_id, following_id) VALUES (?, ?)', [7, 8]);
      expect(manager.count).toHaveBeenCalledWith(expect.anything(), { where: { followingId: 8 } });
      expect(res.data).toEqual({ followed: true, fanNum: 2 });
    });

    it('重复关注幂等：affectedRows=0 仍返回已关注（不回读区分）', async () => {
      const manager = makeManager();
      manager.findOne.mockResolvedValue({ userId: 8 });
      manager.query.mockResolvedValue({ affectedRows: 0 });
      manager.count.mockResolvedValue(5);
      userRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      const res = await service.follow(8, 7);

      expect(res.data).toEqual({ followed: true, fanNum: 5 });
    });
  });

  describe('unfollow', () => {
    it('取关：按（关注人, 被关注人）物理删除，fanNum 随行数回落', async () => {
      const manager = makeManager();
      manager.count.mockResolvedValue(1);
      userRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      const res = await service.unfollow(8, 7);

      expect(manager.delete).toHaveBeenCalledWith(expect.anything(), { followerId: 7, followingId: 8 });
      expect(res.data).toEqual({ followed: false, fanNum: 1 });
    });
  });

  describe('status', () => {
    beforeEach(() => {
      // status 只走 countFans 一条 qb 链，指向聚合链（默认 implementation 指向主查询链）
      followRepo.createQueryBuilder.mockReturnValue(countChain);
    });

    it('未关注：不再回查反向关系（互关短路），fanNum 走 GROUP BY 聚合', async () => {
      countChain.getRawMany.mockResolvedValue([{ fid: 8, cnt: '3' }]);

      const res = await service.status(8, 7);

      // 只有一次 findOne（我→TA），第二次（TA→我）未被触发
      expect(followRepo.findOne).toHaveBeenCalledTimes(1);
      expect(followRepo.findOne).toHaveBeenCalledWith({ where: { followerId: 7, followingId: 8 }, select: ['id'] });
      expect(res.data).toEqual({ followed: false, mutual: false, fanNum: 3 });
    });

    it('已关注且互关：双向 findOne 命中，mutual=true', async () => {
      followRepo.findOne
        .mockResolvedValueOnce({ id: 1 }) // 我→TA 存在
        .mockResolvedValueOnce({ id: 2 }); // TA→我 存在
      countChain.getRawMany.mockResolvedValue([{ fid: 8, cnt: '9' }]);

      const res = await service.status(8, 7);

      expect(followRepo.findOne).toHaveBeenCalledTimes(2);
      expect(res.data).toEqual({ followed: true, mutual: true, fanNum: 9 });
    });

    it('已关注但未互关：第二次 findOne 落空，mutual=false', async () => {
      followRepo.findOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce(null);
      countChain.getRawMany.mockResolvedValue([]);

      const res = await service.status(8, 7);

      expect(res.data).toEqual({ followed: true, mutual: false, fanNum: 0 });
    });
  });

  describe('findMyFans', () => {
    // 列表主链 + countFans 聚合链按调用先后分配；count/query 走仓库级 mock
    const makeFanChains = () => {
      const listChain = makeChain();
      listChain.getRawAndEntities.mockResolvedValue({
        raw: [
          {
            follow_follower_id: 8,
            user_nick_name: '粉丝A',
            user_avatar: null,
            user_signature: 'signature',
            follow_create_time: '2026-11-30T00:00:00.000Z',
          },
        ],
        entities: [],
      });
      listChain.getCount.mockResolvedValue(1);
      countChain.getRawMany.mockResolvedValue([{ fid: 8, cnt: '3' }]);
      followRepo.createQueryBuilder.mockReturnValueOnce(listChain).mockReturnValueOnce(countChain);
      followRepo.count.mockResolvedValue(4);
      followRepo.query.mockResolvedValue([{ cnt: '2' }]);
      // 互关解析：我→TA、TA→我 双向命中
      followRepo.find.mockResolvedValueOnce([{ followingId: 8 }]).mockResolvedValueOnce([{ followerId: 8 }]);
      return listChain;
    };

    it('全部粉丝：行映射 + 粉丝数/访问者状态回填 + 头部统计（总数/互关数）', async () => {
      makeFanChains();

      const res = await service.findMyFans(7, {} as any);

      expect(res.data).toEqual({
        list: [
          {
            userId: 8,
            nickName: '粉丝A',
            avatar: null,
            signature: 'signature',
            followTime: '2026-11-30T00:00:00.000Z',
            fanNum: 3,
            followState: 'mutual',
          },
        ],
        total: 1,
        totalCount: 4,
        mutualNum: 2,
      });
      // 粉丝方向：总数按 followingId 统计；互关数走自连接 COUNT，参数为当前登录人
      expect(followRepo.count).toHaveBeenCalledWith({ where: { followingId: 7 } });
      expect(followRepo.query).toHaveBeenCalledWith(expect.stringContaining('INNER JOIN post_follow b'), [7]);
    });

    it('互关筛选：追加「粉丝 ∩ 我关注的人」子查询条件', async () => {
      const listChain = makeFanChains();

      await service.findMyFans(7, { type: MutualFilterEnum.MUTUAL } as any);

      expect(listChain.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('SELECT mr.following_id FROM post_follow mr WHERE mr.follower_id = :userId'),
        { userId: 7 },
      );
    });

    it('昵称搜索：追加 sys_user 昵称 LIKE 条件', async () => {
      const listChain = makeFanChains();

      await service.findMyFans(7, { keyword: '粉丝' } as any);

      expect(listChain.andWhere).toHaveBeenCalledWith('user.nickName LIKE :user_nickName_kw', {
        user_nickName_kw: '%粉丝%',
      });
    });

    it('我的关注：方向对调——取 following_id 行、按 followerId 统计总数，互关子查询反向', async () => {
      const listChain = makeChain();
      listChain.getRawAndEntities.mockResolvedValue({
        raw: [{ follow_following_id: 9, user_nick_name: '关注B', user_avatar: null, user_signature: null, follow_create_time: null }],
        entities: [],
      });
      listChain.getCount.mockResolvedValue(1);
      countChain.getRawMany.mockResolvedValue([]);
      followRepo.createQueryBuilder.mockReturnValueOnce(listChain);
      followRepo.count.mockResolvedValue(3);
      followRepo.query.mockResolvedValue([{ cnt: '0' }]);
      followRepo.find.mockResolvedValue([]);

      const res = await service.findFollowing(7, { type: MutualFilterEnum.MUTUAL } as any);

      expect(listChain.where).toHaveBeenCalledWith('follow.followerId = :userId', { userId: 7 });
      expect(listChain.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('SELECT mr.follower_id FROM post_follow mr WHERE mr.following_id = :userId'),
        { userId: 7 },
      );
      expect(followRepo.count).toHaveBeenCalledWith({ where: { followerId: 7 } });
      expect(res.data).toMatchObject({ total: 1, totalCount: 3, mutualNum: 0 });
      expect(res.data.list[0]).toMatchObject({ userId: 9, nickName: '关注B', followState: 'none' });
    });
  });

  describe('removeByIds', () => {
    it('空行集：不执行删除', async () => {
      const manager = makeManager();
      manager.find.mockResolvedValue([]);
      followRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.removeByIds([1, 2, 3]);

      expect(manager.delete).not.toHaveBeenCalled();
    });

    it('有行：按主键批量物理删除（无计数回减——读时 COUNT 口径）', async () => {
      const manager = makeManager();
      manager.find.mockResolvedValue([{ id: 1 }, { id: 2 }]);
      followRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.removeByIds([1, 2, 999]);

      // 服务端用 In([...]) 构造删除条件（FindOperator，结构相等比较）
      expect(manager.delete).toHaveBeenCalledWith(expect.anything(), { id: In([1, 2]) });
    });
  });
});
