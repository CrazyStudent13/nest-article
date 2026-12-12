import { PostArticleService } from './article.service';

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
    // 第三参 reportRepo、第五参 subjectRepo：阅读上报用不到，占位空对象
    service = new PostArticleService(
      articleRepo as any,
      {} as any,
      {} as any,
      { getClient: () => ({ set: redisSet, del: redisDel }) } as any,
      {} as any,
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
 * 作者自管理上下架（举报处置的下游）：
 * - 无 post:article:publish 权限的作者只能在「已发布↔已下架」之间切换，草稿直发会绕过发布/审核端点
 * - 因举报成立被下架、或因大量举报自动下架的文章，作者不能自行恢复发布
 * - 作者分支落库走条件更新（publish_status=读取值）：读取后状态被并发流转时 affected=0 直接失败，防 check-then-act 竞态
 */
describe('PostArticleService.update（发布状态自管理）', () => {
  const articleRepo = { findOne: jest.fn(), update: jest.fn() };
  const reportRepo = { findOne: jest.fn(), query: jest.fn() };
  let service: PostArticleService;

  const author = { userId: 7, user: { userId: 7 }, roles: [], permissions: [] };
  const admin = { userId: 99, user: { userId: 99 }, roles: ['admin'], permissions: ['post:article:publish'] };
  const article = { id: 10, title: '文章', userId: 7, publishStatus: '2', auditStatus: '0' };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.update.mockResolvedValue({ affected: 1 });
    service = new PostArticleService(articleRepo as any, {} as any, reportRepo as any, {} as any, {} as any);
  });

  it('作者草稿直接改已发布：拒绝，不落库', async () => {
    articleRepo.findOne.mockResolvedValue({ ...article, publishStatus: '0' });

    await expect(service.update({ id: 10, title: '文章', publishStatus: '2' } as any, author as any)).rejects.toMatchObject({
      msg: '仅支持已发布↔已下架切换',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('作者已发布→已下架：允许，不查举报记录', async () => {
    articleRepo.findOne.mockResolvedValue(article);

    await service.update({ id: 10, title: '文章', publishStatus: '3' } as any, author as any);

    expect(reportRepo.findOne).not.toHaveBeenCalled();
    // 作者分支条件更新：where 带读取时的旧状态，防并发流转覆写
    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10, publishStatus: '2' }, expect.objectContaining({ publishStatus: '3' }));
  });

  it('因举报成立被下架：作者不能自行恢复发布', async () => {
    articleRepo.findOne.mockResolvedValue({ ...article, publishStatus: '3' });
    reportRepo.findOne.mockResolvedValue({ id: 1 });

    await expect(service.update({ id: 10, title: '文章', publishStatus: '2' } as any, author as any)).rejects.toMatchObject({
      code: 403,
      msg: '该文章因举报已下架，如需恢复发布请联系管理员申诉',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('因大量举报自动下架（待处理达阈值）：作者不能自行恢复发布', async () => {
    articleRepo.findOne.mockResolvedValue({ ...article, publishStatus: '3' });
    reportRepo.findOne.mockResolvedValue(null);
    reportRepo.query.mockResolvedValue([{ cnt: '100' }]);

    await expect(service.update({ id: 10, title: '文章', publishStatus: '2' } as any, author as any)).rejects.toMatchObject({
      code: 403,
      msg: '该文章被大量用户举报待复核，如需恢复发布请联系管理员',
    });
  });

  it('普通下架（无成立举报、待处理未达阈值）：作者可自行恢复发布', async () => {
    articleRepo.findOne.mockResolvedValue({ ...article, publishStatus: '3' });
    reportRepo.findOne.mockResolvedValue(null);
    reportRepo.query.mockResolvedValue([{ cnt: '1' }]);

    await service.update({ id: 10, title: '文章', publishStatus: '2' } as any, author as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10, publishStatus: '3' }, expect.objectContaining({ publishStatus: '2' }));
  });

  it('作者自恢复竞态：读取后文章被并发下架（affected=0），报错且不落库', async () => {
    articleRepo.findOne.mockResolvedValue({ ...article, publishStatus: '3' });
    reportRepo.findOne.mockResolvedValue(null);
    reportRepo.query.mockResolvedValue([{ cnt: '1' }]);
    // 条件更新未命中：读取后 publish_status 已被并发流转（如自动下架重新触发、管理员流转）
    articleRepo.update.mockResolvedValue({ affected: 0 });

    await expect(service.update({ id: 10, title: '文章', publishStatus: '2' } as any, author as any)).rejects.toMatchObject({
      msg: '文章状态已变化，请刷新后重试',
    });
    // 仅一次条件更新尝试，affected=0 即止（重试由调用方发起，会重新走上方举报拦截）
    expect(articleRepo.update).toHaveBeenCalledTimes(1);
  });

  it('具备 post:article:publish 的管理角色：可任意流转（含草稿直发）', async () => {
    articleRepo.findOne.mockResolvedValue({ ...article, publishStatus: '0', publishTime: null });

    await service.update({ id: 10, title: '文章', publishStatus: '2' } as any, admin as any);

    expect(articleRepo.update).toHaveBeenCalledWith(
      { id: 10 },
      expect.objectContaining({ publishStatus: '2', publishTime: expect.any(Date) }),
    );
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
    service = new PostArticleService(articleRepo as any, userRepo as any, {} as any, {} as any, {} as any);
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
    service = new PostArticleService(articleRepo as any, userRepo as any, {} as any, {} as any, {} as any);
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
 * 文章关联专栏存在性与归属校验（create / update）：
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
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, subjectRepo as any);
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
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, publishStatus: '2', auditStatus: '0' });
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await expect(service.update({ id: 10, title: '改标题', subjectId: 88 } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权将文章关联到他人专栏',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('update：subjectId=0（移出专栏）直接放行不查专栏表', async () => {
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, publishStatus: '2', auditStatus: '0' });

    await service.update({ id: 10, title: '改标题', subjectId: 0 } as any, member as any);

    expect(subjectRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10 }, expect.objectContaining({ subjectId: 0 }));
  });

  it('update：管理员可将文章调整到他人名下存在的专栏', async () => {
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, publishStatus: '2', auditStatus: '0' });
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await service.update({ id: 10, title: '改标题', subjectId: 88 } as any, admin as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10 }, expect.objectContaining({ subjectId: 88 }));
  });

  it('update：编辑（内容管理角色）同样可将他人文章调整到他人名下存在的专栏', async () => {
    const editor = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:edit'] };
    articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7, publishStatus: '2', auditStatus: '0' });
    subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

    await service.update({ id: 10, title: '改标题', subjectId: 88 } as any, editor as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10 }, expect.objectContaining({ subjectId: 88 }));
  });
});

