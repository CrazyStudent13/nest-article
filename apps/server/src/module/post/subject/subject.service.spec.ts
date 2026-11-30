import { PostSubjectService } from './subject.service';

/**
 * 专栏服务核心路径：
 * - findMyAll：登录用户查看自己的专栏列表，服务端强制 userId=本人（不信任 query.userId），复用公共筛选/分页/文章数回填
 * - findAll：管理端列表，支持按 query.userId 筛选或不传查全站
 */
describe('PostSubjectService', () => {
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['where', 'andWhere', 'orderBy', 'skip', 'take', 'select', 'addSelect', 'groupBy']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    return chain;
  };

  let subjectChain: ReturnType<typeof makeChain>;
  let articleChain: ReturnType<typeof makeChain>;
  const subjectRepo = {
    createQueryBuilder: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    metadata: { columns: [{ propertyName: 'createTime' }, { propertyName: 'sort' }] },
  };
  const articleRepo = {
    createQueryBuilder: jest.fn(),
    count: jest.fn(),
  };

  let service: PostSubjectService;

  beforeEach(() => {
    jest.resetAllMocks();
    subjectChain = makeChain();
    articleChain = makeChain();
    subjectRepo.createQueryBuilder.mockReturnValue(subjectChain);
    articleRepo.createQueryBuilder.mockReturnValue(articleChain);
    service = new PostSubjectService(subjectRepo as any, articleRepo as any);
  });

  describe('findMyAll', () => {
    it('强制按当前用户 userId 过滤：忽略并覆盖请求参数中的他人 userId，不修改原 query 对象', async () => {
      subjectChain.getManyAndCount.mockResolvedValue([[{ id: 10, title: '我的专栏', userId: 7, articleCount: 0 }], 1]);
      articleChain.getRawMany.mockResolvedValue([{ subjectId: '10', articleCount: '3' }]);
      const query: any = { userId: 99, pageNum: 1, pageSize: 10, publishStatus: '0' };

      const res = await service.findMyAll(query, { userId: 7, user: { userId: 7 } } as any);

      expect(subjectChain.andWhere).toHaveBeenCalledWith('subject.userId = :userId', { userId: 7 });
      expect(subjectChain.andWhere).not.toHaveBeenCalledWith('subject.userId = :userId', { userId: 99 });
      expect(subjectChain.andWhere).toHaveBeenCalledWith('subject.publishStatus = :publishStatus', { publishStatus: '0' });
      expect(query.userId).toBe(99);
      expect(res.data.total).toBe(1);
      expect(res.data.list[0].articleCount).toBe(3);
    });

    it('未传 query.userId 时仍强制限定当前用户 userId', async () => {
      subjectChain.getManyAndCount.mockResolvedValue([[], 0]);

      const res = await service.findMyAll({ pageNum: 1, pageSize: 10 } as any, { userId: 12, user: { userId: 12 } } as any);

      expect(subjectChain.andWhere).toHaveBeenCalledWith('subject.userId = :userId', { userId: 12 });
      expect(res.data).toEqual({ list: [], total: 0 });
    });
  });

  describe('findAll', () => {
    it('不传 userId 时查询全站专栏', async () => {
      subjectChain.getManyAndCount.mockResolvedValue([[{ id: 1, title: '专栏A', userId: 2, articleCount: 0 }], 1]);
      articleChain.getRawMany.mockResolvedValue([]);

      const res = await service.findAll({ pageNum: 1, pageSize: 10 } as any);

      expect(subjectChain.andWhere).not.toHaveBeenCalledWith('subject.userId = :userId', expect.anything());
      expect(res.data.list[0].articleCount).toBe(0);
    });
  });
});
