import { In } from 'typeorm';
import { WorkbenchService } from './workbench.service';

/**
 * 工作台服务核心路径：
 * - findTodos（首页唯一消费方）：待办/已办双 tab、来源筛选∩权限、时间范围进同一谓词、排序固定倒序、
 *   total 对 UNION 子查询 COUNT 与列表同口径、tabs 徽标为有权源全局计数、昵称与已读状态批查回填；
 *   待处理口径归各业务服务自管（countPending/countDone mock 档位）
 * - 待办源：举报 / 反馈 / 文章审核；审核来源只统计作者提交走人工的记录（channel='0' 固定条件），
 *   摘要取快照标题、提交人 user_id、办结时间 finish_time
 * - markRead：逐条已读标记（唯一索引 INSERT IGNORE 幂等，重复标记静默）
 * - summary：首页改版后前端已不消费（tab 徽标由 todos 响应捎回），保留给二期侧栏角标——回归口径：通配感知过滤
 */
describe('WorkbenchService', () => {
  const reportService = { countPending: jest.fn(), countDone: jest.fn() };
  const feedbackService = { countPending: jest.fn(), countDone: jest.fn() };
  const auditService = { countPending: jest.fn(), countDone: jest.fn() };
  const userRepo = { find: jest.fn(), manager: { query: jest.fn() } };
  const readRepo = { find: jest.fn() };

  let service: WorkbenchService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new WorkbenchService(reportService as any, feedbackService as any, auditService as any, userRepo as any, readRepo as any);
    // 默认无已读标记（全未读）
    readRepo.find.mockResolvedValue([]);
    // 各待办源计数默认 0，用例内按需覆写
    auditService.countPending.mockResolvedValue(0);
    reportService.countPending.mockResolvedValue(0);
    feedbackService.countPending.mockResolvedValue(0);
    reportService.countDone.mockResolvedValue(0);
    feedbackService.countDone.mockResolvedValue(0);
    auditService.countDone.mockResolvedValue(0);
  });

  describe('findTodos', () => {
    it('默认待办：有权源（举报 / 反馈 / 审核）UNION status=0，total 走 UNION 子查询 COUNT，昵称 IN 批查回填', async () => {
      userRepo.manager.query
        .mockResolvedValueOnce([{ cnt: 3 }])
        .mockResolvedValueOnce([
          { source: 'report', id: 9, summary: '《x》文章含广告', submitter_id: 7, submit_time: new Date('2026-11-28T10:00:00.000Z'), finish_time: null },
          { source: 'feedback', id: 5, summary: '希望增加夜间模式', submitter_id: 8, submit_time: new Date('2026-11-28T09:00:00.000Z'), finish_time: null },
          { source: 'feedback', id: 4, summary: '保存文章时报错', submitter_id: 7, submit_time: new Date('2026-11-27T09:00:00.000Z'), finish_time: null },
        ]);
      reportService.countPending.mockResolvedValue(2);
      feedbackService.countPending.mockResolvedValue(1);
      reportService.countDone.mockResolvedValue(4);
      feedbackService.countDone.mockResolvedValue(5);
      auditService.countDone.mockResolvedValue(1);
      userRepo.find.mockResolvedValue([
        { userId: 7, nickName: '张三' },
        { userId: 8, nickName: '李四' },
      ]);

      const res = await service.findTodos({ pageNum: 1, pageSize: 10 } as any, { permissions: ['*:*:*'] } as any);

      const [countSql, countParams] = userRepo.manager.query.mock.calls[0];
      expect(countSql).toContain('SELECT COUNT(*)');
      expect(countSql).toContain('UNION ALL');
      // 三个有权源各一个 pending status 参数 + 审核源的固定条件 channel 参数
      expect(countParams).toEqual(['0', '0', '0', '0']);
      const [listSql, listParams] = userRepo.manager.query.mock.calls[1];
      expect(listSql).toContain('FROM post_report');
      // 举报摘要：快照优先，无快照用举报理由内容兜底
      expect(listSql).toContain("COALESCE(NULLIF(target_snapshot, ''), reason_content)");
      expect(listSql).toContain('FROM post_feedback');
      // 审核来源：固定条件 channel=0 追加在 status 条件之后，摘要 title、提交人 user_id、办结时间 finish_time
      expect(listSql).toContain('SELECT \'audit\' AS source, id, title AS summary, user_id AS submitter_id, create_time AS submit_time, finish_time AS finish_time FROM post_article_audit WHERE status = ? AND channel = ?');
      expect(listSql).toContain('ORDER BY submit_time DESC, id DESC');
      expect(listParams).toEqual(['0', '0', '0', '0', 0, 10]);
      expect(res.data.total).toBe(3);
      expect(res.data.tabs).toEqual({ pending: 3, done: 10 });
      expect(res.data.list[0]).toMatchObject({ source: 'report', submitterName: '张三', finishTime: null });
      expect(userRepo.find).toHaveBeenCalledWith({ where: { userId: In([7, 8]) }, select: ['userId', 'nickName'] });
    });

    it('已读状态回填：命中标记的行 isRead=true，其余 false；按源分组两段 IN 合并一次查询', async () => {
      userRepo.manager.query
        .mockResolvedValueOnce([{ cnt: 2 }])
        .mockResolvedValueOnce([
          { source: 'report', id: 9, summary: '《x》', submitter_id: 7, submit_time: new Date('2026-11-28T10:00:00.000Z'), finish_time: null },
          { source: 'feedback', id: 5, summary: '希望增加夜间模式', submitter_id: 8, submit_time: new Date('2026-11-28T09:00:00.000Z'), finish_time: null },
        ]);
      readRepo.find.mockResolvedValue([{ source: 'report', sourceId: 9 }]);
      userRepo.find.mockResolvedValue([
        { userId: 7, nickName: '张三' },
        { userId: 8, nickName: '李四' },
      ]);
      reportService.countPending.mockResolvedValue(2);

      const res = await service.findTodos({ pageNum: 1, pageSize: 10 } as any, { permissions: ['*:*:*'], userId: 1 } as any);

      // 混合源按源过滤后分次调共享 helper（attachWorkbenchReadState，两段单源 IN）
      expect(readRepo.find).toHaveBeenCalledTimes(2);
      expect(readRepo.find).toHaveBeenNthCalledWith(1, { where: { userId: 1, source: 'report', sourceId: In([9]) }, select: ['sourceId'] });
      expect(readRepo.find).toHaveBeenNthCalledWith(2, { where: { userId: 1, source: 'feedback', sourceId: In([5]) }, select: ['sourceId'] });
      expect(res.data.list.map((item: { isRead: boolean }) => item.isRead)).toEqual([true, false]);
    });

    describe('markRead', () => {
      const adminUser = { userId: 1, permissions: ['*:*:*'] } as any;
      const reportAdmin = { userId: 2, permissions: ['post:report:list'] } as any;
      const auditAdmin = { userId: 4, permissions: ['post:article:audit'] } as any;
      const memberUser = { userId: 3, permissions: ['post:article:add'] } as any;

      it('有权且记录存在：INSERT IGNORE 参数化落库（唯一索引兜底幂等），返回成功信封', async () => {
        userRepo.manager.query.mockResolvedValueOnce([{ id: 9 }]).mockResolvedValueOnce({});

        const res = await service.markRead({ source: 'report', id: 9 } as any, reportAdmin);

        expect(userRepo.manager.query).toHaveBeenNthCalledWith(1, 'SELECT id FROM post_report WHERE id = ? LIMIT 1', [9]);
        expect(userRepo.manager.query).toHaveBeenNthCalledWith(
          2,
          'INSERT IGNORE INTO post_workbench_read (user_id, source, source_id) VALUES (?, ?, ?)',
          [2, 'report', 9],
        );
        expect(res.code).toBe(200);
      });

      it('超管通配（*:*:*）且记录存在：放行重复标记静默', async () => {
        userRepo.manager.query.mockResolvedValueOnce([{ id: 5 }]).mockResolvedValueOnce({});

        const res = await service.markRead({ source: 'feedback', id: 5 } as any, adminUser);

        expect(userRepo.manager.query).toHaveBeenNthCalledWith(1, 'SELECT id FROM post_feedback WHERE id = ? LIMIT 1', [5]);
        expect(userRepo.manager.query).toHaveBeenNthCalledWith(
          2,
          'INSERT IGNORE INTO post_workbench_read (user_id, source, source_id) VALUES (?, ?, ?)',
          [1, 'feedback', 5],
        );
        expect(res.code).toBe(200);
      });

      it('审核来源：按 post:article:audit 权限校验，存在性查 post_article_audit', async () => {
        userRepo.manager.query.mockResolvedValueOnce([{ id: 7 }]).mockResolvedValueOnce({});

        const res = await service.markRead({ source: 'audit', id: 7 } as any, auditAdmin);

        expect(userRepo.manager.query).toHaveBeenNthCalledWith(1, 'SELECT id FROM post_article_audit WHERE id = ? LIMIT 1', [7]);
        expect(userRepo.manager.query).toHaveBeenNthCalledWith(
          2,
          'INSERT IGNORE INTO post_workbench_read (user_id, source, source_id) VALUES (?, ?, ?)',
          [4, 'audit', 7],
        );
        expect(res.code).toBe(200);
      });

      it('无该待办源权限：返回 403 且不查表不写入', async () => {
        await expect(service.markRead({ source: 'feedback', id: 5 } as any, reportAdmin)).rejects.toMatchObject({
          code: 403,
          msg: '无权操作该待办源',
        });
        await expect(service.markRead({ source: 'report', id: 9 } as any, memberUser)).rejects.toMatchObject({
          code: 403,
          msg: '无权操作该待办源',
        });
        await expect(service.markRead({ source: 'audit', id: 7 } as any, reportAdmin)).rejects.toMatchObject({
          code: 403,
          msg: '无权操作该待办源',
        });
        expect(userRepo.manager.query).not.toHaveBeenCalled();
      });

      it('源记录不存在：返回 404 且不写入已读行', async () => {
        userRepo.manager.query.mockResolvedValueOnce([]);

        await expect(service.markRead({ source: 'report', id: 9999 } as any, adminUser)).rejects.toMatchObject({
          code: 404,
          msg: '待办记录不存在',
        });
        expect(userRepo.manager.query).toHaveBeenCalledTimes(1);
      });

      it('非法待办源：直接返回 400 不查库', async () => {
        await expect(service.markRead({ source: 'unknown', id: 1 } as any, adminUser)).rejects.toMatchObject({
          code: 400,
          msg: '待办源无效',
        });
        expect(userRepo.manager.query).not.toHaveBeenCalled();
      });
    });

    it('已办 tab：分支换 status IN 终态条件，办结时间列随行返回', async () => {
      userRepo.manager.query
        .mockResolvedValueOnce([{ cnt: 1 }])
        .mockResolvedValueOnce([
          {
            source: 'report',
            id: 3,
            summary: '《x》',
            submitter_id: 7,
            submit_time: new Date('2026-11-27T09:00:00.000Z'),
            finish_time: new Date('2026-11-27T11:00:00.000Z'),
          },
        ]);
      reportService.countDone.mockResolvedValue(1);
      userRepo.find.mockResolvedValue([{ userId: 7, nickName: '张三' }]);

      const res = await service.findTodos({ pageNum: 1, pageSize: 10, tab: 'done' } as any, { permissions: ['*:*:*'] } as any);

      const [countSql, countParams] = userRepo.manager.query.mock.calls[0];
      expect(countSql).toContain('status IN (?, ?)');
      // 三个来源各两个终态参数 + 审核源的固定条件 channel 参数
      expect(countParams).toEqual(['1', '2', '1', '2', '1', '2', '0']);
      expect(res.data.list[0]).toMatchObject({ source: 'report', finishTime: expect.anything(), submitterName: '张三' });
      expect(res.data.tabs).toEqual({ pending: 0, done: 1 });
    });

    it('来源筛选：只拼举报分支，其它源计数不进分支但 tab 徽标仍为有权源全局', async () => {
      userRepo.manager.query.mockResolvedValueOnce([{ cnt: 1 }]).mockResolvedValueOnce([]);
      reportService.countPending.mockResolvedValue(1);
      feedbackService.countPending.mockResolvedValue(2);
      auditService.countPending.mockResolvedValue(3);
      reportService.countDone.mockResolvedValue(3);
      feedbackService.countDone.mockResolvedValue(4);
      auditService.countDone.mockResolvedValue(5);

      const res = await service.findTodos({ pageNum: 1, pageSize: 10, source: 'report' } as any, { permissions: ['*:*:*'] } as any);

      const [countSql] = userRepo.manager.query.mock.calls[0];
      expect(countSql).toContain('FROM post_report');
      expect(countSql).not.toContain('FROM post_feedback');
      expect(countSql).not.toContain('FROM post_article_audit');
      expect(res.data.tabs).toEqual({ pending: 6, done: 12 });
    });

    it('audit 来源待办：status=0 且 channel=0（管理直发 / 存量迁入不进待办），摘要取标题', async () => {
      userRepo.manager.query.mockResolvedValueOnce([{ cnt: 1 }]).mockResolvedValueOnce([
        { source: 'audit', id: 7, summary: '待审文章', submitter_id: 7, submit_time: new Date('2026-12-01T10:00:00.000Z'), finish_time: null },
      ]);
      auditService.countPending.mockResolvedValue(1);
      auditService.countDone.mockResolvedValue(4);
      userRepo.find.mockResolvedValue([{ userId: 7, nickName: '作者甲' }]);

      const res = await service.findTodos({ pageNum: 1, pageSize: 10, source: 'audit' } as any, auditAdminFixture());

      const [countSql, countParams] = userRepo.manager.query.mock.calls[0];
      expect(countSql).toContain('FROM post_article_audit');
      expect(countSql).toContain('WHERE status = ? AND channel = ?');
      expect(countParams).toEqual(['0', '0']);
      expect(res.data.total).toBe(1);
      expect(res.data.list[0]).toMatchObject({ source: 'audit', id: 7, summary: '待审文章', submitterName: '作者甲', finishTime: null });
      // tabs 徽标为有权源全局计数（只有审核权限 → 只算审核源）
      expect(res.data.tabs).toEqual({ pending: 1, done: 4 });
    });

    it('audit 来源已办：status IN (1,2) 仍限定 channel=0', async () => {
      userRepo.manager.query.mockResolvedValueOnce([{ cnt: 0 }]).mockResolvedValueOnce([]);

      await service.findTodos({ pageNum: 1, pageSize: 10, source: 'audit', tab: 'done' } as any, auditAdminFixture());

      const [countSql, countParams] = userRepo.manager.query.mock.calls[0];
      expect(countSql).toContain('FROM post_article_audit');
      expect(countSql).toContain('status IN (?, ?) AND channel = ?');
      expect(countParams).toEqual(['1', '2', '0']);
    });

    it('时间范围筛选：分支补 BETWEEN，时间参数进谓词；排序固定倒序', async () => {
      userRepo.manager.query.mockResolvedValueOnce([{ cnt: 0 }]).mockResolvedValueOnce([]);

      await service.findTodos(
        { pageNum: 1, pageSize: 10, params: { beginTime: '2026-11-01', endTime: '2026-11-28' } } as any,
        { permissions: ['*:*:*'] } as any,
      );

      const [countSql, countParams] = userRepo.manager.query.mock.calls[0];
      expect(countSql).toContain('BETWEEN ? AND ?');
      // 三个分支各：1 个 status 参数 + 2 个时间范围参数，审核源另加 1 个固定条件参数
      expect(countParams).toEqual([
        '0',
        '2026-11-01',
        '2026-11-28',
        '0',
        '2026-11-01',
        '2026-11-28',
        '0',
        '0',
        '2026-11-01',
        '2026-11-28',
      ]);
      const [listSql] = userRepo.manager.query.mock.calls[1];
      expect(listSql).toContain('ORDER BY submit_time DESC, id DESC');
    });

    it('无权限：空 list/total/tabs，不执行 UNION 查询也不调各源计数', async () => {
      const res = await service.findTodos({ pageNum: 1, pageSize: 10 } as any, { permissions: ['system:user:list'] } as any);

      expect(userRepo.manager.query).not.toHaveBeenCalled();
      expect(reportService.countPending).not.toHaveBeenCalled();
      expect(feedbackService.countPending).not.toHaveBeenCalled();
      expect(auditService.countPending).not.toHaveBeenCalled();
      expect(res.data).toEqual({ list: [], total: 0, tabs: { pending: 0, done: 0 } });
    });

    it('筛选了无权限的源：返回空（来源筛选与权限取交集）', async () => {
      const res = await service.findTodos({ pageNum: 1, pageSize: 10, source: 'feedback' } as any, { permissions: ['post:report:list'] } as any);

      expect(userRepo.manager.query).not.toHaveBeenCalled();
      expect(res.data).toEqual({ list: [], total: 0, tabs: { pending: 0, done: 0 } });
    });

    it('筛选了无权限的审核源：返回空', async () => {
      const res = await service.findTodos({ pageNum: 1, pageSize: 10, source: 'audit' } as any, { permissions: ['post:report:list'] } as any);

      expect(userRepo.manager.query).not.toHaveBeenCalled();
      expect(res.data).toEqual({ list: [], total: 0, tabs: { pending: 0, done: 0 } });
    });
  });

  describe('summary（二期侧栏角标预留）', () => {
    it('超级管理员（*:*:*）：三源全返回且计数透传', async () => {
      reportService.countPending.mockResolvedValue(3);
      feedbackService.countPending.mockResolvedValue(1);
      auditService.countPending.mockResolvedValue(2);

      const res = await service.summary({ permissions: ['*:*:*'] } as any);

      expect(reportService.countPending).toHaveBeenCalledTimes(1);
      expect(feedbackService.countPending).toHaveBeenCalledTimes(1);
      expect(auditService.countPending).toHaveBeenCalledTimes(1);
      expect(res.data.items).toEqual([
        { key: 'report', count: 3 },
        { key: 'feedback', count: 1 },
        { key: 'audit', count: 2 },
      ]);
    });

    it('仅举报权限：只返回举报源，反馈与审核计数不查询', async () => {
      reportService.countPending.mockResolvedValue(2);

      const res = await service.summary({ permissions: ['post:report:list'] } as any);

      expect(feedbackService.countPending).not.toHaveBeenCalled();
      expect(auditService.countPending).not.toHaveBeenCalled();
      expect(res.data.items).toEqual([{ key: 'report', count: 2 }]);
    });

    it('仅审核权限：只返回审核源', async () => {
      auditService.countPending.mockResolvedValue(5);

      const res = await service.summary({ permissions: ['post:article:audit'] } as any);

      expect(res.data.items).toEqual([{ key: 'audit', count: 5 }]);
    });

    it('无任何待办模块权限：items 为空数组，不抛 403', async () => {
      const res = await service.summary({ permissions: ['system:user:list'] } as any);

      expect(res.data.items).toEqual([]);
    });
  });
});

/** 只有审核队列权限的管理员（工作台审核待办用例共用） */
function auditAdminFixture() {
  return { userId: 5, permissions: ['post:article:audit'] } as any;
}