/**
 * 编辑角色的归属口径（init.sql role 3：article list/query/add/edit/audit/publish，不含 remove）：
 * - 修改、上下架、发布他人文章走 assertContentOwnership（超管/编辑放行）
 * - 删除他人文章仍走 assertOwnership（仅超管放行）——删除须管理员拍板
 * - 放行归属不等于放行状态变更：发布状态仍受 post:article:publish 权限串约束
 */
describe('PostArticleService.update / publish / remove（编辑角色归属）', () => {
  const articleRepo = { findOne: jest.fn(), find: jest.fn(), update: jest.fn() };
  let service: PostArticleService;

  const editor = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:edit', 'post:article:audit', 'post:article:publish'] };
  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:edit'] };
  const others = { id: 10, userId: 99, title: '他人文章', publishStatus: '2', auditStatus: '0' };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.update.mockResolvedValue({ affected: 1 });
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, {} as any);
  });

  it('编辑可下架他人文章：走管理分支（通用更新，不带旧状态条件）', async () => {
    articleRepo.findOne.mockResolvedValue(others);

    await service.update({ id: 10, publishStatus: '3' } as any, editor as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10 }, expect.objectContaining({ publishStatus: '3' }));
  });

  it('编辑可修改他人文章正文并改审核状态', async () => {
    articleRepo.findOne.mockResolvedValue(others);

    await service.update({ id: 10, title: '修订标题', auditStatus: '3' } as any, editor as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10 }, expect.objectContaining({ title: '修订标题', auditStatus: '3' }));
  });

  it('编辑缺少 publish 权限串时不能变更他人文章的发布状态', async () => {
    const editorWithoutPublish = { ...editor, permissions: ['post:article:edit'] };
    articleRepo.findOne.mockResolvedValue(others);

    await expect(service.update({ id: 10, publishStatus: '3' } as any, editorWithoutPublish as any)).rejects.toMatchObject({
      code: 403,
      msg: '无权变更发布状态',
    });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('编辑可经 publish 端点发布他人文章', async () => {
    articleRepo.findOne.mockResolvedValue(others);

    await service.publish(10, editor as any);

    expect(articleRepo.update).toHaveBeenCalledWith({ id: 10 }, expect.objectContaining({ publishStatus: '2' }));
  });

  it('编辑不能删除他人文章：删除仍仅超管放行', async () => {
    articleRepo.find.mockResolvedValue([others]);

    await expect(service.remove([10], editor as any)).rejects.toMatchObject({ code: 403, msg: '无权删除部分文章' });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });

  it('普通用户（即使持 post:article:edit）仍不能修改他人文章', async () => {
    articleRepo.findOne.mockResolvedValue(others);

    await expect(service.update({ id: 10, title: '越权' } as any, member as any)).rejects.toMatchObject({ code: 403, msg: '无权修改此文章' });
    expect(articleRepo.update).not.toHaveBeenCalled();
  });
});

