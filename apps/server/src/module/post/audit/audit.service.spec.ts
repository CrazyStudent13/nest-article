import { In, Not } from 'typeorm';
import {
  ArticleSourceEnum,
  AuditAiStatusEnum,
  AuditChannelEnum,
  AuditRecordKindEnum,
  AuditRecordStatusEnum,
  AuditReviewActionEnum,
  AuditReviewAnnotationDecisionEnum,
  AuditStatusEnum,
  PublishStatusEnum,
} from '@nest-article/shared';
import { PostAuditService } from './audit.service';
import { PostArticleAuditEntity } from './entities/audit.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { computeContentHash, formatScheduleTime } from './audit.util';
import { AUTO_OFFLINE_REPORTERS } from '../report/report.service';

/**
 * 文章审核服务（状态机核心）：
 * - submit：新文章 / 草稿 / 已下架 / 已发布改稿四入口合一；限频、并发锁、待审核唯一、专栏归属、AI 启用位
 * - withdraw：首次发布回草稿（发布过的回已下架）；修改稿不动线上内容与发布状态，审核结论缓存恢复已通过
 * - review：通过与驳回的各种组合、已下架保持下架（含因举报下架的重新提交）、通知同事务写入、条件更新做并发保护
 * - 发布把关：isContentApproved / hasPendingAudit / recordManagerApproval / attachArticleAuditState
 * - 存量回填幂等、队列排序筛选与「因举报下架」回填、详情、作者视角最近记录权限
 * 事务/查询构建器 mock 与 report spec 同款
 */
