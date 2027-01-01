import { AuditRecordKindEnum, AuditStatusEnum, PublishStatusEnum } from '@nest-article/shared';
import { PostArticleService } from './article.service';
import { PostArticleEntity } from './entities/article.entity';

/** 发言处罚在新测试中单独覆盖；既有用例默认不拦（服务依赖的位置在构造函数最后） */
const allowWrites = { assertAllowed: jest.fn().mockResolvedValue(undefined) };

/**
 * 阅读上报防刷：SET NX EX 占键成功才自增，重复上报静默返回；登录按 uid、游客按 IP 去重
 */
describe('PostArticleService.recordRead', () => {
  const redisSet = jest.fn();
  const redisDel = jest.fn();
  const updateChain = { update: jest.fn(), set: jest.fn(), where: jest.fn(), andWhere: jest.fn(), execute: jest.fn() };
  const articleRepo = { createQueryBuilder: jest.fn(), findOne: jest.fn() };
  let service: PostArticleService;

  // 用键集合模拟 Redis SET NX 语义：已存在返回 null，不存在则占键返回 OK——走真实的「占键/重复」两条分支
  const mockNxStore = () => {
    const store = new Set<string>();
    redisSet.mockImplementation(async (key: string) => (store.has(key) ? null : (store.add(key), 'OK')));
  };

  beforeEach(() => {
    jest.resetAllMocks();
    // createQueryBuilder().update().set().where().andWhere() 逐级返回同一链，末端 execute
    articleRepo.createQueryBuilder.mockReturnValue(updateChain);
    for (const step of ['update', 'set', 'where', 'andWhere']) {
      updateChain[step].mockReturnValue(updateChain);
    }
    redisDel.mockResolvedValue(1);
    // 第三参 reportRepo、第五参 subjectRepo、第六参 gameRepo、第七参 auditService：阅读上报用不到，占位空对象
    service = new PostArticleService(
      articleRepo as any,
      {} as any,
      {} as any,
      { getClient: () => ({ set: redisSet, del: redisDel }) } as any,
      {} as any,
      {} as any,
      {} as any,
      allowWrites as any,
    );
  });

  it('首次上报：占键成功后原子自增并回读最新阅读数', async () => {
    redisSet.mockResolvedValue('OK');
    updateChain.execute.mockResolvedValue({ affected: 1 });
    articleRepo.findOne.mockResolvedValue({ readNum: 41 });

    const res = await service.recordRead(7, '1.2.3.4');

    expect(redisSet).toHaveBeenCalledWith('read:dedup:7:ip:1.2.3.4', 1, 'EX', 86400, 'NX');
    // 占键先于自增：顺序反过来就会留下并发双计窗口
    expect(redisSet.mock.invocationCallOrder[0]).toBeLessThan(updateChain.execute.mock.invocationCallOrder[0]);
    expect(res.data).toEqual({ readNum: 41 });
    expect(articleRepo.findOne).toHaveBeenCalledWith({ where: { id: 7 }, select: ['readNum'] });
  });

  it('24 小时内重复上报：占键失败，不自增不回读，静默返回成功', async () => {
    redisSet.mockResolvedValue(null);

    const res = await service.recordRead(7, '1.2.3.4');

    expect(res.code).toBe(200);
    expect(res.data).toBeNull();
    expect(articleRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(articleRepo.findOne).not.toHaveBeenCalled();
  });

  it('去重维度：游客按 IP、登录用户按 uid——同 IP 多账号互不吞计，同账号换 IP 仍去重', async () => {
    mockNxStore();
    updateChain.execute.mockResolvedValue({ affected: 1 });
    articleRepo.findOne.mockResolvedValue({ readNum: 1 });

    await service.recordRead(7, '1.2.3.4'); // 游客首次：计
    await service.recordRead(7, '1.2.3.4'); // 游客重复：去重
    await service.recordRead(7, '1.2.3.4', 101); // 同 IP 账号 101：计
    await service.recordRead(7, '5.6.7.8', 101); // 账号 101 换 IP：仍去重（登录以 uid 为准）
    await service.recordRead(7, '1.2.3.4', 102); // 同 IP 另一账号：计

    expect(redisSet.mock.calls.map((call) => call[0])).toEqual([
      'read:dedup:7:ip:1.2.3.4',
      'read:dedup:7:ip:1.2.3.4',
      'read:dedup:7:uid:101',
      'read:dedup:7:uid:101',
      'read:dedup:7:uid:102',
    ]);
    // 只有游客、101、102 三次真正占到键，重复分支不查库不回读
    expect(updateChain.execute).toHaveBeenCalledTimes(3);
    expect(articleRepo.findOne).toHaveBeenCalledTimes(3);
  });

  it('登录用户 24 小时内重复上报：换 IP 仍静默成功、不查库', async () => {
    mockNxStore();
    updateChain.execute.mockResolvedValue({ affected: 1 });
    articleRepo.findOne.mockResolvedValue({ readNum: 10 });

    const first = await service.recordRead(7, '1.2.3.4', 101);
    const dup = await service.recordRead(7, '5.6.7.8', 101);

    expect(first.data).toEqual({ readNum: 10 });
    expect(dup.code).toBe(200);
    expect(dup.data).toBeNull();
    expect(updateChain.execute).toHaveBeenCalledTimes(1);
  });

  it('占键后落库异常：补偿释放去重键，客户端重试可重新计数', async () => {
    redisSet.mockResolvedValue('OK');
    updateChain.execute.mockRejectedValueOnce(new Error('db down')).mockResolvedValue({ affected: 1 });
    articleRepo.findOne.mockResolvedValue({ readNum: 5 });

    await expect(service.recordRead(7, '1.2.3.4')).rejects.toThrow('db down');
    expect(redisDel).toHaveBeenCalledWith('read:dedup:7:ip:1.2.3.4');

    // 键已被补偿释放，重试可正常占键并计入
    const res = await service.recordRead(7, '1.2.3.4');
    expect(res.data).toEqual({ readNum: 5 });
    expect(redisDel).toHaveBeenCalledTimes(1);
  });

  it('文章不存在或未发布：自增未命中时抛业务异常，且不释放键（确定性拒绝，防随机 id 探测打库）', async () => {
    redisSet.mockResolvedValue('OK');
    updateChain.execute.mockResolvedValue({ affected: 0 });

    await expect(service.recordRead(7, '1.2.3.4')).rejects.toMatchObject({ code: 500, msg: '文章不存在或未发布' });
    expect(articleRepo.findOne).not.toHaveBeenCalled();
    expect(redisDel).not.toHaveBeenCalled();
  });

  it('非法 ID：不触碰 Redis 直接拒绝', async () => {
    await expect(service.recordRead(0, '1.2.3.4')).rejects.toMatchObject({ code: 400 });

    expect(redisSet).not.toHaveBeenCalled();
  });
});

/**
 * 创建文章（文章审核上线后）：
 * - 注册会员一律落草稿：内容须经提交审核后才公开，isDraft=true 不再被拒
 * - 管理角色（持 post:article:publish）非草稿创建缺省免审直发：事务内直接发布并写一条「管理直发、自动通过」记录
 * - 状态/计数一律服务端写死，isDraft 是唯一受控例外，不进入实体
 */
describe('PostArticleService.create（审核上线后的创建语义）', () => {
  const articleRepo = { create: jest.fn(), save: jest.fn(), manager: { transaction: jest.fn() } };
  const subjectRepo = { findOne: jest.fn() };
  const auditService = { recordManagerApproval: jest.fn() };
  let service: PostArticleService;
  let manager: { create: jest.Mock; save: jest.Mock };

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:add', 'post:subject:edit'] };
  const admin = { userId: 1, user: { userId: 1 }, roles: ['admin'], permissions: ['*:*:*'] };
  const editor = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:add'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.create.mockImplementation((data) => ({ ...data }));
    articleRepo.save.mockImplementation(async (entity) => ({ ...entity, id: 101 }));
    // 管理直发分支：事务内 manager.create/save 返回落库后的文章行
    manager = {
      create: jest.fn((_entity: unknown, data: unknown) => data),
      save: jest.fn(async (_entity: unknown, data: Record<string, any>) => ({ ...data, id: 101 })),
    };
    articleRepo.manager.transaction.mockImplementation(async (cb: (m: unknown) => unknown) => cb(manager));
    auditService.recordManagerApproval.mockResolvedValue(true);
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, subjectRepo as any, {} as any, auditService as any, allowWrites as any);
  });

  it('普通会员创建：一律落草稿（发布状态草稿、审核未提交、无发布时间），不进事务', async () => {
    await service.create({ title: '文章', content: '正文' } as any, member as any);

    const saved = articleRepo.save.mock.calls[0][0];
    expect(saved).toMatchObject({
      userId: 7,
      publishStatus: PublishStatusEnum.DRAFT,
      auditStatus: AuditStatusEnum.NOT_SUBMITTED,
      publishTime: null,
    });
    expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
    expect(auditService.recordManagerApproval).not.toHaveBeenCalled();
  });

  it('会员显式 isDraft=true：正常存草稿（不再 403）', async () => {
    await expect(service.create({ title: '文章', content: '正文', isDraft: true } as any, member as any)).resolves.toMatchObject({ code: 200 });

    expect(articleRepo.save.mock.calls[0][0].publishStatus).toBe(PublishStatusEnum.DRAFT);
  });

  it('管理角色非草稿创建：事务内直接发布，并写一条首次发布的管理直发自动通过记录', async () => {
    const res = await service.create({ title: '文章', content: '正文' } as any, admin as any);

    expect(articleRepo.manager.transaction).toHaveBeenCalledTimes(1);
    const saved = manager.save.mock.calls[0][1];
    expect(saved).toMatchObject({
      publishStatus: PublishStatusEnum.PUBLISHED,
      auditStatus: AuditStatusEnum.APPROVED,
      publishTime: expect.any(Date),
    });
    // 记录与文章写入同事务：kind 首次发布、操作人为当前管理角色
    expect(auditService.recordManagerApproval).toHaveBeenCalledWith(expect.anything(), expect.anything(), AuditRecordKindEnum.FIRST, 1);
    expect(res.data).toEqual({ id: 101 });
  });

  it('管理角色 isDraft=true：落草稿，不写审核记录', async () => {
    await service.create({ title: '文章', content: '正文', isDraft: true } as any, admin as any);

    const saved = articleRepo.save.mock.calls[0][0];
    expect(saved).toMatchObject({ publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED, publishTime: null });
    expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
    expect(auditService.recordManagerApproval).not.toHaveBeenCalled();
  });

  it('isDraft 标记本身不进入实体（避免 TypeORM 落未知列）', async () => {
    await service.create({ title: '文章', isDraft: true } as any, admin as any);

    expect('isDraft' in articleRepo.save.mock.calls[0][0]).toBe(false);
  });

  it('scheduledPublishTime 第一期不消费：创建时剥离，不落文章行（定时发布走提交审核，定时时间随审核记录冻结）', async () => {
    await service.create({ title: '文章', content: '正文', scheduledPublishTime: new Date(Date.now() + 12 * 3600 * 1000) } as any, member as any);

    const saved = articleRepo.save.mock.calls[0][0];
    expect('scheduledPublishTime' in saved).toBe(false);
    expect(saved.publishStatus).toBe(PublishStatusEnum.DRAFT);
  });

  it('持有 add 而无 publish 的角色（编辑）非草稿创建同样落草稿：门控在 publish 而非 add', async () => {
    await service.create({ title: '文章', content: '正文' } as any, editor as any);

    expect(articleRepo.save.mock.calls[0][0].publishStatus).toBe(PublishStatusEnum.DRAFT);
    expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
  });
});