/**
 * 创建文章的 isDraft 草稿语义（2026-11-30 管理端存草稿修复）：
 * - isDraft=true 且持有 post:article:publish：落草稿态（publish_status=0、audit_status=0、publish_time 为 null），
 *   后续经 PUT 状态流转发布（update() 对尚无发布时间的文章补落）
 * - 缺省/false：维持免审直发，前台发文流程不变
 * - 门控在 post:article:publish 而非 post:article:add：member（role 4）持有 add 但不持有 publish，
 *   前台没有草稿管理入口，不允许普通用户造草稿；publishStatus 不在 Create DTO 内，
 *   isDraft 是创建状态唯一的服务端受控例外（布尔标记携带不了伪造的状态值）
 */
describe('PostArticleService.create（isDraft 草稿语义）', () => {
  const articleRepo = { create: jest.fn(), save: jest.fn() };
  const subjectRepo = { findOne: jest.fn() };
  let service: PostArticleService;

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:add', 'post:subject:edit'] };
  const admin = { userId: 1, user: { userId: 1 }, roles: ['admin'], permissions: ['*:*:*'] };
  const editor = { userId: 3, user: { userId: 3 }, roles: ['editor'], permissions: ['post:article:add'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.create.mockImplementation((data) => ({ ...data }));
    articleRepo.save.mockImplementation(async (entity) => ({ ...entity, id: 101 }));
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, subjectRepo as any);
  });

  it('isDraft=true（管理角色）：落草稿态、审核未提交、发布时间为 null', async () => {
    await service.create({ title: '文章', content: '正文', isDraft: true } as any, admin as any);

    const saved = articleRepo.save.mock.calls[0][0];
    expect(saved.publishStatus).toBe('0');
    expect(saved.auditStatus).toBe('0');
    expect(saved.publishTime).toBeNull();
  });

  it('isDraft=true：标记本身不进入实体（避免 TypeORM 落未知列）', async () => {
    await service.create({ title: '文章', isDraft: true } as any, admin as any);

    expect('isDraft' in articleRepo.save.mock.calls[0][0]).toBe(false);
  });

  it('缺省 isDraft：维持免审直发（已发布 + 发布时间落当前）', async () => {
    await service.create({ title: '文章', content: '正文' } as any, member as any);

    const saved = articleRepo.save.mock.calls[0][0];
    expect(saved.publishStatus).toBe('2');
    expect(saved.auditStatus).toBe('0');
    expect(saved.publishTime).toBeInstanceOf(Date);
  });

  it('member 传 isDraft=true：403 拒绝（前台无草稿管理入口），不落库', async () => {
    await expect(service.create({ title: '文章', isDraft: true } as any, member as any)).rejects.toMatchObject({
      code: 403,
      msg: '当前账号无权保存草稿',
    });
    expect(articleRepo.save).not.toHaveBeenCalled();
  });

  it('持有 add 而无 publish 的角色传 isDraft=true 同样 403：门控在 publish 而非 add', async () => {
    await expect(service.create({ title: '文章', isDraft: true } as any, editor as any)).rejects.toMatchObject({ code: 403 });
    expect(articleRepo.save).not.toHaveBeenCalled();
  });
});

/**
 * 专栏侧「管理文章」批量设置归属（2026-12-02）：
 * - subjectId=0：移出专栏，不查专栏表
 * - subjectId 非 0：校验专栏存在且属于本人（管理员放行）
 * - 文章必须全部存在且属于本人，否则整体拒绝（不产生部分更新）
 */
describe('PostArticleService.updateSubjectBatch（专栏侧批量管理文章）', () => {
  const articleRepo = { find: jest.fn(), update: jest.fn() };
  const subjectRepo = { findOne: jest.fn() };
  let service: PostArticleService;

  const member = { userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:edit'] };
  const admin = { userId: 1, user: { userId: 1 }, roles: ['admin'], permissions: ['*:*:*'] };

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.update.mockResolvedValue({ affected: 2 });
    service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, subjectRepo as any);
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
