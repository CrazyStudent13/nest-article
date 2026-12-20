import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PostSubjectService } from './subject.service';
import { CreatePostSubjectDto } from './dto/index';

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
    find: jest.fn(),
    update: jest.fn(),
    metadata: { columns: [{ propertyName: 'createTime' }, { propertyName: 'sort' }] },
  };
  const articleRepo = {
    createQueryBuilder: jest.fn(),
    count: jest.fn(),
  };
  const subjectSubRepo = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  // 订阅/退订走事务：manager 提供 findOne/query/increment/delete/createQueryBuilder
  const makeManager = () => {
    const updateChain: Record<string, jest.Mock> = {};
    updateChain.set = jest.fn().mockReturnValue(updateChain);
    updateChain.where = jest.fn().mockReturnValue(updateChain);
    updateChain.execute = jest.fn().mockResolvedValue({});
    return {
      findOne: jest.fn(),
      query: jest.fn().mockResolvedValue({ affectedRows: 1 }),
      increment: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(() => ({ update: jest.fn().mockReturnValue(updateChain) })),
      updateChain,
    };
  };
  let manager: ReturnType<typeof makeManager>;
  const subjectManager = {
    transaction: jest.fn(),
  };

  let service: PostSubjectService;

  beforeEach(() => {
    jest.resetAllMocks();
    subjectChain = makeChain();
    articleChain = makeChain();
    subjectRepo.createQueryBuilder.mockReturnValue(subjectChain);
    articleRepo.createQueryBuilder.mockReturnValue(articleChain);
    subjectSubRepo.find.mockResolvedValue([]);
    manager = makeManager();
    subjectManager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    (subjectRepo as any).manager = subjectManager;
    service = new PostSubjectService(
      subjectRepo as any,
      subjectSubRepo as any,
      articleRepo as any,
      { assertAllowed: jest.fn().mockResolvedValue(undefined) } as any,
      { assertVisible: jest.fn().mockResolvedValue(undefined) } as any,
    );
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

  describe('create / update（author 与 auditStatus 防篡改）', () => {
    const member = {
      userId: 7,
      username: 'alice',
      user: { userId: 7, userName: 'alice', nickName: '爱丽丝' },
      roles: ['member'],
      permissions: ['post:subject:add', 'post:subject:edit'],
    } as any;
    const admin = {
      userId: 1,
      username: 'admin',
      user: { userId: 1, userName: 'admin', nickName: '超管' },
      roles: ['admin'],
      permissions: ['*:*:*'],
    } as any;

    it('create：普通用户提交伪造 author 与 auditStatus 时，强制覆盖 author 为本人昵称并剥离 auditStatus', async () => {
      subjectRepo.create.mockImplementation((data) => data);
      subjectRepo.save.mockResolvedValue({});

      await service.create(
        {
          title: '技术笔记',
          author: '冒用大佬',
          auditStatus: '2',
          publishStatus: '2',
        } as any,
        member,
      );

      expect(subjectRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '技术笔记',
          userId: 7,
          author: '爱丽丝',
          publishStatus: '2',
        }),
      );
      const createdArg = subjectRepo.create.mock.calls[0][0];
      expect(createdArg.auditStatus).toBeUndefined();
    });

    it('create：超管（*:*:*）可指定 auditStatus，但 author 仍取当前用户昵称', async () => {
      subjectRepo.create.mockImplementation((data) => data);
      subjectRepo.save.mockResolvedValue({});

      await service.create({ title: '官方专栏', author: '他人', auditStatus: '2' } as any, admin);

      expect(subjectRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 1,
          author: '超管',
          auditStatus: '2',
        }),
      );
    });

    it('update：普通用户更新自己专栏时剥离 auditStatus 与 author', async () => {
      subjectRepo.findOne.mockResolvedValue({ id: 5, userId: 7, title: '旧名' });
      subjectRepo.update.mockResolvedValue({ affected: 1 });

      await service.update({ id: 5, title: '新名', author: '冒用', auditStatus: '2' } as any, member);

      const updatePayload = subjectRepo.update.mock.calls[0][1];
      expect(updatePayload.title).toBe('新名');
      expect(updatePayload.auditStatus).toBeUndefined();
      expect(updatePayload.author).toBeUndefined();
    });

    it('update：具备后台专栏管理权限（*:*:* / post:subject:list）可更新 auditStatus', async () => {
      subjectRepo.findOne.mockResolvedValue({ id: 5, userId: 7, title: '旧名' });
      subjectRepo.update.mockResolvedValue({ affected: 1 });

      await service.update({ id: 5, title: '新名', auditStatus: '2' } as any, admin);

      expect(subjectRepo.update).toHaveBeenCalledWith({ id: 5 }, expect.objectContaining({ title: '新名', auditStatus: '2' }));
    });
  });

  /**
   * 编辑角色的归属口径（init.sql role 3：subject list/query/add/edit，不含 remove）：
   * 修改他人专栏放行，删除他人专栏仍仅超管放行——删除须管理员拍板
   */
  describe('update / remove（编辑角色归属）', () => {
    const editor = {
      userId: 3,
      username: 'audit-bot',
      user: { userId: 3, userName: 'audit-bot', nickName: '审核机器人' },
      roles: ['editor'],
      permissions: ['post:subject:list', 'post:subject:query', 'post:subject:edit'],
    } as any;
    const member = {
      userId: 7,
      username: 'alice',
      user: { userId: 7, userName: 'alice', nickName: '爱丽丝' },
      roles: ['member'],
      permissions: ['post:subject:edit'],
    } as any;

    it('update：编辑可修改他人专栏', async () => {
      subjectRepo.findOne.mockResolvedValue({ id: 5, userId: 99, title: '旧名' });
      subjectRepo.update.mockResolvedValue({ affected: 1 });

      await service.update({ id: 5, title: '新名', publishStatus: '3' } as any, editor);

      expect(subjectRepo.update).toHaveBeenCalledWith({ id: 5 }, expect.objectContaining({ title: '新名', publishStatus: '3' }));
    });

    it('update：普通用户（即使持 post:subject:edit）不能修改他人专栏', async () => {
      subjectRepo.findOne.mockResolvedValue({ id: 5, userId: 99, title: '旧名' });

      await expect(service.update({ id: 5, title: '越权' } as any, member)).rejects.toMatchObject({ code: 403, msg: '无权修改此专栏' });
      expect(subjectRepo.update).not.toHaveBeenCalled();
    });

    it('remove：编辑不能删除他人专栏（删除仍仅超管放行）', async () => {
      subjectRepo.find.mockResolvedValue([{ id: 5, userId: 99 }]);

      await expect(service.remove([5], editor)).rejects.toMatchObject({ code: 403, msg: '无权删除部分专栏' });
      expect(subjectRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('subscribe / unsubscribe（订阅关系与计数）', () => {
    const published = { id: 5, userId: 7, delFlag: '0', status: '0', publishStatus: '2', subscriberCount: 0 };

    it('订阅：拒绝自己的专栏，不写订阅关系', async () => {
      manager.findOne.mockResolvedValueOnce({ ...published, userId: 7 });

      await expect(service.subscribe(5, 7)).rejects.toMatchObject({ msg: '不能订阅自己的专栏' });
      expect(manager.query).not.toHaveBeenCalled();
      expect(manager.increment).not.toHaveBeenCalled();
    });

    it('订阅：未发布专栏不可订阅', async () => {
      manager.findOne.mockResolvedValueOnce({ ...published, publishStatus: '0' });

      await expect(service.subscribe(5, 8)).rejects.toMatchObject({ msg: '专栏未发布，不可订阅' });
      expect(manager.query).not.toHaveBeenCalled();
    });

    it('订阅：首次插入订阅关系并 +1，返回最新订阅数', async () => {
      manager.findOne.mockResolvedValueOnce(published).mockResolvedValueOnce({ subscriberCount: 1 });
      manager.query.mockResolvedValueOnce({ affectedRows: 1 });

      const res = await service.subscribe(5, 8);

      expect(manager.query).toHaveBeenCalledWith('INSERT IGNORE INTO post_subject_sub (subject_id, user_id) VALUES (?, ?)', [5, 8]);
      expect(manager.increment).toHaveBeenCalledWith(expect.anything(), { id: 5 }, 'subscriberCount', 1);
      expect(res.data).toEqual({ subscribed: true, subscriberCount: 1 });
    });

    it('订阅：重复订阅（INSERT IGNORE affectedRows=0）不重复计数', async () => {
      manager.findOne.mockResolvedValueOnce(published).mockResolvedValueOnce({ subscriberCount: 3 });
      manager.query.mockResolvedValueOnce({ affectedRows: 0 });

      const res = await service.subscribe(5, 8);

      expect(manager.increment).not.toHaveBeenCalled();
      expect(res.data).toEqual({ subscribed: true, subscriberCount: 3 });
    });

    it('退订：删除关系后计数 -1（GREATEST 兜底），返回最新订阅数', async () => {
      manager.findOne.mockResolvedValueOnce(published).mockResolvedValueOnce({ subscriberCount: 0 });
      manager.delete.mockResolvedValueOnce({ affected: 1 });

      const res = await service.unsubscribe(5, 8);

      expect(manager.delete).toHaveBeenCalledWith(expect.anything(), { subjectId: 5, userId: 8 });
      expect(manager.createQueryBuilder).toHaveBeenCalled();
      expect(res.data).toEqual({ subscribed: false, subscriberCount: 0 });
    });

    it('退订：未订阅（删除 0 行）不扣减计数', async () => {
      manager.findOne.mockResolvedValueOnce(published).mockResolvedValueOnce({ subscriberCount: 3 });
      manager.delete.mockResolvedValueOnce({ affected: 0 });

      const res = await service.unsubscribe(5, 8);

      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
      expect(res.data).toEqual({ subscribed: false, subscriberCount: 3 });
    });
  });

  describe('CreatePostSubjectDto 校验约束', () => {
    it('合法输入通过校验', async () => {
      const dto = plainToInstance(CreatePostSubjectDto, {
        title: '专栏标题',
        desc: '简介',
        cover: '/profile/upload/a.png',
        author: '作者',
        scheduledPublishTime: '2026-12-01T10:00:00.000Z',
        sort: 10,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('title 超 64 字、cover 超 255 字、author 超 64 字、非法日期、越界 sort 均被拦截', async () => {
      const dto = plainToInstance(CreatePostSubjectDto, {
        title: '长'.repeat(65),
        cover: 'a'.repeat(256),
        author: '名'.repeat(65),
        scheduledPublishTime: 'not-a-date',
        sort: -1,
      });

      const errors = await validate(dto);
      const props = errors.map((err) => err.property).sort();
      expect(props).toEqual(['author', 'cover', 'scheduledPublishTime', 'sort', 'title']);
    });
  });
});