/**
 * 关联专栏的存在性与归属校验（create / update）：
 * - subjectId 为空或 0（未归类）直接放行，不查专栏表
 * - 非 0 时要求专栏存在且 delFlag='0'，且 subject.userId === 文章作者 userId
 * - 普通用户（含持有 post:subject:edit 的 member）不可将文章挂入他人专栏；管理员放行
 */
describe('PostArticleService subjectId 归属校验', () => {
  const articleRepo = {
    create: jest.fn((data) => ({ ...data })),
    save: jest.fn(async (entity) => ({ ...entity, id: 101 })),
    findOne: jest.fn(),
    update: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const subjectRepo = { findOne: jest.fn() };
  let service: PostArticleService;

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:add', 'post:subject:edit'] };
  const admin = { userId: 1, user: { userId: 1 }, roles: ['admin'], permissions: ['*:*:*'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.create.mockImplementation((data) => ({ ...data }));
    articleRepo.save.mockImplementation(async (entity) => ({ ...entity, id: 101 }));
    articleRepo.update.mockResolvedValue({ affected: 1 });
    // 归属变更会顺带查一次「是否有待审核记录」（审核期间归属锁定），默认没有
    service = new PostArticleService(
      articleRepo as any,
      {} as any,
      {} as any,
      {} as any,
      subjectRepo as any,
      {} as any,
      { hasPendingAudit: jest.fn().mockResolvedValue(false) } as any,
      allowWrites as any,
    );
  });

  it('create：未传或 subjectId=0 直接放行不查专栏表', async () => {
    await service.create({ title: '文章', content: '正文', subjectId: 0 } as any, member as any);

    expect(subjectRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.save).toHaveBeenCalledTimes(1);
  });

  it('create：专栏不存在或已软删时拒绝', async () => {
    subjectRepo.findOne.mockResolvedValue(null);

    await expect(service.create({ title: '文章', content: '正文', subjectId: 88 } as any, member as any)).rejects.toMatchObject({
      code: 400,
      msg: '专栏不存在',
    });
    expect(subjectRepo.findOne).toHaveBeenCalledWith({ where: { id: 88, delFlag: '0' }, select: ['id', 'userId'] });
    expect(articleRepo.save).not.toHaveBeenCalled();
  });

  it('create：普通用户（即使有 post:subject:edit）不可关联他人专栏', async () => {
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await expect(service.create({ title: '文章', content: '正文', subjectId: 88 } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权将文章关联到他人专栏',
    });
    expect(articleRepo.save).not.toHaveBeenCalled();
  });

  it('create：本人专栏校验通过', async () => {
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 7 });

    await service.create({ title: '文章', content: '正文', subjectId: 88 } as any, member as any);

    expect(articleRepo.save).toHaveBeenCalledTimes(1);
  });

  it('update：普通用户把文章改挂到他人专栏被拒', async () => {
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, title: '文章', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED });
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await expect(service.update({ id: 10, subjectId: 88 } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权将文章关联到他人专栏',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('update：subjectId=0（移出专栏）直接放行不查专栏表', async () => {
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, title: '文章', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED });

    await service.update({ id: 10, subjectId: 0 } as any, member as any);

    expect(subjectRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED },
      expect.objectContaining({ subjectId: 0 }),
    );
  });

  it('update：管理员可将文章调整到他人名下存在的专栏（直接改内容走事务并补直发记录）', async () => {
    articleRepo.findOne.mockResolvedValue({
      id: 10,
      userId: 7,
      title: '文章',
      publishStatus: PublishStatusEnum.PUBLISHED,
      auditStatus: AuditStatusEnum.APPROVED,
      publishTime: new Date('2026-11-01T10:00:00.000+08:00'),
    });
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await service.update({ id: 10, subjectId: 88 } as any, admin as any);

    // 专栏归属变更不算内容修改：无内容变更时走通用更新
    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED, auditStatus: AuditStatusEnum.APPROVED },
      expect.objectContaining({ subjectId: 88 }),
    );
  });

  it('update：编辑（内容管理角色）同样可将他人文章调整到他人名下存在的专栏', async () => {
    const editor = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:edit'] };
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, title: '文章', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED });
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await service.update({ id: 10, subjectId: 88 } as any, editor as any);

    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED },
      expect.objectContaining({ subjectId: 88 }),
    );
  });
});

