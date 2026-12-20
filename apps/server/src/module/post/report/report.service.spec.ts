import { In } from 'typeorm';
import { PublishStatusEnum } from '@nest-article/shared';
import { PostReportService, AUTO_OFFLINE_REPORTERS, REPORT_TAKEDOWN_MESSAGES, findArticleReportTakedowns, isArticleTakenDownByReport } from './report.service';
import { PostReportEntity } from './entities/report.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { PostWorkbenchReadEntity } from '../workbench/entities/workbench-read.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';

/**
 * 举报服务核心路径：
 * - 提交：目标存在性/自查拦截、24h 频控、待处理唯一索引（INSERT IGNORE affectedRows=0）去重
 * - 文章多人举报达阈值时事务内自动下架（条件更新 + 通知作者）
 * - 处理：结论/动作与目标类型匹配、pending_flag 置 NULL 释放举报资格、乐观锁并发保护、定向通知
 * - 停用用户的事务后置会话清理、批量物理删除
 * 事务/查询构建器 mock 与 follow/notify spec 同款
 */
describe('PostReportService', () => {
  // 事务内 manager：各动作独立 mock，测试内按需覆写返回值
  const makeManager = () => ({
    findOne: jest.fn().mockResolvedValue(null),
    query: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    insert: jest.fn().mockResolvedValue({}),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    find: jest.fn().mockResolvedValue([]),
  });

  const reportRepo = {
    count: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    createQueryBuilder: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const articleRepo = { findOne: jest.fn(), find: jest.fn() };
  const userRepo = { findOne: jest.fn(), find: jest.fn(), manager: { transaction: jest.fn() } };
  const dictService = { findOneDataType: jest.fn() };
  const userService = { disableUserSessions: jest.fn() };
  const readRepo = { find: jest.fn().mockResolvedValue([]) };
  const redisService = { incr: jest.fn() };
  const restrictionService = { grantInTransaction: jest.fn().mockResolvedValue({ id: 1 }) };

  let manager: ReturnType<typeof makeManager>;
  let service: PostReportService;

  beforeEach(() => {
    jest.resetAllMocks();
    readRepo.find.mockResolvedValue([]);
    redisService.incr.mockResolvedValue(1);
    manager = makeManager();
    userRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    reportRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

    // 字典缓存默认命中：目标类型 post/user，理由 spam 均为启用项
    dictService.findOneDataType.mockImplementation((type: string) =>
      Promise.resolve({
        data:
          type === 'post_report_target'
            ? [
                { dictValue: 'post', status: '0' },
                { dictValue: 'user', status: '0' },
              ]
            : [{ dictValue: 'spam', status: '0' }],
      }),
    );

    service = new PostReportService(
      reportRepo as any,
      articleRepo as any,
      userRepo as any,
      readRepo as any,
      dictService as any,
      userService as any,
      redisService as any,
      restrictionService as any,
    );
  });

  const baseDto = { targetType: 'post' as any, targetId: 10, reasonType: 'spam' };

  // 举报目标只接受已发布文章：默认 mock 已发布，按用例覆写状态
  const publishedPost = (overrides: Record<string, any> = {}) => ({
    id: 10,
    userId: 2,
    title: '被举报文章',
    desc: '简介',
    publishStatus: PublishStatusEnum.PUBLISHED,
    ...overrides,
  });

  describe('create', () => {
    it('文章举报成功：先 Redis 原子占额再参数化 INSERT IGNORE 落库（含快照），返回 reported', async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost());
      redisService.incr.mockResolvedValue(1);
      // 第一次 INSERT，第二次是自动下架阈值统计（未达阈值）
      manager.query.mockResolvedValueOnce({ affectedRows: 1 }).mockResolvedValueOnce([{ cnt: '1' }]);

      const res = await service.create(baseDto, 7);

      expect(redisService.incr).toHaveBeenCalledWith('report:rate:7', 24 * 60 * 60 * 1000);
      expect(redisService.incr.mock.invocationCallOrder[0]).toBeLessThan(manager.query.mock.invocationCallOrder[0]);
      expect(manager.query.mock.calls[0][1]).toEqual(['post', 10, 7, 'spam', null, '被举报文章 · 简介']);
      expect(res.data).toEqual({ reported: true });
    });

    it('文章未发布（草稿/已下架）：按不存在拒绝，不进入频控与落库', async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost({ publishStatus: PublishStatusEnum.OFFLINE }));

      await expect(service.create(baseDto, 7)).rejects.toMatchObject({ msg: '举报的文章不存在或已下架' });
      expect(redisService.incr).not.toHaveBeenCalled();
    });

    it('已有待处理举报：affectedRows=0 抛业务异常（不同于关注幂等静默）', async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost());
      redisService.incr.mockResolvedValue(1);
      manager.query.mockResolvedValueOnce({ affectedRows: 0 });

      await expect(service.create(baseDto, 7)).rejects.toMatchObject({ msg: '该内容已有待处理的举报，请耐心等待处理结果' });
    });

    it('不能举报自己的文章', async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost({ userId: 7 }));

      await expect(service.create(baseDto, 7)).rejects.toMatchObject({ msg: '不能举报自己的文章' });
      expect(redisService.incr).not.toHaveBeenCalled();
      expect(userRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('不能举报自己（用户目标）', async () => {
      await expect(service.create({ targetType: 'user' as any, targetId: 7, reasonType: 'spam' }, 7)).rejects.toMatchObject({
        msg: '不能举报自己',
      });
      expect(redisService.incr).not.toHaveBeenCalled();
    });

    it('用户目标按 delFlag 过滤，已注销账号按不存在拒绝', async () => {
      userRepo.findOne.mockResolvedValue(null);

      await expect(service.create({ targetType: 'user' as any, targetId: 9, reasonType: 'spam' }, 7)).rejects.toMatchObject({
        msg: '举报的用户不存在',
      });
      expect(userRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 9, delFlag: '0' } }));
    });

    it('用户举报成功：昵称作为快照落库', async () => {
      userRepo.findOne.mockResolvedValue({ userId: 9, nickName: '用户B' });
      redisService.incr.mockResolvedValue(1);
      manager.query.mockResolvedValueOnce({ affectedRows: 1 });

      await service.create({ targetType: 'user' as any, targetId: 9, reasonType: 'spam' }, 7);

      expect(manager.query.mock.calls[0][1]).toEqual(['user', 9, 7, 'spam', null, '用户B']);
    });

    it('24 小时内跨目标举报超过上限（第 11 次）：Redis 原子频控拒绝，不进事务', async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost());
      redisService.incr.mockResolvedValue(11);

      await expect(service.create(baseDto, 7)).rejects.toMatchObject({ msg: '举报过于频繁，请 24 小时后再试' });
      expect(userRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('字典值非法：拒绝提交且不查目标', async () => {
      dictService.findOneDataType.mockResolvedValue({ data: [] });

      await expect(service.create(baseDto, 7)).rejects.toMatchObject({ msg: '举报目标类型无效' });
      expect(articleRepo.findOne).not.toHaveBeenCalled();
      expect(redisService.incr).not.toHaveBeenCalled();
    });

    it(`不同用户待处理举报达到 ${AUTO_OFFLINE_REPORTERS} 人：自动下架并定向通知作者`, async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost());
      redisService.incr.mockResolvedValue(1);
      manager.query.mockResolvedValueOnce({ affectedRows: 1 }).mockResolvedValueOnce([{ cnt: String(AUTO_OFFLINE_REPORTERS) }]);
      manager.findOne.mockResolvedValue({ id: 10, title: '争议文章', userId: 2 });

      await service.create(baseDto, 7);

      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED }, { publishStatus: PublishStatusEnum.OFFLINE });
      expect(manager.insert).toHaveBeenCalledTimes(1);
      expect((manager.insert.mock.calls[0][1] as { userId: number }).userId).toBe(2);
    });

    it('自动下架条件更新未命中（文章已非已发布）：不重复通知', async () => {
      articleRepo.findOne.mockResolvedValue(publishedPost());
      redisService.incr.mockResolvedValue(1);
      manager.query.mockResolvedValueOnce({ affectedRows: 1 }).mockResolvedValueOnce([{ cnt: String(AUTO_OFFLINE_REPORTERS) }]);
      manager.update.mockResolvedValueOnce({ affected: 0 });

      await service.create(baseDto, 7);

      expect(manager.insert).not.toHaveBeenCalled();
    });
  });

  describe('statusByTarget', () => {
    it('只看待处理举报：处置完成后按钮恢复可点', async () => {
      reportRepo.findOne.mockResolvedValue({ id: 1 });

      const res = await service.statusByTarget('post', 10, 7);

      expect(reportRepo.findOne).toHaveBeenCalledWith({
        where: { reporterId: 7, targetType: 'post', targetId: 10, status: '0' },
        select: ['id'],
      });
      expect(res.data).toEqual({ reported: true });
    });
  });

  describe('countPending', () => {
    it('待处理举报计数：只按 status=PENDING 查（工作台待办源，无 delFlag 过滤——物理删除口径）', async () => {
      reportRepo.count.mockResolvedValue(7);

      const count = await service.countPending();

      expect(reportRepo.count).toHaveBeenCalledWith({ where: { status: '0' } });
      expect(count).toBe(7);
    });
  });

  describe('findAdminList', () => {
    // 链式 qb：join/条件/分页自返回，末端取 raw 与总数
    const makeChain = () => {
      const chain: Record<string, jest.Mock> = {};
      for (const step of ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'skip', 'take', 'orderBy']) {
        chain[step] = jest.fn().mockReturnValue(chain);
      }
      chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
      chain.getCount = jest.fn().mockResolvedValue(0);
      return chain;
    };
    let chain: ReturnType<typeof makeChain>;

    beforeEach(() => {
      chain = makeChain();
      reportRepo.createQueryBuilder.mockReturnValue(chain);
    });

    it('raw 拼平举报人/处理人昵称，并按目标类型批查文章标题/用户昵称', async () => {
      const createTime = new Date('2026-11-26T10:00:00.000+08:00');
      chain.getRawAndEntities.mockResolvedValue({
        raw: [
          {
            report_id: 1,
            report_target_type: 'post',
            report_target_id: 10,
            report_target_snapshot: '文章A · 旧简介',
            report_reporter_id: 7,
            reporter_nick_name: '举报人甲',
            report_reason_type: 'spam',
            report_reason_content: null,
            report_status: '1',
            report_handle_action: 'unpublish',
            report_handle_remark: '核实成立',
            handler_nick_name: '管理员乙',
            report_handle_time: createTime,
            report_create_time: createTime,
          },
          {
            report_id: 2,
            report_target_type: 'user',
            report_target_id: 9,
            report_target_snapshot: '用户B',
            report_reporter_id: 7,
            reporter_nick_name: '举报人甲',
            report_reason_type: 'spam',
            report_reason_content: null,
            report_status: '0',
            report_handle_action: null,
            report_handle_remark: null,
            handler_nick_name: null,
            report_handle_time: null,
            report_create_time: createTime,
          },
        ],
      });
      chain.getCount.mockResolvedValue(2);
      articleRepo.find.mockResolvedValue([{ id: 10, title: '文章A' }]);
      userRepo.find.mockResolvedValue([{ userId: 9, nickName: '用户B' }]);

      const res = await service.findAdminList({ pageNum: 1, pageSize: 10 } as any, 1);
      const list = res.data.list as Array<Record<string, any>>;

      expect(res.data.total).toBe(2);
      expect(list[0]).toMatchObject({
        reporterName: '举报人甲',
        handlerName: '管理员乙',
        handleAction: 'unpublish',
        targetSnapshot: '文章A · 旧简介',
        targetTitle: '文章A',
        targetName: null,
      });
      expect(list[1]).toMatchObject({ targetSnapshot: '用户B', targetTitle: null, targetName: '用户B' });
      // 无已读标记：全行 isRead=false（工作台/管理页共用 30 号逐条已读回填，report_id=[1,2]）
      expect(readRepo.find).toHaveBeenCalledWith({ where: { userId: 1, source: 'report', sourceId: In([1, 2]) }, select: ['sourceId'] });
      expect(list.map((item: { isRead: boolean }) => item.isRead)).toEqual([false, false]);
    });

    it('已读标记命中：对应行 isRead=true', async () => {
      chain.getRawAndEntities.mockResolvedValue({
        raw: [
          { report_id: 1, report_status: '0', report_target_type: 'post', report_target_id: 10, report_reporter_id: 7 },
        ],
        entities: [],
      });
      articleRepo.find.mockResolvedValue([]);
      userRepo.find.mockResolvedValue([]);
      readRepo.find.mockResolvedValue([{ sourceId: 1 }]);

      const res = await service.findAdminList({ pageNum: 1, pageSize: 10 } as any, 1);

      expect((res.data.list as Array<{ isRead: boolean }>)[0].isRead).toBe(true);
    });
  });

  describe('handle', () => {
    const pendingReport = { id: 1, status: '0', targetType: 'post', targetId: 10, reporterId: 7 };

    it('成立 + 下架文章：同事务落结论与处置，pending_flag 置 NULL，通知举报人与作者', async () => {
      manager.findOne.mockResolvedValueOnce(pendingReport).mockResolvedValueOnce({ id: 10, title: '争议文章', userId: 2, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED });

      await service.handle(1, { status: '1', handleAction: 'unpublish', handleRemark: '核实成立' } as any, 99);

      // 条件更新：未删除且仍在架才真正下架（幂等，已下架/已删除不重复动作）
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED },
        { publishStatus: PublishStatusEnum.OFFLINE },
      );
      const reportUpdate = manager.update.mock.calls.find((call) => call[0] === PostReportEntity);
      expect(reportUpdate?.[2]).toMatchObject({
        status: '1',
        handleAction: 'unpublish',
        handlerId: 99,
        pendingFlag: null,
      });
      // 举报人结果通知 + 作者下架通知
      expect(manager.insert).toHaveBeenCalledTimes(2);
      expect((manager.insert.mock.calls[0][1] as { userId: number }).userId).toBe(7);
      expect((manager.insert.mock.calls[1][1] as { userId: number }).userId).toBe(2);
    });

    it('下架条件更新未命中（文章已下架/已删除）：不重复动作，也不通知作者', async () => {
      manager.findOne.mockResolvedValueOnce(pendingReport).mockResolvedValueOnce({ id: 10, title: '争议文章', userId: 2, delFlag: '0', publishStatus: PublishStatusEnum.OFFLINE });
      manager.update.mockResolvedValueOnce({ affected: 0 });

      await service.handle(1, { status: '1', handleAction: 'unpublish' } as any, 99);

      // 只发举报人结果通知
      expect(manager.insert).toHaveBeenCalledTimes(1);
      expect((manager.insert.mock.calls[0][1] as { userId: number }).userId).toBe(7);
    });

    it('驳回：强制清空处置动作（请求体带动作也不执行）', async () => {
      manager.findOne.mockResolvedValueOnce(pendingReport).mockResolvedValueOnce({ id: 10, title: '争议文章', userId: 2, delFlag: '0', publishStatus: PublishStatusEnum.OFFLINE });

      await service.handle(1, { status: '2', handleAction: 'unpublish' } as any, 99);

      expect(manager.update).not.toHaveBeenCalledWith(PostArticleEntity, expect.anything(), expect.anything());
      const reportUpdate = manager.update.mock.calls.find((call) => call[0] === PostReportEntity);
      expect(reportUpdate?.[2]).toMatchObject({ status: '2', handleAction: null });
      expect(manager.insert).toHaveBeenCalledTimes(1);
      // 驳回不明说「未成立」（B 站口径）：口径改为承诺持续关注，避免打击后续举报意愿
      const noticeContent = String(manager.insert.mock.calls[0][1]?.noticeContent);
      expect(noticeContent).toContain('我们会重点持续关注该内容');
      expect(noticeContent).not.toContain('未成立');
    });

    it('处置动作与目标类型不匹配：抛异常，结论不落库', async () => {
      manager.findOne.mockResolvedValueOnce(pendingReport).mockResolvedValueOnce({ id: 10, title: '争议文章', userId: 2 });

      await expect(service.handle(1, { status: '1', handleAction: 'disableUser' } as any, 99)).rejects.toMatchObject({
        msg: '停用动作仅适用于用户举报',
      });
      expect(manager.update).not.toHaveBeenCalledWith(PostReportEntity, expect.anything(), expect.anything());
    });

    it('并发处理（条件更新 affected=0）：后到者报错', async () => {
      manager.findOne.mockResolvedValueOnce(pendingReport);
      // 无处置动作时不更新文章，第一次 update 即结论条件更新
      manager.update.mockResolvedValueOnce({ affected: 0 });

      await expect(service.handle(1, { status: '1' } as any, 99)).rejects.toMatchObject({ msg: '该举报已处理，请勿重复操作' });
    });

    it('停用用户：拒绝系统内置账号', async () => {
      // 用户目标会查两次：先取通知文案摘要，再取停用前校验
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '运营号', userType: '00' })
        .mockResolvedValueOnce({ userId: 9, userType: '00' });

      await expect(service.handle(1, { status: '1', handleAction: 'disableUser' } as any, 99)).rejects.toMatchObject({
        msg: '系统角色不可停用',
      });
    });

    it('停用用户成功：写入停用原因/时间，事务后踢掉目标全部在线会话', async () => {
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户', userType: '10' })
        .mockResolvedValueOnce({ userId: 9, userType: '10' });

      await service.handle(1, { status: '1', handleAction: 'disableUser', stopReason: '发布违规内容' } as any, 99);

      // 停用原因/时间随状态落库：登录拦截提示用（停用者收不到站内信）
      expect(manager.update).toHaveBeenCalledWith(
        UserEntity,
        { userId: 9 },
        expect.objectContaining({ status: '1', stopReason: '发布违规内容', stopTime: expect.any(Date) }),
      );
      // 会话处置走 disableUserSessions：改写快照为停用态 + 删键，删键失败时 validate 按快照 status 拒绝
      expect(userService.disableUserSessions).toHaveBeenCalledWith([9]);
    });

    it('停用用户未填原因：落到默认文案', async () => {
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户', userType: '10' })
        .mockResolvedValueOnce({ userId: 9, userType: '10' });

      await service.handle(1, { status: '1', handleAction: 'disableUser' } as any, 99);

      expect(manager.update).toHaveBeenCalledWith(
        UserEntity,
        { userId: 9 },
        expect.objectContaining({ stopReason: '举报核实成立，内容违规' }),
      );
    });

    it('用户举报成立 + 禁评：同一事务调用处罚服务（来源 report + 举报单id），原因与时长原样传入，反馈通知写清处置', async () => {
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户' });

      await service.handle(
        1,
        {
          status: '1',
          handleAction: 'commentBan',
          restrictionDuration: '7d',
          restrictionReason: '在评论区多次人身攻击他人',
          handleRemark: '核实截图属实',
        } as any,
        99,
      );

      expect(restrictionService.grantInTransaction).toHaveBeenCalledWith(
        manager,
        {
          userId: 9,
          type: 'comment',
          duration: '7d',
          endTime: undefined,
          reason: '在评论区多次人身攻击他人',
        },
        99,
        { source: 'report', sourceId: 1 },
      );
      const reportUpdate = manager.update.mock.calls.find((call) => call[0] === PostReportEntity);
      expect(reportUpdate?.[2]).toMatchObject({ status: '1', handleAction: 'commentBan', handlerId: 99 });
      const reporterNotice = manager.insert.mock.calls[0][1];
      expect(reporterNotice.userId).toBe(7);
      expect(reporterNotice.noticeContent).toContain('该用户已被禁评');
      expect(userService.disableUserSessions).not.toHaveBeenCalled();
    });

    it('用户举报成立 + 禁言：传 mute 类型与自定义截止时间；给举报人的反馈写“已被禁言”', async () => {
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户' });
      const customEnd = '2027-01-01T00:00:00.000Z';

      await service.handle(
        1,
        {
          status: '1',
          handleAction: 'muteUser',
          restrictionDuration: 'custom',
          restrictionEndTime: customEnd,
          restrictionReason: '多次发布违规广告，屡劝不改',
        } as any,
        99,
      );

      expect(restrictionService.grantInTransaction).toHaveBeenCalledWith(
        manager,
        {
          userId: 9,
          type: 'mute',
          duration: 'custom',
          endTime: customEnd,
          reason: '多次发布违规广告，屡劝不改',
        },
        99,
        { source: 'report', sourceId: 1 },
      );
      expect(manager.insert.mock.calls[0][1].noticeContent).toContain('该用户已被禁言');
    });

    it('禁评/禁言缺少对用户展示的原因或时长：拒绝处理，结论与处罚都不落库（通知必须写明原因）', async () => {
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户' });
      await expect(service.handle(1, { status: '1', handleAction: 'commentBan', restrictionDuration: '7d', restrictionReason: '  ' } as any, 99)).rejects.toMatchObject({
        code: 400,
        msg: '请填写对用户展示的处罚原因，通知中会明确写明',
      });
      expect(restrictionService.grantInTransaction).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();

      manager.findOne.mockReset();
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户' });
      await expect(
        service.handle(1, { status: '1', handleAction: 'muteUser', restrictionReason: '多次发布违规广告' } as any, 99),
      ).rejects.toMatchObject({ code: 400, msg: '请选择处罚时长' });
      expect(restrictionService.grantInTransaction).not.toHaveBeenCalled();
    });

    it('禁评/禁言不能用于文章举报：拒绝且不处罚', async () => {
      manager.findOne
        .mockResolvedValueOnce(pendingReport)
        .mockResolvedValueOnce({ id: 10, title: '争议文章', userId: 2, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED });
      await expect(
        service.handle(1, { status: '1', handleAction: 'muteUser', restrictionDuration: '7d', restrictionReason: '违规' } as any, 99),
      ).rejects.toMatchObject({ code: 400, msg: '禁评/禁言动作仅适用于用户举报' });
      expect(restrictionService.grantInTransaction).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalledWith(PostReportEntity, expect.anything(), expect.anything());
    });

    it('驳回时即使带了处罚字段也强制不执行处罚', async () => {
      manager.findOne
        .mockResolvedValueOnce({ ...pendingReport, targetType: 'user', targetId: 9 })
        .mockResolvedValueOnce({ userId: 9, nickName: '违规用户' });
      await service.handle(
        1,
        { status: '2', handleAction: 'muteUser', restrictionDuration: '7d', restrictionReason: '不应生效' } as any,
        99,
      );
      expect(restrictionService.grantInTransaction).not.toHaveBeenCalled();
      const reportUpdate = manager.update.mock.calls.find((call) => call[0] === PostReportEntity);
      expect(reportUpdate?.[2]).toMatchObject({ status: '2', handleAction: null });
    });
  });

  describe('removeByIds', () => {
    it('物理删除命中的举报记录，并同事务清理对应的工作台已读行', async () => {
      manager.find.mockResolvedValue([{ id: 1 }, { id: 2 }]);

      await service.removeByIds([1, 2]);

      expect(manager.delete).toHaveBeenCalledWith(PostReportEntity, { id: In([1, 2]) });
      expect(manager.delete).toHaveBeenCalledWith(PostWorkbenchReadEntity, { source: 'report', sourceId: In([1, 2]) });
    });

    it('无命中记录：直接返回，不发删除', async () => {
      manager.find.mockResolvedValue([]);

      await service.removeByIds([999]);

      expect(manager.delete).not.toHaveBeenCalled();
    });
  });

  /**
   * 举报下架判定（文章更新与人工审核共用的唯一口径）：
   * 成立且处置为下架的举报 → upheld；不同用户待处理举报达自动下架阈值 → threshold；两者都命中按 upheld 记
   */
  describe('findArticleReportTakedowns / isArticleTakenDownByReport', () => {
    const runner = { query: jest.fn().mockResolvedValue([]) };

    beforeEach(() => {
      runner.query.mockReset().mockResolvedValue([]);
    });

    it('空列表：直接返回空 Map，不查库', async () => {
      const reasons = await findArticleReportTakedowns(runner, []);

      expect(reasons.size).toBe(0);
      expect(runner.query).not.toHaveBeenCalled();
    });

    it('按文章 id 去重后各查一次：先查达到阈值的待处理举报，再查成立下架的举报', async () => {
      await findArticleReportTakedowns(runner, [10, 10, 11]);

      expect(runner.query).toHaveBeenNthCalledWith(
        1,
        'SELECT target_id AS id FROM post_report WHERE target_type = ? AND target_id IN (?) AND status = ? GROUP BY target_id HAVING COUNT(DISTINCT reporter_id) >= ?',
        ['post', [10, 11], '0', AUTO_OFFLINE_REPORTERS],
      );
      expect(runner.query).toHaveBeenNthCalledWith(
        2,
        'SELECT DISTINCT target_id AS id FROM post_report WHERE target_type = ? AND target_id IN (?) AND status = ? AND handle_action = ?',
        ['post', [10, 11], '1', 'unpublish'],
      );
    });

    it('两种原因分别标记，同时命中按 upheld 记；driver 返回字符串 id 时也归一为数字', async () => {
      runner.query.mockResolvedValueOnce([{ id: 11 }, { id: '10' }]).mockResolvedValueOnce([{ id: 10 }, { id: 12 }]);

      const reasons = await findArticleReportTakedowns(runner, [10, 11, 12]);

      expect([...reasons]).toEqual([
        [11, 'threshold'],
        [10, 'upheld'],
        [12, 'upheld'],
      ]);
      expect(REPORT_TAKEDOWN_MESSAGES[reasons.get(10)]).toContain('申诉');
      expect(REPORT_TAKEDOWN_MESSAGES[reasons.get(11)]).toContain('待复核');
    });

    it('没有命中的举报：文章不在返回里（不受限）', async () => {
      const reasons = await findArticleReportTakedowns(runner, [10]);

      expect(reasons.has(10)).toBe(false);
    });

    it('单篇判定：阈值原因同样算因举报下架，非正值 id 不查库直接 false', async () => {
      runner.query.mockResolvedValueOnce([{ id: 10 }]).mockResolvedValueOnce([]);
      await expect(isArticleTakenDownByReport(runner, 10)).resolves.toBe(true);

      runner.query.mockClear();
      await expect(isArticleTakenDownByReport(runner, 0)).resolves.toBe(false);
      expect(runner.query).not.toHaveBeenCalled();
    });
  });
});