describe('PostAuditService', () => {
  // 事务内 manager：各动作独立 mock，测试内按需覆写返回值（query 是举报下架判定，默认没有命中的举报）
  const makeManager = () => ({
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
    save: jest.fn(),
    create: jest.fn((_entity: unknown, data: unknown) => data),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    insert: jest.fn().mockResolvedValue({}),
    query: jest.fn().mockResolvedValue([]),
  });

  // 事务外的举报下架判定走 auditRepo.manager.query（队列 / 详情回填用）
  const repoManager = { transaction: jest.fn(), query: jest.fn().mockResolvedValue([]) };
  const auditRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
    manager: repoManager,
  };
  const articleRepo = { findOne: jest.fn(), find: jest.fn(), createQueryBuilder: jest.fn() };
  const subjectRepo = { findOne: jest.fn() };
  const gameRepo = { findOne: jest.fn() };
  const userRepo = { find: jest.fn() };
  const redisClient = { set: jest.fn(), del: jest.fn(), eval: jest.fn() };
  // incr 是 RedisService 的「先 INCR 再补 PEXPIRE」非原子计数：提交限频不再用它，留作反向断言
  const redisService = { incr: jest.fn(), getClient: jest.fn() };
  const aiConfigService = { getSync: jest.fn() };

  let manager: ReturnType<typeof makeManager>;
  let service: PostAuditService;

  /** 作者视角的登录用户（普通 member，无内容管理角色） */
  const author = (overrides: Record<string, any> = {}) => ({ userId: 7, user: { userId: 7 }, roles: ['member'], permissions: ['post:article:submitAudit'], ...overrides });

  /** 提交审核的正文（默认全新内容） */
  const submitDto = (overrides: Record<string, any> = {}) => ({ title: '新标题', content: '新正文', ...overrides });

  /** 文章行（默认草稿：历史从未发布过） */
  const articleRow = (overrides: Record<string, any> = {}) => ({
    id: 10,
    userId: 7,
    title: '旧标题',
    desc: '旧简介',
    content: '旧正文',
    cover: 'old.png',
    subjectId: 0,
    source: ArticleSourceEnum.ORIGINAL,
    publishStatus: PublishStatusEnum.DRAFT,
    auditStatus: AuditStatusEnum.NOT_SUBMITTED,
    publishTime: null,
    ...overrides,
  });

  /** 审核记录行（默认待审核的首次发布提交） */
  const auditRow = (overrides: Record<string, any> = {}) => ({
    id: 5,
    articleId: 10,
    userId: 7,
    kind: AuditRecordKindEnum.FIRST,
    channel: AuditChannelEnum.MANUAL,
    status: AuditRecordStatusEnum.PENDING,
    title: '新标题',
    desc: '新简介',
    content: '新正文',
    cover: 'new.png',
    subjectId: 3,
    source: ArticleSourceEnum.ORIGINAL,
    ...overrides,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    manager = makeManager();
    auditRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    auditRepo.manager.query.mockResolvedValue([]);
    redisService.getClient.mockReturnValue(redisClient);
    redisClient.set.mockResolvedValue('OK');
    redisClient.del.mockResolvedValue(1);
    // 限频计数默认返回 1（窗口内第一次提交）
    redisClient.eval.mockResolvedValue(1);
    // 默认 AI 未启用（配置解析出的 enabled 为 false）
    aiConfigService.getSync.mockReturnValue({ enabled: false });
    articleRepo.find.mockResolvedValue([]);
    userRepo.find.mockResolvedValue([]);
    service = new PostAuditService(auditRepo as any, articleRepo as any, subjectRepo as any, gameRepo as any, userRepo as any, redisService as any, aiConfigService as any, { assertAllowed: jest.fn().mockResolvedValue(undefined) } as any);
  });

  describe('submit', () => {
    // 事务内先按文章实体查文章行、再按审核记录实体查待审核记录：
    // 用实体参数区分，避免同一个 mock 把文章行当成待审核记录
    const articleLookup = (article: Record<string, any> | null) => {
      manager.findOne.mockImplementation((entity: unknown) => Promise.resolve(entity === PostArticleEntity ? article : null));
    };

    it('新文章：事务内建文章与审核记录，文章落待发布 + 审核中，AI 未启用时记录标未启用', async () => {
      manager.save.mockResolvedValueOnce({ id: 10 }).mockResolvedValueOnce({ id: 99 });

      const res = await service.submit(submitDto() as any, author() as any);

      // 频控与并发锁先于事务；限频计数走原子脚本（自增 + 键无过期时间时补窗口）
      expect(redisClient.eval).toHaveBeenCalledTimes(1);
      const [script, keyCount, rateKey, windowMs] = redisClient.eval.mock.calls[0];
      expect(script).toEqual(expect.stringContaining("redis.call('INCR', KEYS[1])"));
      expect(script.indexOf("redis.call('INCR', KEYS[1])")).toBeLessThan(script.indexOf("redis.call('PTTL', KEYS[1]) < 0"));
      expect(script).toContain("redis.call('PEXPIRE', KEYS[1], ARGV[1])");
      expect([keyCount, rateKey, windowMs]).toEqual([1, 'audit:submit:rate:7', 60 * 60 * 1000]);
      expect(redisService.incr).not.toHaveBeenCalled();
      expect(redisClient.set).toHaveBeenCalledWith('audit:submit:lock:7', 1, 'EX', 5, 'NX');
      expect(redisClient.eval.mock.invocationCallOrder[0]).toBeLessThan(auditRepo.manager.transaction.mock.invocationCallOrder[0]);
      // 新文章：服务端写死待发布 + 审核中，不落发布时间
      const created = manager.save.mock.calls[0][1] as Record<string, any>;
      expect(manager.save.mock.calls[0][0]).toBe(PostArticleEntity);
      expect(created).toMatchObject({
        title: '新标题',
        content: '新正文',
        subjectId: 0,
        source: ArticleSourceEnum.ORIGINAL,
        userId: 7,
        publishStatus: PublishStatusEnum.PENDING,
        auditStatus: AuditStatusEnum.AUDITING,
        publishTime: null,
      });
      // 审核记录：作者提交走人工、待审核、快照与哈希落库
      const record = manager.save.mock.calls[1][1] as Record<string, any>;
      expect(manager.save.mock.calls[1][0]).toBe(PostArticleAuditEntity);
      expect(record).toMatchObject({
        articleId: 10,
        userId: 7,
        kind: AuditRecordKindEnum.FIRST,
        channel: AuditChannelEnum.MANUAL,
        status: AuditRecordStatusEnum.PENDING,
        title: '新标题',
        content: '新正文',
        source: ArticleSourceEnum.ORIGINAL,
        aiStatus: AuditAiStatusEnum.DISABLED,
        aiTruncated: '0',
        aiAttempts: 0,
        contentHash: expect.any(String),
      });
      expect(res.data).toEqual({ articleId: 10, auditId: 99 });
      // 锁在 finally 释放
      expect(redisClient.del).toHaveBeenCalledWith('audit:submit:lock:7');
    });

    it('AI 启用时记录标排队，提交后立即触发一次分析', async () => {
      aiConfigService.getSync.mockReturnValue({ enabled: true, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: 'sk-test' });
      const kick = jest.fn();
      service.registerAiRunner({ kick });
      manager.save.mockResolvedValueOnce({ id: 10 }).mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto() as any, author() as any);

      expect((manager.save.mock.calls[1][1] as Record<string, any>).aiStatus).toBe(AuditAiStatusEnum.PENDING);
      expect(kick).toHaveBeenCalledTimes(1);
    });

    it('标题或正文为空：400 拒绝，不进入频控与事务', async () => {
      await expect(service.submit({ title: '  ', content: '新正文' } as any, author() as any)).rejects.toMatchObject({ code: 400, msg: '请先填写文章标题' });
      await expect(service.submit({ title: '新标题', content: '  ' } as any, author() as any)).rejects.toMatchObject({ code: 400, msg: '请先填写文章内容' });

      expect(redisService.incr).not.toHaveBeenCalled();
      expect(redisClient.eval).not.toHaveBeenCalled();
      expect(auditRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('限频：第 11 次提交 429 拒绝，不抢锁不进事务', async () => {
      redisClient.eval.mockResolvedValue(11);

      await expect(service.submit(submitDto() as any, author() as any)).rejects.toMatchObject({
        code: 429,
        msg: '提交过于频繁，每小时最多提交 10 次审核',
      });
      expect(redisClient.set).not.toHaveBeenCalled();
      expect(auditRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('并发锁：抢不到锁直接 429，不进事务也不释放别人的锁', async () => {
      redisClient.set.mockResolvedValue(null);

      await expect(service.submit(submitDto() as any, author() as any)).rejects.toMatchObject({
        code: 429,
        msg: '上一笔提交正在处理，请稍后再试',
      });
      expect(auditRepo.manager.transaction).not.toHaveBeenCalled();
      expect(redisClient.del).not.toHaveBeenCalled();
    });

    it('文章不存在：500 拒绝，锁仍被释放', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.submit(submitDto({ articleId: 10 }) as any, author() as any)).rejects.toMatchObject({ code: 500, msg: '文章不存在' });
      expect(redisClient.del).toHaveBeenCalledWith('audit:submit:lock:7');
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('只能提交自己的文章：他人文章 403', async () => {
      manager.findOne.mockResolvedValue(articleRow({ userId: 99 }));

      await expect(service.submit(submitDto({ articleId: 10 }) as any, author() as any)).rejects.toMatchObject({
        code: 403,
        msg: '只能提交自己的文章',
      });
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('已有待审核记录：拒绝重复提交，不建第二条记录', async () => {
      manager.findOne.mockResolvedValueOnce(articleRow()).mockResolvedValueOnce({ id: 5 });

      await expect(service.submit(submitDto({ articleId: 10 }) as any, author() as any)).rejects.toMatchObject({
        code: 500,
        msg: '该文章已有审核中的提交，请先撤回',
      });
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('草稿文章：内容写入文章行并置待发布 + 审核中，生成首次发布记录', async () => {
      articleLookup(articleRow());
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10 }) as any, author() as any);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({
          title: '新标题',
          content: '新正文',
          publishStatus: PublishStatusEnum.PENDING,
          auditStatus: AuditStatusEnum.AUDITING,
        }),
      );
      expect((manager.save.mock.calls[0][1] as Record<string, any>).kind).toBe(AuditRecordKindEnum.FIRST);
    });

    it('已下架文章：同样写入内容后送审，生成首次发布记录', async () => {
      articleLookup(articleRow({ publishStatus: PublishStatusEnum.OFFLINE, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10 }) as any, author() as any);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({ publishStatus: PublishStatusEnum.PENDING, auditStatus: AuditStatusEnum.AUDITING }),
      );
      expect((manager.save.mock.calls[0][1] as Record<string, any>).kind).toBe(AuditRecordKindEnum.FIRST);
    });

    it('已发布文章改稿：文章行内容不动，只建修改稿快照并把审核结论缓存置为审核中', async () => {
      articleLookup(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10 }) as any, author() as any);

      // 唯一一次文章更新只改审核状态缓存与游戏关联（不随快照冻结），不写内容（对外仍是旧版）
      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, { id: 10 }, { auditStatus: AuditStatusEnum.AUDITING, gameId: 0 });
      expect((manager.save.mock.calls[0][1] as Record<string, any>).kind).toBe(AuditRecordKindEnum.REVISION);
    });

    it('已发布文章提交与线上完全一致的内容：拒绝，不建记录', async () => {
      const article = articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: new Date('2026-11-01T10:00:00.000+08:00') });
      articleLookup(article);

      await expect(
        service.submit({ articleId: 10, title: article.title, content: article.content, desc: article.desc, cover: article.cover } as any, author() as any),
      ).rejects.toMatchObject({ code: 500, msg: '内容没有变化，无需提交审核；专栏归属可在创作者中心直接调整' });
      expect(manager.save).not.toHaveBeenCalled();
      expect(redisClient.del).toHaveBeenCalledWith('audit:submit:lock:7');
    });

    it('专栏归属校验：不可把文章挂入他人专栏（403），不建记录', async () => {
      subjectRepo.findOne.mockResolvedValue({ id: 88, userId: 99 });

      await expect(service.submit(submitDto({ subjectId: 88 }) as any, author() as any)).rejects.toMatchObject({
        code: 403,
        msg: '无权将文章关联到他人专栏',
      });
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('专栏不存在：400 拒绝', async () => {
      subjectRepo.findOne.mockResolvedValue(null);

      await expect(service.submit(submitDto({ subjectId: 88 }) as any, author() as any)).rejects.toMatchObject({ code: 400, msg: '专栏不存在' });
    });

    it('未传专栏时沿用文章原专栏，并把专栏归属随快照冻结', async () => {
      articleLookup(articleRow({ subjectId: 3 }));
      subjectRepo.findOne.mockResolvedValue({ id: 3, userId: 7 });
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10 }) as any, author() as any);

      expect(subjectRepo.findOne).toHaveBeenCalledWith({ where: { id: 3, delFlag: '0' }, select: ['id', 'userId'] });
      expect((manager.save.mock.calls[0][1] as Record<string, any>).subjectId).toBe(3);
    });

    it('游戏关联：新文章提交即写入文章行，且不随审核记录冻结', async () => {
      gameRepo.findOne.mockResolvedValue({ id: 5 });
      manager.save.mockResolvedValueOnce({ id: 10 }).mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ gameId: 5 }) as any, author() as any);

      expect(gameRepo.findOne).toHaveBeenCalledWith({ where: { id: 5, delFlag: '0', status: '0' }, select: ['id'] });
      expect((manager.save.mock.calls[0][1] as Record<string, any>).gameId).toBe(5);
      // 审核记录快照不含游戏关联（通过时不会覆盖回文章行）
      expect('gameId' in (manager.save.mock.calls[1][1] as Record<string, any>)).toBe(false);
    });

    it('游戏不存在或已停用：400 拒绝，不建记录', async () => {
      gameRepo.findOne.mockResolvedValue(null);

      await expect(service.submit(submitDto({ gameId: 5 }) as any, author() as any)).rejects.toMatchObject({
        code: 400,
        msg: '游戏不存在或已停用',
      });
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('未传游戏时沿用文章原关联（草稿提交写入文章行）', async () => {
      articleLookup(articleRow({ gameId: 3 }));
      gameRepo.findOne.mockResolvedValue({ id: 3 });
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10 }) as any, author() as any);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({ gameId: 3, publishStatus: PublishStatusEnum.PENDING }),
      );
    });

    it('已发布文章改稿：游戏关联随提交直接生效，线上内容不动', async () => {
      articleLookup(articleRow({ gameId: 0, publishStatus: PublishStatusEnum.PUBLISHED, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));
      gameRepo.findOne.mockResolvedValue({ id: 5 });
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10, gameId: 5 }) as any, author() as any);

      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, { id: 10 }, { auditStatus: AuditStatusEnum.AUDITING, gameId: 5 });
    });

    it('文章来源缺省沿用文章原来源，新文章默认原创', async () => {
      articleLookup(articleRow({ source: ArticleSourceEnum.REPRINT }));
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10 }) as any, author() as any);

      expect((manager.save.mock.calls[0][1] as Record<string, any>).source).toBe(ArticleSourceEnum.REPRINT);
    });

    it('定时发布：时间随审核记录冻结，文章行仍是待发布 + 审核中且不写定时时间', async () => {
      const scheduledAt = new Date(Date.now() + 12 * 3600 * 1000);
      articleLookup(articleRow());
      manager.save.mockResolvedValueOnce({ id: 99 });

      await service.submit(submitDto({ articleId: 10, scheduledPublishTime: scheduledAt.toISOString() }) as any, author() as any);

      expect((manager.save.mock.calls[0][1] as Record<string, any>).scheduledPublishTime).toEqual(scheduledAt);
      // 定时时间只随记录走：文章行的 scheduled_publish_time 非空即表示「待发布（定时）」，送审期间必须为空
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({ publishStatus: PublishStatusEnum.PENDING, auditStatus: AuditStatusEnum.AUDITING, scheduledPublishTime: null }),
      );
    });

    it('定时发布时间不在可选窗口内（8 小时内 / 7 天外）：400 拒绝，不进入频控与事务', async () => {
      const tooSoon = new Date(Date.now() + 7 * 3600 * 1000).toISOString();
      const tooFar = new Date(Date.now() + 8 * 24 * 3600 * 1000).toISOString();

      await expect(service.submit(submitDto({ scheduledPublishTime: tooSoon }) as any, author() as any)).rejects.toMatchObject({
        code: 400,
        msg: '定时发布时间须在 8 小时后至 7 天内',
      });
      await expect(service.submit(submitDto({ scheduledPublishTime: tooFar }) as any, author() as any)).rejects.toMatchObject({ code: 400 });

      expect(redisClient.eval).not.toHaveBeenCalled();
      expect(redisService.incr).not.toHaveBeenCalled();
      expect(auditRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('定时发布仅限首发：已发布文章的修改稿、已下架文章带定时时间均 400 拒绝，不建记录', async () => {
      const scheduledAt = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
      const publishedBefore = { publishTime: new Date('2026-11-01T10:00:00.000+08:00') };

      articleLookup(articleRow({ ...publishedBefore, publishStatus: PublishStatusEnum.PUBLISHED }));
      await expect(service.submit(submitDto({ articleId: 10, scheduledPublishTime: scheduledAt }) as any, author() as any)).rejects.toMatchObject({
        code: 400,
        msg: '仅首发文章支持定时发布',
      });

      articleLookup(articleRow({ ...publishedBefore, publishStatus: PublishStatusEnum.OFFLINE }));
      await expect(service.submit(submitDto({ articleId: 10, scheduledPublishTime: scheduledAt }) as any, author() as any)).rejects.toMatchObject({
        code: 400,
        msg: '仅首发文章支持定时发布',
      });

      expect(manager.save).not.toHaveBeenCalled();
    });

    it('定时发布中的文章不能重新提交：403，先取消定时', async () => {
      articleLookup(
        articleRow({ publishStatus: PublishStatusEnum.PENDING, auditStatus: AuditStatusEnum.APPROVED, scheduledPublishTime: new Date(Date.now() + 3600 * 1000) }),
      );

      await expect(service.submit(submitDto({ articleId: 10 }) as any, author() as any)).rejects.toMatchObject({
        code: 403,
        msg: '定时发布中的文章不能重新提交，请先取消定时发布',
      });
      expect(manager.save).not.toHaveBeenCalled();
    });
  });

  describe('withdraw', () => {
    it('记录不存在：500', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.withdraw(5, author() as any)).rejects.toMatchObject({ code: 500, msg: '审核记录不存在' });
    });

    it('非提交人本人：403', async () => {
      manager.findOne.mockResolvedValue(auditRow({ userId: 99 }));

      await expect(service.withdraw(5, author() as any)).rejects.toMatchObject({ code: 403, msg: '无权操作此审核记录' });
    });

    it('条件更新未命中（审核已结束）：500', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow());
      manager.update.mockResolvedValueOnce({ affected: 0 });

      await expect(service.withdraw(5, author() as any)).rejects.toMatchObject({ code: 500, msg: '该审核已结束，无法撤回' });
    });

    it('首次发布（从未发布过）：记录置撤回，文章回草稿且审核状态清空', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING }));

      await service.withdraw(5, author() as any);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleAuditEntity,
        { id: 5, status: AuditRecordStatusEnum.PENDING },
        expect.objectContaining({ status: AuditRecordStatusEnum.WITHDRAWN, finishTime: expect.any(Date) }),
      );
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({
          publishStatus: PublishStatusEnum.DRAFT,
          auditStatus: AuditStatusEnum.NOT_SUBMITTED,
          auditUserId: null,
          auditTime: null,
          auditRemark: null,
        }),
      );
    });

    it('首次发布（曾经发布过）：记录置撤回，文章回已下架', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow())
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));

      await service.withdraw(5, author() as any);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({ publishStatus: PublishStatusEnum.OFFLINE, auditStatus: AuditStatusEnum.NOT_SUBMITTED }),
      );
    });

    it('修改稿撤回：线上内容与发布状态不动，审核结论缓存恢复为已通过', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, auditStatus: AuditStatusEnum.AUDITING, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));

      await service.withdraw(5, author() as any);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ auditStatus: AuditStatusEnum.APPROVED });
      // 修改稿撤回不碰发布状态（线上旧版继续在线），也不碰文章内容
      expect(articleUpdate?.[2]).not.toHaveProperty('publishStatus');
      expect(articleUpdate?.[2]).not.toHaveProperty('content');
    });
  });

  describe('review', () => {
    it('通过时正文含图片但未声明已看图：400，不写库（防绕过页面直接调接口）', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow({ content: '正文 ![配图](/profile/upload/a.png)' })).mockResolvedValueOnce(articleRow());

      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 400,
        msg: expect.stringContaining('张图片'),
      });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('通过时正文只有引用式图片但未声明已看图：同样 400（引用式也须人工看图）', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow({ content: '正文\n\n![配图][shot]\n\n[shot]: /profile/upload/a.png' })).mockResolvedValueOnce(articleRow());

      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 400,
        msg: expect.stringContaining('1 张图片'),
      });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('通过时正文含图片且已声明已看图：正常通过', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ content: '<img src="/profile/upload/a.png" />' }))
        .mockResolvedValueOnce(articleRow());

      const res = await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE, imagesReviewed: true } as any, 99);

      expect(res.code).toBe(200);
    });

    it('驳回含图片的记录不要求已看图', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow({ content: '![配图](/profile/upload/a.png)' })).mockResolvedValueOnce(articleRow());

      const res = await service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT, remark: '图片含广告' } as any, 99);

      expect(res.code).toBe(200);
    });

    it('通过（首次发布）：快照覆盖文章行并发布、补发布时间，审核结果通知同事务写入', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow())
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING }));

      const res = await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      expect(res.code).toBe(200);
      const recordUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleAuditEntity);
      expect(recordUpdate?.[1]).toEqual({ id: 5, status: AuditRecordStatusEnum.PENDING });
      expect(recordUpdate?.[2]).toMatchObject({
        status: AuditRecordStatusEnum.APPROVED,
        reviewUserId: 99,
        reviewTime: expect.any(Date),
        reviewRemark: null,
        finishTime: expect.any(Date),
      });
      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      // 带状态条件：未删除 + 读取时的发布状态（待发布）
      expect(articleUpdate?.[1]).toEqual({ id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PENDING });
      expect(articleUpdate?.[2]).toMatchObject({
        title: '新标题',
        desc: '新简介',
        content: '新正文',
        cover: 'new.png',
        subjectId: 3,
        source: ArticleSourceEnum.ORIGINAL,
        publishStatus: PublishStatusEnum.PUBLISHED,
        publishTime: expect.any(Date),
        auditStatus: AuditStatusEnum.APPROVED,
        auditUserId: 99,
        auditTime: expect.any(Date),
        auditRemark: null,
      });
      // 通知：type=5 审核结果、定向发给作者、与审核结论同事务
      expect(manager.insert).toHaveBeenCalledTimes(1);
      expect(manager.insert.mock.calls[0][0]).toBe(SysNoticeEntity);
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice).toMatchObject({ noticeType: '5', userId: 7, status: '0', createBy: 'system' });
      expect(notice.noticeTitle).toContain('已通过审核');
      expect(notice.noticeContent).toContain('/article/detail?id=10');
    });

    it('通过（修改稿）：快照覆盖文章行，保留原发布时间，通知说明修改已通过', async () => {
      const publishTime = new Date('2026-11-01T10:00:00.000+08:00');
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ title: '新标题', publishStatus: PublishStatusEnum.PUBLISHED });
      // 已有发布时间不覆盖
      expect(articleUpdate?.[2]).not.toHaveProperty('publishTime');
      expect((manager.insert.mock.calls[0][1] as Record<string, any>).noticeTitle).toContain('修改已通过审核');
    });

    it('通过定时发布（尚未到点）：快照覆盖文章行但转「待发布（定时）」、不落发布时间，通知写明定时时间', async () => {
      const scheduledAt = new Date(Date.now() + 12 * 3600 * 1000);
      const fullTitle = '卡琳典狱长（Karryn’s Prison）v1.3.1完整文章名称验证通知标题不再截断';
      expect(Array.from(fullTitle).length).toBeLessThanOrEqual(64);
      manager.findOne
        .mockResolvedValueOnce(auditRow({ title: fullTitle, scheduledPublishTime: scheduledAt }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({
        content: '新正文',
        publishStatus: PublishStatusEnum.PENDING,
        scheduledPublishTime: scheduledAt,
        auditStatus: AuditStatusEnum.APPROVED,
        auditRemark: null,
      });
      expect(articleUpdate?.[2]).not.toHaveProperty('publishTime');
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      // 通知标题保留完整文章名（不再截成 20 字摘要加省略号）；列表前端负责换行展示全称
      expect(notice.noticeTitle).toBe(`你的文章《${fullTitle}》已通过审核，将定时发布`);
      expect(notice.noticeContent).toContain(formatScheduleTime(scheduledAt));
      expect(notice.noticeContent).toContain('/article/detail?id=10');
    });

    it('通过定时发布（已过点，审核晚了）：通过即发布，通知说明原定时间已过', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ scheduledPublishTime: new Date(Date.now() - 3600 * 1000) }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: expect.any(Date) });
      expect(articleUpdate?.[2]).not.toHaveProperty('scheduledPublishTime');
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice.noticeTitle).toContain('已通过审核');
      expect(notice.noticeContent).toContain('原定的定时发布时间已过');
    });

    it('通过定时发布但文章已下架：保持已下架、不转定时（已下架的文章不支持定时发布）', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ scheduledPublishTime: new Date(Date.now() + 12 * 3600 * 1000) }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.OFFLINE, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      // 保持下架：发布状态显式写回已下架，不记定时时间（到点发布只认「待发布 + 已通过」）
      expect(articleUpdate?.[2]).toMatchObject({ publishStatus: PublishStatusEnum.OFFLINE });
      expect(articleUpdate?.[2]).not.toHaveProperty('scheduledPublishTime');
    });

    it('通过已下架的文章（审核期间被作者自行下架的修改稿）：发布状态显式写回已下架，通知提示需重新上架', async () => {
      const publishTime = new Date('2026-11-01T10:00:00.000+08:00');
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.OFFLINE, publishTime }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      // 保持下架：内容照常更新，发布状态显式写回已下架（不写已发布），不动发布时间
      expect(articleUpdate?.[2]).toMatchObject({ content: '新正文', publishStatus: PublishStatusEnum.OFFLINE, auditStatus: AuditStatusEnum.APPROVED });
      expect(articleUpdate?.[2]).not.toHaveProperty('publishTime');
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice.noticeContent).toContain('已下架');
      expect(notice.noticeContent).toContain('重新上架');
    });

    /** 作者重新提交后的文章行：提交时已被置为「待发布 + 审核中」，发布时间仍是首次发布时写入的 */
    const resubmittedRow = () => articleRow({ publishStatus: PublishStatusEnum.PENDING, publishTime: new Date('2026-11-01T10:00:00.000+08:00') });

    it('因举报下架的文章重新提交后通过：只更新内容，发布状态仍为已下架，通知说明保持下架、恢复需申诉', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(resubmittedRow());
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 10 }]);

      const res = await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      expect(res.code).toBe(200);
      // 判定在事务内执行，且先查达到阈值的待处理举报、再查成立下架的举报
      expect(manager.query).toHaveBeenCalledTimes(2);
      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      // 状态条件读的是提交时置成的「待发布」，写入显式回到已下架
      expect(articleUpdate?.[1]).toEqual({ id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PENDING });
      expect(articleUpdate?.[2]).toMatchObject({
        title: '新标题',
        desc: '新简介',
        content: '新正文',
        publishStatus: PublishStatusEnum.OFFLINE,
        auditStatus: AuditStatusEnum.APPROVED,
      });
      expect(articleUpdate?.[2]).not.toHaveProperty('publishTime');
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice).toMatchObject({ noticeType: '5', userId: 7 });
      expect(notice.noticeTitle).toBe('你的文章《新标题》已通过审核，因举报下架保持下架');
      expect(notice.noticeContent).toBe(
        '你的文章《新标题》已通过审核，内容已更新：[点击查看](/article/detail?id=10)。但文章因举报被下架，本次通过后仍保持下架、不会重新上线；如需恢复发布，请联系管理员申诉。',
      );
    });

    it('被大量用户举报自动下架（待处理达阈值）的文章重新提交后通过：同样保持已下架', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(resubmittedRow());
      manager.query.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValueOnce([]);

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ content: '新正文', publishStatus: PublishStatusEnum.OFFLINE });
      expect((manager.insert.mock.calls[0][1] as Record<string, any>).noticeContent).toContain('请联系管理员申诉');
    });

    it('带定时的提交通过时命中举报下架：保持已下架、不转定时（防御：已下架文章本就不能定时，不因定时分支重新上线）', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ scheduledPublishTime: new Date(Date.now() + 12 * 3600 * 1000) }))
        .mockResolvedValueOnce(resubmittedRow());
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 10 }]);

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ publishStatus: PublishStatusEnum.OFFLINE });
      expect(articleUpdate?.[2]).not.toHaveProperty('scheduledPublishTime');
      expect((manager.insert.mock.calls[0][1] as Record<string, any>).noticeTitle).toContain('因举报下架保持下架');
    });

    it('作者自愿下架后重新提交：没有举报，通过后照常上线（发布时间沿用首次发布的）', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(resubmittedRow());

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ content: '新正文', publishStatus: PublishStatusEnum.PUBLISHED });
      expect(articleUpdate?.[2]).not.toHaveProperty('publishTime');
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice.noticeTitle).toBe('你的文章《新标题》已通过审核');
      expect(notice.noticeContent).not.toContain('申诉');
    });

    it('当前在线的文章不做举报下架判定：即使留有成立下架的举报（如已被管理员恢复），修改稿通过后仍在线', async () => {
      const publishTime = new Date('2026-11-01T10:00:00.000+08:00');
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      expect(manager.query).not.toHaveBeenCalled();
      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ publishStatus: PublishStatusEnum.PUBLISHED });
    });

    it('驳回不做举报下架判定（保持下架只关乎通过）', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(resubmittedRow());

      await service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT, remark: '内容不合规' } as any, 99);

      expect(manager.query).not.toHaveBeenCalled();
    });

    it('通过时文章已被并发下架（状态条件不满足）：报错回滚，不写通知，不把已下架写回已发布', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));
      // 第一条更新（审核记录）命中；第二条（文章行，带读取时的发布状态）读取后已被举报处置下架，未命中
      manager.update.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 0 });

      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 500,
        msg: '文章状态已变化，请刷新后重试',
      });
      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[1]).toEqual({ id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED });
      // 审核记录的更新与通知同事务，文章行未命中即整体回滚：不写通知（记录仍是待审核，刷新后重试）
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('重试时读到已下架：走保持下架分支，不再报状态已变化', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.OFFLINE, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));

      const res = await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);

      expect(res.code).toBe(200);
      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[1]).toEqual({ id: 10, delFlag: '0', publishStatus: PublishStatusEnum.OFFLINE });
      expect(articleUpdate?.[2]).toMatchObject({ publishStatus: PublishStatusEnum.OFFLINE });
    });

    it('驳回缺理由（含仅空白）：500 拒绝，不进入事务', async () => {
      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT } as any, 99)).rejects.toMatchObject({
        code: 500,
        msg: '请填写驳回理由',
      });
      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT, remark: '   ' } as any, 99)).rejects.toMatchObject({
        code: 500,
        msg: '请填写驳回理由',
      });
      expect(auditRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('驳回（修改稿）：线上内容与发布状态保持，审核结论记未通过与理由，通知同事务写入', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ kind: AuditRecordKindEnum.REVISION }))
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT, remark: '涉嫌广告' } as any, 99);

      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({
        auditStatus: AuditStatusEnum.REJECTED,
        auditRemark: '涉嫌广告',
        auditUserId: 99,
        auditTime: expect.any(Date),
      });
      expect(articleUpdate?.[2]).not.toHaveProperty('title');
      expect(articleUpdate?.[2]).not.toHaveProperty('publishStatus');
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice.noticeTitle).toContain('修改未通过审核');
      expect(notice.noticeContent).toContain('涉嫌广告');
    });

    it('驳回（首次发布，从未发布过）：文章回草稿并标未通过', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT, remark: '内容不合规' } as any, 99);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({
          publishStatus: PublishStatusEnum.DRAFT,
          auditStatus: AuditStatusEnum.REJECTED,
          auditRemark: '内容不合规',
          auditUserId: 99,
        }),
      );
      expect((manager.insert.mock.calls[0][1] as Record<string, any>).noticeTitle).toContain('未通过审核');
      expect((manager.insert.mock.calls[0][1] as Record<string, any>).noticeContent).toContain('内容不合规');
    });

    it('驳回（首次发布，曾经发布过）：文章回已下架', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow())
        .mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING, publishTime: new Date('2026-11-01T10:00:00.000+08:00') }));

      await service.review({ auditId: 5, action: AuditReviewActionEnum.REJECT, remark: '内容不合规' } as any, 99);

      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({ publishStatus: PublishStatusEnum.OFFLINE, auditStatus: AuditStatusEnum.REJECTED }),
      );
    });

    it('审核记录不存在：500', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 500,
        msg: '审核记录不存在',
      });
    });

    it('文章已删除：500 拒绝审核', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(null);

      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 500,
        msg: '文章已删除，无法审核',
      });
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('并发处理（条件更新 affected=0）：后到者报错，不覆盖文章也不写通知', async () => {
      manager.findOne.mockResolvedValueOnce(auditRow()).mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING }));
      manager.update.mockResolvedValueOnce({ affected: 0 });

      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 500,
        msg: '该审核已处理，请刷新后查看',
      });
      // 只有审核记录的位置更新尝试，没有文章写入与通知
      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(manager.insert).not.toHaveBeenCalled();
    });

    /** 已出 AI 结论且带两条命中的待审核记录 */
    const aiHits = [
      { excerpt: '一段夸大宣传的文案', tag: 'ad', note: 'AI 认为这句话涉嫌夸大宣传' },
      { excerpt: '一个可疑外链', tag: 'ad', note: 'AI 认为这个外链来源可疑' },
    ];
    const aiDoneRow = (overrides: Record<string, any> = {}) =>
      auditRow({
        aiStatus: AuditAiStatusEnum.DONE,
        aiRuleId: 77,
        aiHits,
        riskLevel: '2',
        riskTags: ['ad'],
        aiReason: '存在夸大宣传',
        ...overrides,
      });
    const ruleRow = { id: 77, categories: [{ key: 'ad', name: '广告营销', level: 'medium', description: '' }] };

    it('有 AI 命中但未逐条处理（未传 / 少传）：400，拒绝写入审核结论', async () => {
      manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow());
      await expect(service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99)).rejects.toMatchObject({
        code: 400,
        msg: expect.stringContaining('逐条处理全部 AI 批注'),
      });
      manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow());
      await expect(
        service.review(
          { auditId: 5, action: AuditReviewActionEnum.APPROVE, annotations: [{ hitIndex: 0, decision: 'ignore' }] } as any,
          99,
        ),
      ).rejects.toMatchObject({ code: 400, msg: expect.stringContaining('逐条处理全部 AI 批注') });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('批注下标重复 / 越界 / 处理结果非法：400，拒绝写入', async () => {
      const cases = [
        [
          { hitIndex: 0, decision: 'ignore' },
          { hitIndex: 0, decision: 'ignore' },
        ],
        [
          { hitIndex: 0, decision: 'ignore' },
          { hitIndex: 5, decision: 'ignore' },
        ],
        [
          { hitIndex: 0, decision: 'ignore' },
          { hitIndex: 1, decision: 'unknown' },
        ],
      ];
      for (const annotations of cases) {
        manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow()).mockResolvedValueOnce(ruleRow);
        await expect(
          service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE, annotations } as any, 99),
        ).rejects.toMatchObject({ code: 400 });
      }
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('有批注标记「要求修改」时不能通过：400 提示驳回；改为全部忽略才可通过', async () => {
      manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow()).mockResolvedValueOnce(ruleRow);
      await expect(
        service.review(
          {
            auditId: 5,
            action: AuditReviewActionEnum.APPROVE,
            annotations: [
              { hitIndex: 0, decision: AuditReviewAnnotationDecisionEnum.ACCEPT, note: '请改写' },
              { hitIndex: 1, decision: AuditReviewAnnotationDecisionEnum.IGNORE },
            ],
          } as any,
          99,
        ),
      ).rejects.toMatchObject({ code: 400, msg: expect.stringContaining('要求修改') });
      expect(manager.update).not.toHaveBeenCalled();

      manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow()).mockResolvedValueOnce(ruleRow);
      const res = await service.review(
        {
          auditId: 5,
          action: AuditReviewActionEnum.APPROVE,
          annotations: [
            { hitIndex: 1, decision: AuditReviewAnnotationDecisionEnum.IGNORE },
            { hitIndex: 0, decision: AuditReviewAnnotationDecisionEnum.IGNORE },
          ],
        } as any,
        99,
      );
      expect(res.code).toBe(200);
      const recordUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleAuditEntity);
      expect(recordUpdate?.[2]).toMatchObject({ status: AuditRecordStatusEnum.APPROVED, reviewAnnotations: expect.any(Array) });
      expect((recordUpdate?.[2] as any).reviewAnnotations).toEqual([
        { hitIndex: 0, decision: 'ignore', tag: 'ad', label: '广告营销', excerpt: aiHits[0].excerpt, note: aiHits[0].note },
        { hitIndex: 1, decision: 'ignore', tag: 'ad', label: '广告营销', excerpt: aiHits[1].excerpt, note: aiHits[1].note },
      ]);
    });

    it('驳回：全部忽略时仍需填写驳回理由', async () => {
      manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow()).mockResolvedValueOnce(ruleRow);
      await expect(
        service.review(
          {
            auditId: 5,
            action: AuditReviewActionEnum.REJECT,
            annotations: [
              { hitIndex: 0, decision: 'ignore' },
              { hitIndex: 1, decision: 'ignore' },
            ],
          } as any,
          99,
        ),
      ).rejects.toMatchObject({ code: 500, msg: '请填写驳回理由' });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('驳回：有「要求修改」批注时可不写总理由；保存全部处理结果并只把「要求修改」写进通知', async () => {
      manager.findOne.mockResolvedValueOnce(aiDoneRow()).mockResolvedValueOnce(articleRow({ publishStatus: PublishStatusEnum.PENDING })).mockResolvedValueOnce(ruleRow);
      const res = await service.review(
        {
          auditId: 5,
          action: AuditReviewActionEnum.REJECT,
          annotations: [
            { hitIndex: 0, decision: AuditReviewAnnotationDecisionEnum.ACCEPT, note: '  这句话没有依据，请补充来源  ' },
            { hitIndex: 1, decision: AuditReviewAnnotationDecisionEnum.IGNORE, note: '不反馈给作者' },
          ],
        } as any,
        99,
      );
      expect(res.code).toBe(200);
      const recordUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleAuditEntity);
      expect(recordUpdate?.[2]).toMatchObject({ status: AuditRecordStatusEnum.REJECTED, reviewRemark: null });
      expect((recordUpdate?.[2] as any).reviewAnnotations).toEqual([
        { hitIndex: 0, decision: 'accept', tag: 'ad', label: '广告营销', excerpt: aiHits[0].excerpt, note: '这句话没有依据，请补充来源' },
        { hitIndex: 1, decision: 'ignore', tag: 'ad', label: '广告营销', excerpt: aiHits[1].excerpt, note: '不反馈给作者' },
      ]);
      const articleUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleEntity);
      expect(articleUpdate?.[2]).toMatchObject({ auditStatus: AuditStatusEnum.REJECTED, auditRemark: null });
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice.noticeContent).toContain('1 条「要求修改」批注');
      expect(notice.noticeContent).not.toContain('不反馈给作者');
    });

    it('重新分析中（aiStatus 非 DONE）残留的旧 aiHits 不作为本次命中：无需传批注即可审核', async () => {
      manager.findOne
        .mockResolvedValueOnce(auditRow({ aiStatus: AuditAiStatusEnum.RUNNING, aiHits, aiRuleId: 77 }))
        .mockResolvedValueOnce(articleRow());
      const res = await service.review({ auditId: 5, action: AuditReviewActionEnum.APPROVE } as any, 99);
      expect(res.code).toBe(200);
      const recordUpdate = manager.update.mock.calls.find((call) => call[0] === PostArticleAuditEntity);
      expect((recordUpdate?.[2] as any).reviewAnnotations).toBeNull();
    });
  });

  describe('isContentApproved', () => {
    it('没有通过记录：false', async () => {
      auditRepo.findOne.mockResolvedValue(null);

      await expect(service.isContentApproved(articleRow() as any)).resolves.toBe(false);
    });

    it('最近通过记录的哈希与文章当前内容一致：true', async () => {
      const article = articleRow();
      auditRepo.findOne.mockResolvedValue({ id: 3, contentHash: computeContentHash(article) });

      await expect(service.isContentApproved(article as any)).resolves.toBe(true);
      expect(auditRepo.findOne).toHaveBeenCalledWith({
        where: { articleId: 10, status: AuditRecordStatusEnum.APPROVED },
        order: { id: 'DESC' },
        select: ['id', 'contentHash'],
      });
    });

    it('内容被改过（哈希不一致）：false', async () => {
      auditRepo.findOne.mockResolvedValue({ id: 3, contentHash: computeContentHash(articleRow()) });

      await expect(service.isContentApproved(articleRow({ content: '改过的正文' }) as any)).resolves.toBe(false);
    });
  });

  describe('hasPendingAudit', () => {
    it('空列表：直接 false，不查库', async () => {
      await expect(service.hasPendingAudit([])).resolves.toBe(false);
      await expect(service.hasPendingAudit(null as any)).resolves.toBe(false);

      expect(auditRepo.findOne).not.toHaveBeenCalled();
    });

    it('去重后按 IN 批查待审核记录：命中 true', async () => {
      auditRepo.findOne.mockResolvedValue({ id: 5 });

      await expect(service.hasPendingAudit([10, 10, 11])).resolves.toBe(true);
      expect(auditRepo.findOne).toHaveBeenCalledWith({
        where: { articleId: In([10, 11]), status: AuditRecordStatusEnum.PENDING },
        select: ['id'],
      });
    });

    it('没有待审核记录：false', async () => {
      auditRepo.findOne.mockResolvedValue(null);

      await expect(service.hasPendingAudit([10])).resolves.toBe(false);
    });
  });

  describe('recordManagerApproval', () => {
    it('内容与最近一条通过记录相同：跳过，不重复写记录也不改文章缓存', async () => {
      const article = articleRow({ id: 10 });
      manager.findOne.mockResolvedValue({ id: 3, contentHash: computeContentHash(article) });

      const written = await service.recordManagerApproval(manager as any, article as any, AuditRecordKindEnum.FIRST, 99);

      expect(written).toBe(false);
      expect(manager.insert).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('内容有变化：写一条管理直发自动通过记录，并把审核结论缓存更新为已通过', async () => {
      const article = articleRow({ id: 10, publishStatus: PublishStatusEnum.PUBLISHED });
      manager.findOne.mockResolvedValue(null);

      const written = await service.recordManagerApproval(manager as any, article as any, AuditRecordKindEnum.REVISION, 99);

      expect(written).toBe(true);
      expect(manager.insert).toHaveBeenCalledTimes(1);
      expect(manager.insert.mock.calls[0][0]).toBe(PostArticleAuditEntity);
      const record = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(record).toMatchObject({
        articleId: 10,
        userId: 7,
        kind: AuditRecordKindEnum.REVISION,
        channel: AuditChannelEnum.MANAGER,
        status: AuditRecordStatusEnum.APPROVED,
        title: article.title,
        contentHash: computeContentHash(article),
        reviewUserId: 99,
        reviewRemark: '管理角色直接发布',
        aiStatus: AuditAiStatusEnum.DISABLED,
      });
      expect(record.finishTime).toBeInstanceOf(Date);
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        expect.objectContaining({ auditStatus: AuditStatusEnum.APPROVED, auditUserId: 99, auditTime: expect.any(Date), auditRemark: null }),
      );
    });
  });

  describe('attachArticleAuditState', () => {
    it('空列表：直接返回，不查询', async () => {
      await service.attachArticleAuditState([]);

      expect(auditRepo.find).not.toHaveBeenCalled();
    });

    it('回填待审核记录 id 与已下架文章的可重新上架标记（以最近一条通过记录的哈希为准）', async () => {
      const offlineApproved = articleRow({ id: 10, publishStatus: PublishStatusEnum.OFFLINE });
      const offlineChanged = articleRow({ id: 11, publishStatus: PublishStatusEnum.OFFLINE, content: '被改过的正文' });
      const publishedPending = articleRow({ id: 12, publishStatus: PublishStatusEnum.PUBLISHED });
      const draft = articleRow({ id: 13 });
      const list = [offlineApproved, offlineChanged, publishedPending, draft];
      auditRepo.find
        .mockResolvedValueOnce([{ id: 55, articleId: 12 }])
        .mockResolvedValueOnce([
          { id: 3, articleId: 10, contentHash: computeContentHash(offlineApproved) },
          { id: 1, articleId: 10, contentHash: 'older-hash' },
          { id: 2, articleId: 11, contentHash: computeContentHash(articleRow({ id: 11 })) },
        ]);

      await service.attachArticleAuditState(list as any);

      expect(auditRepo.find).toHaveBeenCalledTimes(2);
      expect(list[0]).toMatchObject({ pendingAuditId: null, canRepublish: true });
      expect(list[1]).toMatchObject({ pendingAuditId: null, canRepublish: false });
      expect(list[2]).toMatchObject({ pendingAuditId: 55, canRepublish: false });
      expect(list[3]).toMatchObject({ pendingAuditId: null, canRepublish: false });
    });
  });

  describe('backfillLegacyApproved', () => {
    // 存量回填的查询构建器：leftJoin 找出没有通过记录的已发布/已下架文章
    const makeBackfillChain = () => {
      const chain: Record<string, jest.Mock> = {};
      for (const step of ['leftJoin', 'select', 'where', 'andWhere', 'orderBy', 'limit']) {
        chain[step] = jest.fn().mockReturnValue(chain);
      }
      chain.getRawMany = jest.fn().mockResolvedValue([]);
      return chain;
    };
    let chain: ReturnType<typeof makeBackfillChain>;

    beforeEach(() => {
      chain = makeBackfillChain();
      articleRepo.createQueryBuilder.mockReturnValue(chain);
    });

    /** 事务内锁定读用的锁模式 */
    const lock = { mode: 'pessimistic_write' };
    /** 事务内加锁读到的存量文章行（带 delFlag） */
    const legacyArticle = (overrides: Record<string, any> = {}) => ({ ...articleRow({ publishStatus: PublishStatusEnum.PUBLISHED, ...overrides }), delFlag: '0' });

    it('给没有通过记录的已发布/已下架文章补一条存量迁入的已通过记录（不送 AI），重复执行不重复写', async () => {
      chain.getRawMany.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValue([]);
      manager.find.mockResolvedValueOnce([legacyArticle()]).mockResolvedValueOnce([]);

      await (service as any).backfillLegacyApproved();
      await (service as any).backfillLegacyApproved();

      // 文章行与通过记录都在事务内读：先按 id 升序锁候选文章行，再锁定读这些文章的通过记录
      expect(manager.find).toHaveBeenNthCalledWith(
        1,
        PostArticleEntity,
        expect.objectContaining({
          where: { id: In([10]), delFlag: '0', publishStatus: In([PublishStatusEnum.PUBLISHED, PublishStatusEnum.OFFLINE]) },
          order: { id: 'ASC' },
          lock,
        }),
      );
      expect(manager.find).toHaveBeenNthCalledWith(
        2,
        PostArticleAuditEntity,
        { where: { articleId: In([10]), status: AuditRecordStatusEnum.APPROVED }, select: ['articleId'], lock },
      );
      expect(articleRepo.find).not.toHaveBeenCalled();
      expect(manager.insert).toHaveBeenCalledTimes(1);
      expect(manager.insert.mock.calls[0][0]).toBe(PostArticleAuditEntity);
      const record = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(record).toMatchObject({
        articleId: 10,
        userId: 7,
        kind: AuditRecordKindEnum.FIRST,
        channel: AuditChannelEnum.LEGACY,
        status: AuditRecordStatusEnum.APPROVED,
        aiStatus: AuditAiStatusEnum.DISABLED,
        finishTime: expect.any(Date),
      });
      expect(record.contentHash).toBe(computeContentHash(articleRow()));
      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, { id: In([10]) }, { auditStatus: AuditStatusEnum.APPROVED });
      // 两次执行各查一次候选：第一次不足一批即结束，第二次查不到待回填文章（已有通过记录），不再写记录
      expect(chain.getRawMany).toHaveBeenCalledTimes(2);
    });

    it('多实例同时启动：候选查询命中，但加锁复核时别的实例已补过通过记录 → 跳过，不重复写', async () => {
      chain.getRawMany.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValue([]);
      manager.find.mockResolvedValueOnce([legacyArticle()]).mockResolvedValueOnce([{ articleId: 10 }]);

      await (service as any).backfillLegacyApproved();

      expect(manager.insert).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('一批里只给仍缺通过记录的文章补记录并更新审核状态', async () => {
      chain.getRawMany.mockResolvedValueOnce([{ id: 10 }, { id: 11 }]).mockResolvedValue([]);
      manager.find
        .mockResolvedValueOnce([legacyArticle(), legacyArticle({ id: 11, publishStatus: PublishStatusEnum.OFFLINE })])
        .mockResolvedValueOnce([{ articleId: 11 }]);

      await (service as any).backfillLegacyApproved();

      expect(manager.insert).toHaveBeenCalledTimes(1);
      expect((manager.insert.mock.calls[0][1] as Record<string, any>).articleId).toBe(10);
      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, { id: In([10]) }, { auditStatus: AuditStatusEnum.APPROVED });
    });

    it('候选查询后文章被删除或流转出已发布 / 已下架：加锁读不到，不再补', async () => {
      chain.getRawMany.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValue([]);
      manager.find.mockResolvedValueOnce([]);

      await (service as any).backfillLegacyApproved();

      expect(manager.find).toHaveBeenCalledTimes(1);
      expect(manager.insert).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('启动回填失败只记日志，不阻断服务启动', async () => {
      articleRepo.createQueryBuilder.mockImplementation(() => {
        throw new Error('db down');
      });

      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    });

    it('回填在后台执行：存量文章多、分多批跑时启动钩子不等待，跑完照常写入', async () => {
      // 候选查询挂起，模拟存量文章多、回填还没跑完
      let releaseCandidates: (rows: Array<{ id: number }>) => void = () => undefined;
      chain.getRawMany.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseCandidates = resolve;
          }),
      );
      manager.find.mockResolvedValueOnce([legacyArticle()]).mockResolvedValueOnce([]);
      const finished = new Promise<void>((resolve) => {
        auditRepo.manager.transaction.mockImplementation(async (cb: (m: unknown) => unknown) => {
          await cb(manager);
          resolve();
        });
      });

      // 回填还卡在候选查询上，启动钩子已经返回（服务不用等它跑完才开始监听）
      await service.onApplicationBootstrap();
      expect(auditRepo.manager.transaction).not.toHaveBeenCalled();

      releaseCandidates([{ id: 10 }]);
      await finished;
      expect(manager.insert).toHaveBeenCalledTimes(1);
    });
  });

  describe('findList（审核队列）', () => {
    const makeListChain = () => {
      const chain: Record<string, jest.Mock> = {};
      for (const step of ['select', 'leftJoin', 'addSelect', 'where', 'andWhere', 'skip', 'take', 'orderBy', 'addOrderBy']) {
        chain[step] = jest.fn().mockReturnValue(chain);
      }
      chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
      chain.getCount = jest.fn().mockResolvedValue(0);
      return chain;
    };
    let chain: ReturnType<typeof makeListChain>;

    const recordRow = (overrides: Record<string, any> = {}) => ({
      id: 1,
      articleId: 10,
      userId: 7,
      kind: AuditRecordKindEnum.FIRST,
      channel: AuditChannelEnum.MANUAL,
      status: AuditRecordStatusEnum.PENDING,
      title: '文章标题',
      desc: '简介',
      source: ArticleSourceEnum.ORIGINAL,
      contentHash: 'hash',
      aiStatus: AuditAiStatusEnum.DONE,
      riskLevel: '3',
      riskTags: '["spam"]',
      aiTruncated: '0',
      createTime: new Date('2026-12-01T10:00:00.000+08:00'),
      ...overrides,
    });

    beforeEach(() => {
      chain = makeListChain();
      auditRepo.createQueryBuilder.mockReturnValue(chain);
    });

    it('默认只看待审核：按来源过滤后拼 status=0，AI 风险降序、同级先提交先审', async () => {
      chain.getRawAndEntities.mockResolvedValue({
        raw: [{ author_nick_name: '作者甲', reviewer_nick_name: null, article_publish_status: '2', article_del_flag: '0' }],
        entities: [recordRow()],
      });
      chain.getCount.mockResolvedValue(1);

      const res = await service.findList({ pageNum: 1, pageSize: 10 } as any);

      expect(chain.where).toHaveBeenCalledWith('audit.channel = :channel', { channel: AuditChannelEnum.MANUAL });
      expect(chain.andWhere).toHaveBeenCalledWith('audit.status = :status', { status: AuditRecordStatusEnum.PENDING });
      expect(chain.orderBy).toHaveBeenCalledWith('audit.riskLevel', 'DESC');
      expect(chain.addOrderBy).toHaveBeenNthCalledWith(1, 'audit.createTime', 'ASC');
      expect(chain.addOrderBy).toHaveBeenNthCalledWith(2, 'audit.id', 'ASC');
      expect(chain.skip).toHaveBeenCalledWith(0);
      expect(chain.take).toHaveBeenCalledWith(10);
      expect(res.data.total).toBe(1);
      const list = res.data.list as Array<Record<string, any>>;
      expect(list[0]).toMatchObject({ id: 1, authorName: '作者甲', reviewerName: null, articlePublishStatus: PublishStatusEnum.PUBLISHED });
      // JSON 列统一解析成数组
      expect(list[0].riskTags).toEqual(['spam']);
      // 列表不取正文
      expect(list[0]).not.toHaveProperty('content');
      // 在线文章不做举报下架判定，标记恒为 false
      expect(list[0].takenDownByReport).toBe(false);
      expect(auditRepo.manager.query).not.toHaveBeenCalled();
    });

    it('回填「因举报下架」：只对当前未在线（待发布 / 已下架）的文章发判定，在线与已删的行恒为 false', async () => {
      chain.getRawAndEntities.mockResolvedValue({
        raw: [
          { article_publish_status: '1', article_del_flag: '0' },
          { article_publish_status: '3', article_del_flag: '0' },
          { article_publish_status: '2', article_del_flag: '0' },
          { article_publish_status: null, article_del_flag: '1' },
        ],
        entities: [recordRow({ id: 1, articleId: 10 }), recordRow({ id: 2, articleId: 11 }), recordRow({ id: 3, articleId: 12 }), recordRow({ id: 4, articleId: 13 })],
      });
      auditRepo.manager.query.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValueOnce([{ id: 11 }]);

      const res = await service.findList({ pageNum: 1, pageSize: 10 } as any);
      const list = res.data.list as Array<Record<string, any>>;

      // 一次 IN 批查替代逐行判定：达到阈值的待处理举报命中 10、成立下架的举报命中 11
      expect(auditRepo.manager.query).toHaveBeenNthCalledWith(1, expect.stringContaining('HAVING COUNT(DISTINCT reporter_id)'), ['post', [10, 11], '0', AUTO_OFFLINE_REPORTERS]);
      expect(auditRepo.manager.query).toHaveBeenNthCalledWith(2, expect.stringContaining('handle_action'), ['post', [10, 11], '1', 'unpublish']);
      expect(list.map((row) => row.takenDownByReport)).toEqual([true, true, false, false]);
      expect(list[3]).toMatchObject({ articlePublishStatus: null });
    });

    it('status=all：不拼状态条件，已办按提交时间倒序', async () => {
      await service.findList({ status: 'all', pageNum: 1, pageSize: 10 } as any);

      expect(chain.andWhere).not.toHaveBeenCalledWith('audit.status = :status', expect.anything());
      expect(chain.orderBy).toHaveBeenCalledWith('audit.createTime', 'DESC');
      expect(chain.addOrderBy).toHaveBeenCalledWith('audit.id', 'DESC');
    });

    it('筛选参数（类型 / 风险等级 / AI 状态 / 命中分类 / 标题 / 作者）各自进谓词', async () => {
      await service.findList({
        status: 'all',
        kind: AuditRecordKindEnum.REVISION,
        riskLevel: '2',
        aiStatus: AuditAiStatusEnum.FAILED,
        riskTag: 'spam',
        title: '标题',
        authorName: '甲',
        pageNum: 1,
        pageSize: 5,
      } as any);

      expect(chain.andWhere).toHaveBeenCalledWith('audit.kind = :kind', { kind: AuditRecordKindEnum.REVISION });
      expect(chain.andWhere).toHaveBeenCalledWith('audit.riskLevel = :riskLevel', { riskLevel: '2' });
      expect(chain.andWhere).toHaveBeenCalledWith('audit.aiStatus = :aiStatus', { aiStatus: AuditAiStatusEnum.FAILED });
      expect(chain.andWhere).toHaveBeenCalledWith('JSON_CONTAINS(audit.risk_tags, JSON_QUOTE(:riskTag))', { riskTag: 'spam' });
      expect(chain.andWhere).toHaveBeenCalledWith('audit.title LIKE :audit_title_kw', { audit_title_kw: '%标题%' });
      expect(chain.andWhere).toHaveBeenCalledWith('author.nickName LIKE :author_nickName_kw', { author_nickName_kw: '%甲%' });
      expect(chain.skip).toHaveBeenCalledWith(0);
      expect(chain.take).toHaveBeenCalledWith(5);
    });

    it("riskLevel='none'：按「尚未给出结论」筛（risk_level IS NULL）", async () => {
      await service.findList({ riskLevel: 'none' } as any);

      expect(chain.andWhere).toHaveBeenCalledWith('audit.riskLevel IS NULL');
    });

    it('文章已删除：不返回发布状态（文章已删为 null）', async () => {
      chain.getRawAndEntities.mockResolvedValue({
        raw: [{ author_nick_name: '作者甲', reviewer_nick_name: '审核乙', article_publish_status: '2', article_del_flag: '1' }],
        entities: [recordRow()],
      });

      const res = await service.findList({ pageNum: 1, pageSize: 10 } as any);

      expect((res.data.list as Array<Record<string, any>>)[0]).toMatchObject({ reviewerName: '审核乙', articlePublishStatus: null });
    });

    it('定时提交的队列行带冻结的定时时间（列清单是显式写的，漏了这一列行上就恒为 null）', async () => {
      const scheduled = new Date('2026-12-21T09:00:00.000+08:00');
      chain.getRawAndEntities.mockResolvedValue({
        raw: [{ article_publish_status: '1', article_del_flag: '0' }],
        entities: [recordRow({ scheduledPublishTime: scheduled })],
      });

      const res = await service.findList({ pageNum: 1, pageSize: 10 } as any);

      expect(chain.select.mock.calls[0][0]).toContain('audit.scheduledPublishTime');
      expect((res.data.list as Array<Record<string, any>>)[0].scheduledPublishTime).toBe(scheduled);
    });
  });

  describe('findDetail（审核详情）', () => {
    /** 记录全文 + 文章当前线上内容 + 同文章历史：默认是一条待审核记录、一篇重新提交后的待发布文章、无历史 */
    const setupDetail = (overrides: { record?: Record<string, any>; article?: Record<string, any> | null; history?: Record<string, any>[] } = {}) => {
      auditRepo.findOne.mockResolvedValue(
        auditRow({ id: 5, content: '正文 ![配图](/profile/upload/a.png)', reviewUserId: 99, reviewTime: new Date('2026-12-02T10:00:00.000+08:00'), ...overrides.record }),
      );
      // 未删除的文章行带 delFlag='0'（线上内容只对未删除文章返回）
      const article = overrides.article === undefined ? articleRow({ title: '旧标题', publishStatus: PublishStatusEnum.PENDING }) : overrides.article;
      articleRepo.findOne.mockResolvedValue(article ? { delFlag: '0', ...article } : null);
      auditRepo.find.mockResolvedValue(overrides.history ?? []);
      userRepo.find.mockResolvedValue([
        { userId: 7, nickName: '作者甲' },
        { userId: 99, nickName: '审核乙' },
      ]);
    };

    it('返回记录全文、线上内容、图片数与作者 / 审核人昵称；历史只取同文章的其它记录、最新在前', async () => {
      setupDetail({ history: [{ ...auditRow({ id: 3 }), content: '历史全文' }] });

      const res = await service.findDetail(5);

      expect(auditRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { articleId: 10, id: Not(5) }, order: { id: 'DESC' }, take: 20 }));
      expect(res.data.record).toMatchObject({
        id: 5,
        content: '正文 ![配图](/profile/upload/a.png)',
        authorName: '作者甲',
        reviewerName: '审核乙',
        articlePublishStatus: PublishStatusEnum.PENDING,
        imageCount: 1,
        takenDownByReport: false,
      });
      expect(res.data.live).toMatchObject({ title: '旧标题', publishStatus: PublishStatusEnum.PENDING });
      expect(res.data.history).toEqual([expect.objectContaining({ id: 3, reviewerName: null })]);
      expect(auditRepo.manager.query).toHaveBeenCalledTimes(2);
    });

    it('历史查询裁列：只取历史行要输出的列、不含正文（一次最多 20 条，不把 20 份全文读出来白丢）', async () => {
      setupDetail({ history: [{ ...auditRow({ id: 3 }), content: '历史正文不应被取出' }] });

      const res = await service.findDetail(5);

      const options = auditRepo.find.mock.calls[0][0] as { select: string[] };
      // 取的列与历史行输出的键一一对应：既不把正文等用不到的列读出来，也不会因漏列让输出字段变成 undefined
      const [historyRow] = res.data.history as Array<Record<string, unknown>>;
      const outputKeys = Object.keys(historyRow).filter((key) => key !== 'reviewerName');
      expect([...options.select].sort()).toEqual(outputKeys.sort());
      expect(options.select).not.toContain('content');
      expect(JSON.stringify(res.data.history)).not.toContain('历史正文不应被取出');
    });

    it('record.takenDownByReport：文章因举报下架（成立下架的举报）为 true', async () => {
      setupDetail();
      auditRepo.manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 10 }]);

      const res = await service.findDetail(5);

      expect(res.data.record.takenDownByReport).toBe(true);
    });

    it('record.takenDownByReport：文章在线时不发判定，恒为 false', async () => {
      setupDetail({ article: articleRow({ publishStatus: PublishStatusEnum.PUBLISHED }) });

      const res = await service.findDetail(5);

      expect(res.data.record.takenDownByReport).toBe(false);
      expect(auditRepo.manager.query).not.toHaveBeenCalled();
    });

    it('文章已删除：live 为 null，发布状态与举报下架标记都不再计算', async () => {
      setupDetail({ article: null });

      const res = await service.findDetail(5);

      expect(res.data.live).toBeNull();
      expect(res.data.record).toMatchObject({ articlePublishStatus: null, takenDownByReport: false });
      expect(auditRepo.manager.query).not.toHaveBeenCalled();
    });

    it('记录不存在：500', async () => {
      auditRepo.findOne.mockResolvedValue(null);

      await expect(service.findDetail(5)).rejects.toMatchObject({ code: 500, msg: '审核记录不存在' });
    });
  });

  describe('findMyLatest（作者视角最近一条提交）', () => {
    it('文章 ID 不合法：400', async () => {
      await expect(service.findMyLatest(0, author() as any)).rejects.toMatchObject({ code: 400, msg: '文章ID不合法' });
    });

    it('文章不存在：500', async () => {
      articleRepo.findOne.mockResolvedValue(null);

      await expect(service.findMyLatest(10, author() as any)).rejects.toMatchObject({ code: 500, msg: '文章不存在' });
    });

    it('非作者且非内容管理角色：403', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 10, userId: 99 });

      await expect(service.findMyLatest(10, author() as any)).rejects.toMatchObject({ code: 403, msg: '无权查看此文章的审核记录' });
    });

    it('作者本人：返回最近一条人工提交（不含管理直发与存量迁入）', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7 });
      auditRepo.findOne.mockResolvedValue(
        auditRow({
          id: 8,
          status: AuditRecordStatusEnum.REJECTED,
          reviewRemark: '不合规',
          reviewTime: new Date('2026-12-02T10:00:00.000+08:00'),
          createTime: new Date('2026-12-01T10:00:00.000+08:00'),
        }),
      );

      const res = await service.findMyLatest(10, author() as any);

      expect(auditRepo.findOne).toHaveBeenCalledWith({ where: { articleId: 10, channel: AuditChannelEnum.MANUAL }, order: { id: 'DESC' } });
      expect(res.data).toMatchObject({ id: 8, articleId: 10, status: AuditRecordStatusEnum.REJECTED, reviewRemark: '不合规', title: '新标题', subjectId: 3 });
    });

    it('编辑（内容管理角色）可查看他人文章的最近提交', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 10, userId: 99 });
      auditRepo.findOne.mockResolvedValue(null);

      const editor = author({ userId: 3, roles: ['editor'] });
      await expect(service.findMyLatest(10, editor as any)).resolves.toMatchObject({ data: null });
    });

    it('从未提交过审核：data 为 null', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7 });
      auditRepo.findOne.mockResolvedValue(null);

      const res = await service.findMyLatest(10, author() as any);

      expect(res.data).toBeNull();
    });

    it('驳回时只返回审核人确认「要求修改」的批注（忽略项与决策字段不下发作者）', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7 });
      auditRepo.findOne.mockResolvedValue(
        auditRow({
          status: AuditRecordStatusEnum.REJECTED,
          reviewRemark: null,
          reviewAnnotations: [
            { hitIndex: 0, decision: 'accept', tag: 'ad', label: '广告营销', excerpt: '原文片段', note: '请修改这句' },
            { hitIndex: 1, decision: 'ignore', tag: 'ad', label: '广告营销', excerpt: '另一片段', note: '内部忽略项' },
          ],
        }),
      );
      const res = await service.findMyLatest(10, author() as any);
      expect(res.data.feedbackAnnotations).toEqual([{ tag: 'ad', label: '广告营销', excerpt: '原文片段', note: '请修改这句' }]);
      expect(JSON.stringify(res.data)).not.toContain('内部忽略项');
    });

    it('通过 / 待审核时即使记录上有批注数据也不下发作者反馈', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 10, userId: 7 });
      const annotations = [{ hitIndex: 0, decision: 'accept', tag: 'ad', label: '广告营销', excerpt: '原文片段', note: '请修改这句' }];
      for (const status of [AuditRecordStatusEnum.APPROVED, AuditRecordStatusEnum.PENDING]) {
        auditRepo.findOne.mockResolvedValue(auditRow({ status, reviewAnnotations: annotations }));
        const res = await service.findMyLatest(10, author() as any);
        expect(res.data.feedbackAnnotations).toEqual([]);
      }
    });
  });

  describe('countPending / countDone（工作台待办源计数）', () => {
    it('待办只数作者提交走人工的待审核记录', async () => {
      auditRepo.count.mockResolvedValue(3);

      await expect(service.countPending()).resolves.toBe(3);
      expect(auditRepo.count).toHaveBeenCalledWith({
        where: { status: AuditRecordStatusEnum.PENDING, channel: AuditChannelEnum.MANUAL },
      });
    });

    it('已办数人工审核的通过与未通过，撤回与管理直发不计', async () => {
      auditRepo.count.mockResolvedValue(2);

      await expect(service.countDone()).resolves.toBe(2);
      expect(auditRepo.count).toHaveBeenCalledWith({
        where: { status: In([AuditRecordStatusEnum.APPROVED, AuditRecordStatusEnum.REJECTED]), channel: AuditChannelEnum.MANUAL },
      });
    });
  });
});