/**
 * 关联游戏的存在性与可用状态校验（create / update）：
 * - gameId 为空或 0（未关联）直接放行，不查游戏表
 * - 非 0 时要求游戏存在、未软删且正常（status='0'）；游戏库是全局目录，不做归属校验（区别于专栏）
 * - 游戏关联不随审核快照冻结：会员对已发布文章只改 gameId 放行，审核期间调整也不拦
 */
describe('PostArticleService gameId 关联校验', () => {
  const articleRepo = {
    create: jest.fn((data) => ({ ...data })),
    save: jest.fn(async (entity) => ({ ...entity, id: 101 })),
    findOne: jest.fn(),
    update: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const gameRepo = { findOne: jest.fn() };
  const auditService = { hasPendingAudit: jest.fn().mockResolvedValue(false) };
  let service: PostArticleService;

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:add', 'post:article:edit'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.create.mockImplementation((data) => ({ ...data }));
    articleRepo.save.mockImplementation(async (entity) => ({ ...entity, id: 101 }));
    articleRepo.update.mockResolvedValue({ affected: 1 });
    auditService.hasPendingAudit.mockResolvedValue(false);
    gameRepo.findOne.mockResolvedValue({ id: 5 });
    service = new PostArticleService(
      articleRepo as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      gameRepo as any,
      auditService as any,
      allowWrites as any,
    );
  });

  it('create：未传或 gameId=0 直接放行不查游戏表，落库为 0（未关联）', async () => {
    await service.create({ title: '文章', content: '正文', gameId: 0 } as any, member as any);

    expect(gameRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.save.mock.calls[0][0].gameId).toBe(0);
  });

  it('create：游戏不存在或已停用时拒绝，不落库', async () => {
    gameRepo.findOne.mockResolvedValue(null);

    await expect(service.create({ title: '文章', content: '正文', gameId: 5 } as any, member as any)).rejects.toMatchObject({
      code: 400,
      msg: '游戏不存在或已停用',
    });
    expect(gameRepo.findOne).toHaveBeenCalledWith({ where: { id: 5, delFlag: '0', status: '0' }, select: ['id'] });
    expect(articleRepo.save).not.toHaveBeenCalled();
  });

  it('create：游戏库为全局目录，普通会员也可关联（不校验归属），落库 gameId', async () => {
    await service.create({ title: '文章', content: '正文', gameId: 5 } as any, member as any);

    expect(articleRepo.save.mock.calls[0][0].gameId).toBe(5);
  });

  it('update：gameId=0（取消关联）直接放行不查游戏表', async () => {
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, title: '文章', gameId: 5, publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED });

    await service.update({ id: 10, gameId: 0 } as any, member as any);

    expect(gameRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED },
      expect.objectContaining({ gameId: 0 }),
    );
  });

  it('update：游戏不存在或已停用时拒绝', async () => {
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, title: '文章', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.NOT_SUBMITTED });
    gameRepo.findOne.mockResolvedValue(null);

    await expect(service.update({ id: 10, gameId: 5 } as any, member as any)).rejects.toMatchObject({
      code: 400,
      msg: '游戏不存在或已停用',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('update：会员对已发布文章只改 gameId 放行（无损键，不算发布后元数据夹带）', async () => {
    articleRepo.findOne.mockResolvedValue({
      id: 10,
      userId: 7,
      title: '文章',
      gameId: 0,
      publishStatus: PublishStatusEnum.PUBLISHED,
      auditStatus: AuditStatusEnum.APPROVED,
      publishTime: new Date('2026-11-01T10:00:00.000+08:00'),
    });

    await service.update({ id: 10, gameId: 5 } as any, member as any);

    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED, auditStatus: AuditStatusEnum.APPROVED },
      expect.objectContaining({ gameId: 5 }),
    );
  });

  it('update：审核期间调整 gameId 不拦（游戏关联不随审核快照冻结）', async () => {
    articleRepo.findOne.mockResolvedValue({
      id: 10,
      userId: 7,
      title: '文章',
      gameId: 0,
      publishStatus: PublishStatusEnum.PUBLISHED,
      auditStatus: AuditStatusEnum.AUDITING,
      publishTime: new Date('2026-11-01T10:00:00.000+08:00'),
    });
    auditService.hasPendingAudit.mockResolvedValue(true);

    await service.update({ id: 10, gameId: 5 } as any, member as any);

    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED, auditStatus: AuditStatusEnum.AUDITING },
      expect.objectContaining({ gameId: 5 }),
    );
  });
});

/**
 * 更新文章的内容与发布状态（文章审核的状态机入口）：
 * - 审核中锁定内容；作者改已发布内容被拒（走提交审核）
 * - 作者只能在「已发布↔已下架」之间自管理，重新上架要求当前内容已有通过结论
 * - 管理角色直接发布 / 改内容直接生效，同事务写「管理直发、自动通过」记录
 * - auditStatus 不再是可写字段：审核结论只随审核记录流转（请求体传了也忽略）
 * - 作者分支落库走条件更新（publish_status=读取值）防 check-then-act 竞态
 */
describe('PostArticleService.update（内容 / 发布状态的审核把关）', () => {
  const articleRepo = { findOne: jest.fn(), update: jest.fn(), manager: { transaction: jest.fn() } };
  // 举报下架判定经 reportRepo.manager.query 执行：第一条查达到阈值的待处理举报、第二条查成立下架的举报；默认都没有
  const reportRepo = { manager: { query: jest.fn() } };
  const subjectRepo = { findOne: jest.fn() };
  const auditService = {
    hasPendingAudit: jest.fn(),
    isContentApproved: jest.fn(),
    recordManagerApproval: jest.fn(),
  };
  let service: PostArticleService;
  let manager: { update: jest.Mock };

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:edit'] };
  const admin = { userId: 99, user: { userId: 99 }, roles: ['admin'], permissions: ['*:*:*'] };
  /** 文章行：默认已发布、有发布时间、内容四字段齐全 */
  const articleRow = (overrides: Record<string, any> = {}) => ({
    id: 10,
    userId: 7,
    title: '文章',
    desc: '简介',
    content: '正文',
    cover: '封面',
    publishStatus: PublishStatusEnum.PUBLISHED,
    publishTime: new Date('2026-11-01T10:00:00.000+08:00'),
    auditStatus: AuditStatusEnum.APPROVED,
    ...overrides,
  });
  /** 更新写入的状态条件：未删除 + 读取时的发布状态与审核状态（默认行：在线、审核通过） */
  const expectedState = (row: Record<string, any>) => ({ id: 10, delFlag: '0', publishStatus: row.publishStatus, auditStatus: row.auditStatus });
  const LIVE_ROW_STATE = expectedState(articleRow());

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.update.mockResolvedValue({ affected: 1 });
    manager = { update: jest.fn().mockResolvedValue({ affected: 1 }) };
    articleRepo.manager.transaction.mockImplementation(async (cb: (m: unknown) => unknown) => cb(manager));
    auditService.hasPendingAudit.mockResolvedValue(false);
    auditService.isContentApproved.mockResolvedValue(true);
    auditService.recordManagerApproval.mockResolvedValue(true);
    reportRepo.manager.query.mockResolvedValue([]);
    // 非空 subjectId 会校验专栏存在与归属：默认当作作者自己的专栏
    subjectRepo.findOne.mockResolvedValue({ id: 3, userId: 7 });
    service = new PostArticleService(articleRepo as any, {} as any, reportRepo as any, {} as any, subjectRepo as any, {} as any, auditService as any, allowWrites as any);
  });

  it('待审核期间改内容：403 内容锁定，不落库', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow());
    auditService.hasPendingAudit.mockResolvedValue(true);

    await expect(service.update({ id: 10, title: '改标题' } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '文章审核中，不能修改内容，请先撤回审核',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  /** 定时发布中的文章行：已过审、从未发布过、等待到点 */
  const scheduledRow = (overrides: Record<string, any> = {}) =>
    articleRow({ publishStatus: PublishStatusEnum.PENDING, publishTime: null, scheduledPublishTime: new Date(Date.now() + 3600 * 1000), ...overrides });
  /** 更新写入的状态条件：未删除 + 读取时定时中文章的「待发布 + 已通过」 */
  const scheduledState = { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PENDING, auditStatus: AuditStatusEnum.APPROVED };

  it('定时发布中的文章：作者改内容 403（到点发出去的必须是过审的那份），管理角色免审可直接改', async () => {
    articleRepo.findOne.mockResolvedValue(scheduledRow());

    await expect(service.update({ id: 10, title: '改标题' } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '定时发布中的文章不能修改内容，请先取消定时发布',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();

    // 管理角色改内容直接生效：文章仍停在待发布，到点照常发布；未离开待发布，不写自动通过记录。
    // 写入带读取时的状态条件：读后文章被并发取消定时 / 到点发布时 affected=0，不按过期的读取值落库
    await service.update({ id: 10, title: '改标题' } as any, admin as any);
    expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, scheduledState, { title: '改标题' });
    expect(auditService.recordManagerApproval).not.toHaveBeenCalled();
  });

  it('定时发布中的文章：作者只改来源也 403（来源随审核快照生效，且尚未发布不受已发布元数据限制保护）', async () => {
    articleRepo.findOne.mockResolvedValue(scheduledRow({ source: '0' }));

    await expect(service.update({ id: 10, source: '1' } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '定时发布中的文章来源不可修改，请先取消定时发布',
    });
    expect(auditService.hasPendingAudit).toHaveBeenCalledWith([10]);
    expect(articleRepo.update).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('管理角色把定时中的文章直接发布：补发布时间并清空定时时间（非空当且仅当定时待发布），同事务写自动通过记录', async () => {
    articleRepo.findOne.mockResolvedValue(scheduledRow());

    await service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, admin as any);

    expect(manager.update).toHaveBeenCalledWith(
      PostArticleEntity,
      scheduledState,
      expect.objectContaining({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: expect.any(Date), scheduledPublishTime: null }),
    );
    expect(auditService.recordManagerApproval).toHaveBeenCalledWith(expect.anything(), expect.anything(), AuditRecordKindEnum.FIRST, 99);
  });

  it('通用更新不写定时时间：请求体携带 scheduledPublishTime 被剥离', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow());

    await service.update({ id: 10, title: '文章', scheduledPublishTime: new Date(Date.now() + 3600 * 1000) } as any, admin as any);

    expect(articleRepo.update.mock.calls[0][1]).not.toHaveProperty('scheduledPublishTime');
  });

  it('待审核期间经通用更新置为已发布：403 请先完成审核', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.PENDING }));
    auditService.hasPendingAudit.mockResolvedValue(true);

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '文章审核中，请先完成审核',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('作者修改已发布文章的内容：403 提示先提交审核，线上旧版不动', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow());

    await expect(service.update({ id: 10, content: '改过的正文' } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '已发布文章的内容修改请提交审核，通过前对外仍展示原内容',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('作者把已下架文章重新上架且内容已过审：放行，条件更新带读取时的旧状态', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.OFFLINE }));

    await service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any);

    expect(auditService.isContentApproved).toHaveBeenCalledTimes(1);
    // 条件更新：where 带读取时的旧状态，防并发流转覆写
    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, publishStatus: PublishStatusEnum.OFFLINE },
      expect.objectContaining({ publishStatus: PublishStatusEnum.PUBLISHED }),
    );
    // 已有发布时间不补第二次
    expect(articleRepo.update.mock.calls[0][1]).not.toHaveProperty('publishTime');
  });

  it('作者重新上架但内容改过（未过审）：403 先提交审核', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.OFFLINE }));
    auditService.isContentApproved.mockResolvedValue(false);

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '文章内容尚未通过审核，请先提交审核',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('重新上架时携带内容字段：按合并后的内容判定是否过审', async () => {
    const article = articleRow({ publishStatus: PublishStatusEnum.OFFLINE });
    articleRepo.findOne.mockResolvedValue(article);

    await service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED, title: '改过标题' } as any, member as any);

    expect(auditService.isContentApproved).toHaveBeenCalledWith(expect.objectContaining({ id: 10, title: '改过标题' }));
    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, publishStatus: PublishStatusEnum.OFFLINE },
      expect.objectContaining({ publishStatus: PublishStatusEnum.PUBLISHED, title: '改过标题' }),
    );
  });

  it('因举报成立被下架：作者不能自行恢复发布', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.OFFLINE }));
    reportRepo.manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 10 }]);

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '该文章因举报已下架，如需恢复发布请联系管理员申诉',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
    // 判定先于内容是否过审的检查
    expect(auditService.isContentApproved).not.toHaveBeenCalled();
  });

  it('因大量举报自动下架（待处理达阈值）：作者不能自行恢复发布', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.OFFLINE }));
    reportRepo.manager.query.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValueOnce([]);

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '该文章被大量用户举报待复核，如需恢复发布请联系管理员',
    });
  });

  it('作者已发布→已下架：允许，不查举报记录、不查审核结论', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow());

    await service.update({ id: 10, publishStatus: PublishStatusEnum.OFFLINE } as any, member as any);

    expect(reportRepo.manager.query).not.toHaveBeenCalled();
    expect(auditService.isContentApproved).not.toHaveBeenCalled();
    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10, publishStatus: PublishStatusEnum.PUBLISHED },
      expect.objectContaining({ publishStatus: PublishStatusEnum.OFFLINE }),
    );
  });

  it('作者草稿直接置已发布：500 仅支持已发布↔已下架切换', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.DRAFT, publishTime: null }));

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any)).rejects.toMatchObject({
      code: 500,
      msg: '仅支持已发布↔已下架切换',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('作者自恢复竞态：读取后文章被并发流转（affected=0），报错且不复试', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.OFFLINE }));
    articleRepo.update.mockResolvedValue({ affected: 0 });

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, member as any)).rejects.toMatchObject({
      msg: '文章状态已变化，请刷新后重试',
    });
    // 仅一次条件更新尝试，affected=0 即止（重试由调用方发起，会重新走上方举报拦截）
    expect(articleRepo.update).toHaveBeenCalledTimes(1);
  });

  it('auditStatus 入参被忽略：不进入落库字段', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.DRAFT, publishTime: null }));

    await service.update({ id: 10, title: '改标题', auditStatus: AuditStatusEnum.REJECTED } as any, member as any);

    const payload = articleRepo.update.mock.calls[0][1];
    expect(payload).toMatchObject({ title: '改标题' });
    // 审核结论只随审核记录流转，文章表上的四列是缓存
    expect(payload).not.toHaveProperty('auditStatus');
    expect(payload).not.toHaveProperty('auditUserId');
    expect(payload).not.toHaveProperty('auditRemark');
  });

  it('管理角色修改已发布文章内容：事务内落库并写修改类别的管理直发记录（auditStatus 入参被忽略）', async () => {
    const article = articleRow();
    articleRepo.findOne.mockResolvedValue(article);

    await service.update({ id: 10, title: '修订标题', auditStatus: AuditStatusEnum.REJECTED } as any, admin as any);

    expect(articleRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, LIVE_ROW_STATE, expect.objectContaining({ title: '修订标题' }));
    // 请求体里的 auditStatus 被剥离，结论以自动通过记录为准
    expect(manager.update.mock.calls[0][2]).not.toHaveProperty('auditStatus');
    // 已有发布时间 → 修改已发布文章的记录类型
    expect(auditService.recordManagerApproval).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 10, title: '修订标题' }),
      AuditRecordKindEnum.REVISION,
      99,
    );
  });

  it('管理角色直接把草稿发布：事务内补发布时间并写首次发布的管理直发记录', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.DRAFT, publishTime: null }));

    await service.update({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED } as any, admin as any);

    expect(manager.update).toHaveBeenCalledWith(
      PostArticleEntity,
      { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.DRAFT, auditStatus: AuditStatusEnum.APPROVED },
      expect.objectContaining({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: expect.any(Date) }),
    );
    expect(auditService.recordManagerApproval).toHaveBeenCalledWith(expect.anything(), expect.anything(), AuditRecordKindEnum.FIRST, 99);
  });

  it('管理角色原样保存已发布文章（内容未变）：走通用更新，不重复写直发记录', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow());

    await service.update({ id: 10, title: '文章' } as any, admin as any);

    expect(manager.update).not.toHaveBeenCalled();
    expect(articleRepo.update).toHaveBeenCalledWith(LIVE_ROW_STATE, expect.objectContaining({ title: '文章' }));
    expect(auditService.recordManagerApproval).not.toHaveBeenCalled();
  });

  it('管理角色修改审核中的文章内容：同样 403（只能走审核队列）', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED }));
    auditService.hasPendingAudit.mockResolvedValue(true);

    await expect(service.update({ id: 10, content: '改过的正文' } as any, admin as any)).rejects.toMatchObject({
      code: 403,
      msg: '文章审核中，不能修改内容，请先撤回审核',
    });
    expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
  });

  it('编辑缺少 publish 权限串时不能变更他人文章的发布状态', async () => {
    const editorWithoutPublish = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:edit'] };
    articleRepo.findOne.mockResolvedValue(articleRow({ userId: 99 }));

    await expect(service.update({ id: 10, publishStatus: PublishStatusEnum.OFFLINE } as any, editorWithoutPublish as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权变更发布状态',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('普通用户（即使持 post:article:edit）仍不能修改他人文章', async () => {
    articleRepo.findOne.mockResolvedValue(articleRow({ userId: 99 }));

    await expect(service.update({ id: 10, title: '越权' } as any, member as any)).rejects.toMatchObject({ code: 403, msg: '无权修改此文章' });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  /**
   * 审核期间专栏归属 / 来源的锁定（单篇 PUT，与批量设置专栏端点同口径）：
   * 审核记录冻结了提交时的归属与来源，通过时会覆盖回文章行——审核中调整等于白调，存在待审核记录且有变化时 403
   */
  describe('审核期间锁定专栏归属与来源', () => {
    const LOCKED_MSG = '文章审核中，审核结束后再调整专栏归属或来源';

    it('待审核期间调整专栏归属：403，不落库（作者与管理角色同口径）', async () => {
      // 移出专栏（subjectId=0）不查专栏表；归属确有变化（3 → 0）才会进入审核期间锁定
      articleRepo.findOne.mockResolvedValue(articleRow({ subjectId: 3 }));
      auditService.hasPendingAudit.mockResolvedValue(true);

      await expect(service.update({ id: 10, title: '文章', subjectId: 0 } as any, member as any)).rejects.toMatchObject({ code: 403, msg: LOCKED_MSG });
      await expect(service.update({ id: 10, title: '文章', subjectId: 0 } as any, admin as any)).rejects.toMatchObject({ code: 403, msg: LOCKED_MSG });
      expect(articleRepo.update).not.toHaveBeenCalled();
      expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('待审核期间调整来源：同样 403（来源也随快照冻结）', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ source: '0' }));
      auditService.hasPendingAudit.mockResolvedValue(true);

      await expect(service.update({ id: 10, title: '文章', source: '1' } as any, admin as any)).rejects.toMatchObject({ code: 403, msg: LOCKED_MSG });
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('审核中重发与现值一致的归属 / 来源：不算调整，照常放行', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ subjectId: 3, source: '0' }));

      await service.update({ id: 10, title: '文章', subjectId: 3, source: '0' } as any, member as any);

      // 归属与来源都没变、内容也没变：连待审核记录都不用查
      expect(auditService.hasPendingAudit).not.toHaveBeenCalled();
      expect(articleRepo.update).toHaveBeenCalledWith(LIVE_ROW_STATE, expect.objectContaining({ subjectId: 3, source: '0' }));
    });

    it('没有待审核记录时调整归属 / 来源：照常放行', async () => {
      const draft = articleRow({ subjectId: 3, source: '0', publishStatus: PublishStatusEnum.DRAFT, publishTime: null });
      articleRepo.findOne.mockResolvedValue(draft);

      await service.update({ id: 10, title: '文章', subjectId: 0, source: '1' } as any, member as any);

      expect(auditService.hasPendingAudit).toHaveBeenCalledTimes(1);
      expect(articleRepo.update).toHaveBeenCalledWith(expectedState(draft), expect.objectContaining({ subjectId: 0, source: '1' }));
    });
  });

  /**
   * 禁言放行只认「无损键」：内容四字段未变 + 专栏归属（文档允许作者不经审核随时调整）。
   * 请求里夹带 author / source / sort 等元数据时不再豁免，照常过禁言校验（命中抛 604）；
   * scheduledPublishTime 自文章定时发布上线后不经本端点落库（服务端剥离），带了等于没带，不算夹带
   */
  describe('禁言放行分支只认无损键', () => {
    const mute = () => allowWrites.assertAllowed.mockRejectedValue(Object.assign(new Error('禁言期'), { code: 604 }));

    it('内容未变 / 只调专栏归属 / 本人下架：不查禁言', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow());

      await service.update({ id: 10, title: '文章' } as any, member as any);
      await service.update({ id: 10, title: '文章', subjectId: 0 } as any, member as any);
      await service.update({ id: 10, publishStatus: PublishStatusEnum.OFFLINE } as any, member as any);

      expect(allowWrites.assertAllowed).not.toHaveBeenCalled();
      expect(articleRepo.update).toHaveBeenCalledTimes(3);
    });

    it('内容未变但夹带 author / source / sort：不豁免，禁言期被拦下且不落库', async () => {
      mute();
      articleRepo.findOne.mockResolvedValue(articleRow());

      for (const extra of [{ author: '新署名' }, { source: '1' }, { sort: 3 }]) {
        await expect(service.update({ id: 10, title: '文章', ...extra } as any, member as any)).rejects.toMatchObject({ code: 604 });
      }

      expect(allowWrites.assertAllowed).toHaveBeenCalledTimes(3);
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('scheduledPublishTime 已被服务端剥离：带了等于没带，不算夹带元数据（禁言期的原样请求照常放行），也不写进文章行', async () => {
      mute();
      articleRepo.findOne.mockResolvedValue(articleRow());

      await service.update({ id: 10, title: '文章', scheduledPublishTime: '2026-12-01 00:00:00' } as any, member as any);

      expect(allowWrites.assertAllowed).not.toHaveBeenCalled();
      expect(articleRepo.update).toHaveBeenCalledTimes(1);
      expect(articleRepo.update.mock.calls[0][1]).toEqual({ title: '文章' });
    });

    it('本人下架的请求里夹带元数据：同样不豁免', async () => {
      mute();
      articleRepo.findOne.mockResolvedValue(articleRow());

      await expect(service.update({ id: 10, title: '文章', publishStatus: PublishStatusEnum.OFFLINE, author: '新署名' } as any, member as any)).rejects.toMatchObject({
        code: 604,
      });
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('管理角色内容未变的请求夹带元数据：同样要过禁言校验', async () => {
      mute();
      articleRepo.findOne.mockResolvedValue(articleRow({ userId: 99 }));

      await expect(service.update({ id: 10, title: '文章', author: '新署名' } as any, admin as any)).rejects.toMatchObject({ code: 604 });
    });

    it('原样回传与现值一致的 source / author / sort：不算夹带，本人下架照常放行、不查禁言', async () => {
      // 表单整份回传（值都没变）+ 下架：写入等于无操作，仍属止损型请求
      articleRepo.findOne.mockResolvedValue(articleRow({ subjectId: 3, source: '0', author: '原署名', sort: 0 }));

      const res = await service.update(
        { id: 10, title: '文章', desc: '简介', content: '正文', cover: '封面', subjectId: 3, source: '0', author: '原署名', sort: 0, publishStatus: PublishStatusEnum.OFFLINE } as any,
        member as any,
      );

      expect(res.code).toBe(200);
      expect(allowWrites.assertAllowed).not.toHaveBeenCalled();
      expect(articleRepo.update).toHaveBeenCalledWith(
        { id: 10, publishStatus: PublishStatusEnum.PUBLISHED },
        expect.objectContaining({ publishStatus: PublishStatusEnum.OFFLINE }),
      );
    });
  });

  /**
   * 无 publish 权限的作者对已发布过的文章（当前在线或曾发布）不能经更新端点改元数据：
   * - 来源随审核快照生效，直接改等于绕过审核 → 须提交审核修改
   * - 作者署名等不在审核快照里的字段只允许管理角色改（否则已下架的文章改完可直接重新上架而不经审核）
   * 会员端对已发布文章只发 title / subjectId / publishStatus（上下架），不受影响
   */
  describe('普通会员对已发布过的文章不能经更新端点改元数据', () => {
    it('已发布文章只改 author：403 提示联系管理员，不落库', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ author: '原署名' }));

      await expect(service.update({ id: 10, title: '文章', author: '新署名' } as any, member as any)).rejects.toMatchObject({
        code: 403,
        msg: '文章发布后作者署名等信息不支持自行修改，如需调整请联系管理员',
      });
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('已发布文章改来源：403 提示提交审核修改', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ source: '0' }));

      await expect(service.update({ id: 10, title: '文章', source: '1' } as any, member as any)).rejects.toMatchObject({
        code: 403,
        msg: '文章来源随审核内容生效，请提交审核修改',
      });
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('已下架（曾发布）的文章改 author / 来源：同样拒绝，否则下架后改完再重新上架就绕过了审核', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ publishStatus: PublishStatusEnum.OFFLINE, author: '原署名', source: '0' }));

      await expect(service.update({ id: 10, title: '文章', author: '新署名' } as any, member as any)).rejects.toMatchObject({
        code: 403,
        msg: '文章发布后作者署名等信息不支持自行修改，如需调整请联系管理员',
      });
      await expect(service.update({ id: 10, title: '文章', source: '1' } as any, member as any)).rejects.toMatchObject({
        code: 403,
        msg: '文章来源随审核内容生效，请提交审核修改',
      });
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('从未发布的草稿改 author / 来源：照常放行（草稿内容本就可自由编辑，提交审核时一并送审）', async () => {
      const draft = articleRow({ publishStatus: PublishStatusEnum.DRAFT, publishTime: null });
      articleRepo.findOne.mockResolvedValue(draft);

      await service.update({ id: 10, title: '文章', author: '笔名', source: '1' } as any, member as any);

      expect(articleRepo.update).toHaveBeenCalledWith(expectedState(draft), expect.objectContaining({ title: '文章', author: '笔名', source: '1' }));
    });

    it('重发与线上一致的 author / 来源：不算修改，照常放行', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ author: '原署名', source: '0' }));

      await service.update({ id: 10, title: '文章', author: '原署名', source: '0' } as any, member as any);

      expect(articleRepo.update).toHaveBeenCalledWith(LIVE_ROW_STATE, expect.objectContaining({ author: '原署名', source: '0' }));
    });

    it('管理角色改 author / 来源：不受限', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow({ author: '原署名', source: '0' }));

      await service.update({ id: 10, title: '文章', author: '新署名', source: '1' } as any, admin as any);

      expect(articleRepo.update).toHaveBeenCalledWith(LIVE_ROW_STATE, expect.objectContaining({ author: '新署名', source: '1' }));
    });
  });

  /**
   * 先查后写竞态：更新端点的锁定 / 权限 / 审核结论判定都基于开头读到的那一行，
   * 写入必须带上读取时的状态（未删除 + 发布状态 + 审核状态），状态已变时 affected=0 直接失败，不按过期的读取值落库
   */
  describe('写入带状态条件（先查后写竞态）', () => {
    it('管理角色改内容：读取后文章被并发提交审核（审核状态已变）→ 报错回滚，不写直发记录', async () => {
      articleRepo.findOne.mockResolvedValue(articleRow());
      manager.update.mockResolvedValueOnce({ affected: 0 });

      await expect(service.update({ id: 10, title: '修订标题' } as any, admin as any)).rejects.toMatchObject({ code: 500, msg: '文章状态已变化，请刷新后重试' });
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        LIVE_ROW_STATE,
        expect.objectContaining({ title: '修订标题' }),
      );
      expect(auditService.recordManagerApproval).not.toHaveBeenCalled();
    });

    it('草稿改内容（通用更新分支）：条件带读取时的发布状态与审核状态，状态已变时报错', async () => {
      const draft = articleRow({ publishStatus: PublishStatusEnum.DRAFT, publishTime: null });
      articleRepo.findOne.mockResolvedValue(draft);
      articleRepo.update.mockResolvedValueOnce({ affected: 0 });

      await expect(service.update({ id: 10, title: '改标题' } as any, member as any)).rejects.toMatchObject({ code: 500, msg: '文章状态已变化，请刷新后重试' });
      expect(articleRepo.update).toHaveBeenCalledTimes(1);
      expect(articleRepo.update).toHaveBeenCalledWith(expectedState(draft), expect.objectContaining({ title: '改标题' }));
    });

    it('状态未变：照常落库', async () => {
      const draft = articleRow({ publishStatus: PublishStatusEnum.DRAFT, publishTime: null });
      articleRepo.findOne.mockResolvedValue(draft);

      await service.update({ id: 10, title: '改标题' } as any, member as any);

      expect(articleRepo.update).toHaveBeenCalledWith(expectedState(draft), expect.objectContaining({ title: '改标题' }));
    });
  });
});

/**
 * 删除文章：
 * - 审核中的文章不能删除（待审核记录会指向已删文章，审核人无从处理）
 * - 普通作者仅可删除草稿；已发布/已下架的文章只能下架，不能删除
 * - 删除仍走 assertOwnership：仅超管可删他人文章，编辑不因内容管理身份获得删除权
 */
describe('PostArticleService.remove（审核锁定、归属与发布状态）', () => {
  const articleRepo = { find: jest.fn(), update: jest.fn() };
  const auditService = { hasPendingAudit: jest.fn() };
  let service: PostArticleService;

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:edit'] };
  const editor = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:edit', 'post:article:audit', 'post:article:publish'] };
  const admin = { userId: 1, user: { userId: 1 }, roles: ['admin'], permissions: ['*:*:*'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.update.mockResolvedValue({ affected: 1 });
    auditService.hasPendingAudit.mockResolvedValue(false);
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, {} as any, {} as any, auditService as any, allowWrites as any);
  });

  it('审核中的文章不能删除：403，不落库', async () => {
    articleRepo.find.mockResolvedValue([{ id: 10, userId: 7, publishStatus: '1' }]);
    auditService.hasPendingAudit.mockResolvedValue(true);

    await expect(service.remove([10], member as any)).rejects.toMatchObject({
      code: 403,
      msg: '所选文章中有审核中的文章，请先撤回审核',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('定时发布中的文章不能删除（与「仅草稿可删」同口径）：403，先取消定时', async () => {
    articleRepo.find.mockResolvedValue([
      { id: 10, userId: 7, publishStatus: '1', auditStatus: '2', scheduledPublishTime: new Date(Date.now() + 3600 * 1000) },
    ]);

    await expect(service.remove([10], member as any)).rejects.toMatchObject({
      code: 403,
      msg: '所选文章中有定时发布中的文章，请先取消定时发布',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('编辑不能删除他人文章：删除仍仅超管放行', async () => {
    articleRepo.find.mockResolvedValue([{ id: 10, userId: 99, publishStatus: '0' }]);

    await expect(service.remove([10], editor as any)).rejects.toMatchObject({ code: 403, msg: '无权删除部分文章' });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('作者删除自己的草稿：批量软删除', async () => {
    articleRepo.find.mockResolvedValue([{ id: 10, userId: 7, publishStatus: '0' }]);

    await service.remove([10], member as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { delFlag: '1' });
  });

  it('作者不能删除已发布文章：403，不落库', async () => {
    articleRepo.find.mockResolvedValue([{ id: 10, userId: 7, publishStatus: '2' }]);

    await expect(service.remove([10], member as any)).rejects.toMatchObject({
      code: 403,
      msg: '已发布或已下架的文章不能删除',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('作者不能删除已下架文章：403，不落库', async () => {
    articleRepo.find.mockResolvedValue([{ id: 10, userId: 7, publishStatus: '3' }]);

    await expect(service.remove([10], member as any)).rejects.toMatchObject({
      code: 403,
      msg: '已发布或已下架的文章不能删除',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('超管可删除已发布文章：批量软删除', async () => {
    articleRepo.find.mockResolvedValue([{ id: 10, userId: 7, publishStatus: '2' }]);

    await service.remove([10], admin as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { delFlag: '1' });
  });
});

/**
 * 我的文章列表（创作者中心数据源）：
 * 服务端强制 userId=本人，并回填每行的待审核记录 id 与能否直接重新上架
 */
describe('PostArticleService.findMyAll（回填审核状态）', () => {
  const chain = {
    select: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(),
  };
  const articleRepo = { createQueryBuilder: jest.fn() };
  const userRepo = { find: jest.fn() };
  const auditService = { attachArticleAuditState: jest.fn() };
  let service: PostArticleService;

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.createQueryBuilder.mockReturnValue(chain);
    for (const step of ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step].mockReturnValue(chain);
    }
    chain.getManyAndCount.mockResolvedValue([[{ id: 10, userId: 7 }], 1]);
    userRepo.find.mockResolvedValue([{ userId: 7, nickName: '作者', avatar: 'a.png' }]);
    auditService.attachArticleAuditState.mockResolvedValue(undefined);
    service = new PostArticleService(articleRepo as any, userRepo as any, {} as any, {} as any, {} as any, {} as any, auditService as any, allowWrites as any);
  });

  it('强制查本人并回填待审核记录与可重新上架标记', async () => {
    const res = await service.findMyAll({ pageNum: 1, pageSize: 10 } as any, { userId: 7 } as any);

    expect(auditService.attachArticleAuditState).toHaveBeenCalledWith([expect.objectContaining({ id: 10, userId: 7 })]);
    expect(res.data.total).toBe(1);
  });

  it('请求体指定他人 userId 无效：被覆盖为当前登录用户', async () => {
    await service.findMyAll({ pageNum: 1, pageSize: 10, userId: 99 } as any, { userId: 7 } as any);

    expect(chain.andWhere).toHaveBeenCalledWith('article.userId = :userId', { userId: 7 });
  });
});

/**
 * 关注 feed：只有我关注的作者、仅已发布未删除的文章，固定发布时间倒序；
 * 客户端传 orderByColumn 不生效（feed 不接受自定义排序）
 */
describe('PostArticleService.findFollowAll（关注 feed）', () => {
  const chain = {
    select: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    innerJoin: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(),
  };
  const articleRepo = { createQueryBuilder: jest.fn() };
  const userRepo = { find: jest.fn() };
  let service: PostArticleService;

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.createQueryBuilder.mockReturnValue(chain);
    for (const step of ['select', 'where', 'andWhere', 'innerJoin', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step].mockReturnValue(chain);
    }
    service = new PostArticleService(articleRepo as any, userRepo as any, {} as any, {} as any, {} as any, {} as any, {} as any, allowWrites as any);
  });

  it('join 关注关系 + 仅已发布，按发布时间倒序并回填作者信息', async () => {
    chain.getManyAndCount.mockResolvedValue([[{ id: 1, userId: 7 }], 1]);
    userRepo.find.mockResolvedValue([{ userId: 7, nickName: '作者', avatar: 'a.png' }]);

    const res = await service.findFollowAll({ pageNum: 1, pageSize: 10 } as any, { userId: 9 } as any);

    expect(chain.innerJoin).toHaveBeenCalledWith(
      expect.any(Function),
      'follow',
      'follow.followingId = article.userId AND follow.followerId = :feedFollowerId',
      { feedFollowerId: 9 },
    );
    expect(chain.andWhere).toHaveBeenCalledWith('article.publishStatus = :publishStatus', { publishStatus: '2' });
    expect(chain.orderBy).toHaveBeenCalledWith('article.publishTime', 'DESC');
    expect(chain.addOrderBy).toHaveBeenCalledWith('article.id', 'DESC');
    expect(chain.take).toHaveBeenCalledWith(10);
    expect(res.data.total).toBe(1);
    expect(res.data.list[0].userInfo).toEqual({ userId: 7, nickName: '作者', avatar: 'a.png' });
  });

  it('未关注任何作者：空列表，不触发用户批查', async () => {
    chain.getManyAndCount.mockResolvedValue([[], 0]);

    const res = await service.findFollowAll({ pageNum: 1, pageSize: 10 } as any, { userId: 9 } as any);

    expect(res.data).toEqual({ list: [], total: 0 });
    expect(userRepo.find).not.toHaveBeenCalled();
  });

  it('客户端指定 orderByColumn 不生效：feed 固定发布时间排序', async () => {
    chain.getManyAndCount.mockResolvedValue([[], 0]);

    await service.findFollowAll({ pageNum: 1, pageSize: 10, orderByColumn: 'createTime', isAsc: 'descending' } as any, {
      userId: 9,
    } as any);

    expect(chain.orderBy).toHaveBeenCalledWith('article.publishTime', 'DESC');
    expect(chain.addOrderBy).toHaveBeenCalledWith('article.id', 'DESC');
  });
});

/**
 * 管理端文章列表按「发布时间」搜索：展示列合并了实际发布时间与定时排期，因此查询也必须两端都命中；
 * 未填写完整区间时不添加条件，游客列表不接收该管理端筛选项
 */
describe('PostArticleService.findAll（发布时间范围筛选）', () => {
  const chain = {
    select: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(),
  };
  const articleRepo = { createQueryBuilder: jest.fn() };
  const userRepo = { find: jest.fn() };
  const rangeSql = '(article.publishTime BETWEEN :beginTime AND :endTime OR article.scheduledPublishTime BETWEEN :beginTime AND :endTime)';
  let service: PostArticleService;

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.createQueryBuilder.mockReturnValue(chain);
    for (const step of ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step].mockReturnValue(chain);
    }
    chain.getManyAndCount.mockResolvedValue([[], 0]);
    service = new PostArticleService(articleRepo as any, userRepo as any, {} as any, {} as any, {} as any, {} as any, {} as any, allowWrites as any);
  });

  it('实际发布时间或定时发布时间任一落入闭区间即命中', async () => {
    const params = { beginTime: '2026-12-21 00:00:00', endTime: '2026-12-22 23:59:59' };

    await service.findAll({ pageNum: 1, pageSize: 10, params } as any);

    expect(chain.andWhere).toHaveBeenCalledWith(rangeSql, { beginTime: params.beginTime, endTime: params.endTime });
  });

  it('缺少任一区间边界时不添加发布时间条件', async () => {
    await service.findAll({ pageNum: 1, pageSize: 10, params: { beginTime: '2026-12-21 00:00:00' } } as any);

    expect(chain.andWhere).not.toHaveBeenCalledWith(expect.stringContaining('scheduledPublishTime'), expect.anything());
  });

  it('游客列表不应用管理端发布时间筛选', async () => {
    await service.findGuestAll({ pageNum: 1, pageSize: 10, params: { beginTime: '2026-12-21 00:00:00', endTime: '2026-12-22 23:59:59' } } as any);

    expect(chain.andWhere).not.toHaveBeenCalledWith(expect.stringContaining('scheduledPublishTime'), expect.anything());
  });
});

/**
 * 列表排序的稳定次序：主排序键同值的行（同秒发布、阅读数并列）在 skip/take 下没有确定先后，
 * 翻页会漏行或重行——除关注 feed 外的列表（首页、个人空间、管理端）同样以 id 作次级排序兜底
 */
describe('PostArticleService.findGuestAll（列表排序以 id 兜底）', () => {
  const chain = {
    select: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(),
  };
  // 指定排序字段时服务端会对照实体列校验（防 ORDER BY 注入），桩里给出 metadata.columns
  const articleRepo = {
    createQueryBuilder: jest.fn(),
    metadata: { columns: [{ propertyName: 'createTime' }, { propertyName: 'readNum' }] },
  };
  const userRepo = { find: jest.fn() };
  let service: PostArticleService;

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.createQueryBuilder.mockReturnValue(chain);
    for (const step of ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step].mockReturnValue(chain);
    }
    chain.getManyAndCount.mockResolvedValue([[], 0]);
    service = new PostArticleService(articleRepo as any, userRepo as any, {} as any, {} as any, {} as any, {} as any, {} as any, allowWrites as any);
  });

  it('游客默认排序：发布时间倒序 + id 倒序兜底', async () => {
    await service.findGuestAll({ pageNum: 1, pageSize: 10 } as any);

    expect(chain.orderBy).toHaveBeenCalledWith('article.publishTime', 'DESC');
    expect(chain.addOrderBy).toHaveBeenCalledWith('article.id', 'DESC');
  });

  it('指定排序字段：id 兜底与主键同向（正序时 id 也正序）', async () => {
    await service.findGuestAll({ pageNum: 1, pageSize: 10, orderByColumn: 'createTime', isAsc: 'ascending' } as any);

    expect(chain.orderBy).toHaveBeenCalledWith('article.createTime', 'ASC');
    expect(chain.addOrderBy).toHaveBeenCalledWith('article.id', 'ASC');
  });
});

/**
 * 专栏侧「管理文章」批量设置归属（2026-12-02）：
 * - subjectId=0：移出专栏，不查专栏表
 * - subjectId 非 0：校验专栏存在且属于本人（管理员放行）
 * - 文章必须全部存在且属于本人，否则整体拒绝（不产生部分更新）
 * - 审核记录冻结了提交时的专栏归属，审核中的文章不允许调整（通过时会被覆盖）
 */
describe('PostArticleService.updateSubjectBatch（专栏侧批量管理文章）', () => {
  const articleRepo = { find: jest.fn(), update: jest.fn() };
  const subjectRepo = { findOne: jest.fn() };
  const auditService = { hasPendingAudit: jest.fn() };
  let service: PostArticleService;

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:edit'] };
  const admin = { userId: 1, user: { userId: 1 }, roles: ['admin'], permissions: ['*:*:*'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.update.mockResolvedValue({ affected: 2 });
    auditService.hasPendingAudit.mockResolvedValue(false);
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, subjectRepo as any, {} as any, auditService as any, allowWrites as any);
  });

  it('subjectId=0：移出专栏，不查专栏表，按 id 批量更新', async () => {
    articleRepo.find.mockResolvedValue([
      { id: 11, userId: 7 },
      { id: 12, userId: 7 },
    ]);

    await service.updateSubjectBatch({ subjectId: 0, articleIds: [11, 12] } as any, member as any);

    expect(subjectRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { subjectId: 0 });
  });

  it('非 0 时校验专栏归属：他人专栏拒绝且不更新', async () => {
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await expect(service.updateSubjectBatch({ subjectId: 88, articleIds: [11] } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权将文章关联到他人专栏',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('所选文章中有审核中的文章：整体拒绝，不调整专栏', async () => {
    articleRepo.find.mockResolvedValue([{ id: 11, userId: 7 }]);
    auditService.hasPendingAudit.mockResolvedValue(true);

    await expect(service.updateSubjectBatch({ subjectId: 0, articleIds: [11] } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '所选文章中有审核中的文章，审核结束后再调整专栏',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('包含不存在/他人文章时整体拒绝，不产生部分更新', async () => {
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 7 });
    articleRepo.find.mockResolvedValue([{ id: 11, userId: 7 }]);

    await expect(service.updateSubjectBatch({ subjectId: 88, articleIds: [11, 12] } as any, member as any)).rejects.toMatchObject({
      code: 400,
      msg: '部分文章不存在或已删除',
    });

    articleRepo.find.mockResolvedValue([
      { id: 11, userId: 7 },
      { id: 12, userId: 99 },
    ]);
    await expect(service.updateSubjectBatch({ subjectId: 88, articleIds: [11, 12] } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权操作他人文章',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('正常加入：去重后批量更新为本专栏', async () => {
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 7 });
    articleRepo.find.mockResolvedValue([{ id: 11, userId: 7 }]);

    await service.updateSubjectBatch({ subjectId: 88, articleIds: [11, 11] } as any, member as any);

    expect(articleRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { id: expect.anything(), delFlag: '0' } }));
    expect(articleRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { subjectId: 88 });
  });

  it('管理员可操作他人文章挂到任意专栏', async () => {
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });
    articleRepo.find.mockResolvedValue([{ id: 11, userId: 7 }]);

    await service.updateSubjectBatch({ subjectId: 88, articleIds: [11] } as any, admin as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { subjectId: 88 });
  });
});
