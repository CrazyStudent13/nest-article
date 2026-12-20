import { Logger } from '@nestjs/common';
import { Not } from 'typeorm';
import { AuditAiStatusEnum, AuditRecordStatusEnum } from '@nest-article/shared';
import { MAX_AI_ATTEMPTS, PostAuditAiWorker, STUCK_RUNNING_MS } from './audit-ai.worker';

/**
 * AI 审核后台任务（setInterval + 单飞标志，全部用假定时器驱动）：
 * - 启动：回收上个进程遗留的「分析中」记录，立刻跑第一轮
 * - 抢占：条件更新（排队 + 待审核 → 分析中），影响行数为 0 即被别人抢走
 * - 写回：只在记录仍是「待审核 + 分析中」时写结论，已办结的记录不覆盖
 * - 失败：记一次尝试，没到上限回排队，到了标失败；卡死与重启的回收同样计入尝试次数
 * 仓储 / 服务 mock 与 report spec 同款
 */
describe('PostAuditAiWorker', () => {
  const auditRepo = { findOne: jest.fn(), update: jest.fn(), query: jest.fn() };
  const auditService = { isAiEnabled: jest.fn(), registerAiRunner: jest.fn() };
  const ruleService = { findActiveRule: jest.fn() };
  const analyzer = { analyze: jest.fn() };
  const aiConfigService = { getSync: jest.fn(), refresh: jest.fn() };
  let worker: PostAuditAiWorker;

  const rule = {
    id: 3,
    standards: '审核标准',
    categories: [{ key: 'spam', name: '垃圾广告', level: 'medium', description: '与主题无关的推广' }],
  };
  /** 已抢到手的记录（整行读取的结果） */
  const record = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    articleId: 10,
    userId: 7,
    status: AuditRecordStatusEnum.PENDING,
    aiStatus: AuditAiStatusEnum.RUNNING,
    aiAttempts: 0,
    title: '文章标题',
    desc: null,
    content: '正文秘密内容MARK',
    ...overrides,
  });
  const verdict = { riskLevel: '3', tags: ['spam'], reason: '理由', hits: [], truncated: false, imageCount: 0, model: 'deepseek-flash', ruleId: 3 };
  const INTERRUPTED_BY_RESTART = '服务重启时分析被中断';
  const INTERRUPTED_STUCK = '分析中断（超过 5 分钟没有结果）';
  const SKIPPED_REVIEWED = '审核已办结，未进行 AI 分析';

  /** 等在途的异步链跑完：跨一次宏任务即可把纯 promise 的 await 链清空 */
  const flush = async () => {
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(0);
  };
  /** 启动后台任务并等「启动即跑」的第一轮结束 */
  const start = async () => {
    worker.onApplicationBootstrap();
    await flush();
  };
  /** 取出注册给 PostAuditService 的即时触发入口 */
  const registeredKick = () => (auditService.registerAiRunner.mock.calls[0][0] as { kick: () => void }).kick;
  const updates = () => auditRepo.update.mock.calls as Array<[Record<string, any>, Record<string, any>]>;
  const updateCallsWhere = (predicate: (criteria: Record<string, any>) => boolean) => updates().filter(([criteria]) => predicate(criteria));
  /** 排队记录的读取脚本：按调用顺序依次返回（候选只查 id，抢到后整行读取；用完返回 null 表示队列已空） */
  const scriptFindOne = (...results: unknown[]) => {
    const pending = [...results];
    auditRepo.findOne.mockImplementation(() => Promise.resolve(pending.shift() ?? null));
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    auditService.isAiEnabled.mockReturnValue(true);
    aiConfigService.getSync.mockReturnValue({ pollMs: 15000, enabled: true });
    aiConfigService.refresh.mockResolvedValue(undefined);
    auditRepo.update.mockResolvedValue({ affected: 1 });
    auditRepo.query.mockResolvedValue({ affectedRows: 0 });
    ruleService.findActiveRule.mockResolvedValue(rule);
    analyzer.analyze.mockResolvedValue(verdict);
    worker = new PostAuditAiWorker(auditRepo as any, auditService as any, ruleService as any, analyzer as any, aiConfigService as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe('启动与轮询', () => {
    it('AI 启用：注册即时触发入口、启动轮询，并在启动时把全部「分析中」的记录回收（不限开始时间）', async () => {
      await start();

      expect(auditService.registerAiRunner).toHaveBeenCalledWith({ kick: expect.any(Function) });
      expect(jest.getTimerCount()).toBe(1);
      // 两条回收语句：还有机会的回排队，没机会的标失败
      expect(auditRepo.query).toHaveBeenCalledTimes(2);
      const [failedSql, failedParams] = auditRepo.query.mock.calls[0];
      const [queuedSql, queuedParams] = auditRepo.query.mock.calls[1];
      expect(failedSql).toContain("ai_status = ?");
      expect(failedSql).toContain('COALESCE(ai_attempts, 0) >= ?');
      expect(failedSql).toContain('ai_finished_at = ?');
      expect(failedSql).not.toContain('ai_started_at < ?');
      expect(failedParams).toEqual([AuditAiStatusEnum.FAILED, `${INTERRUPTED_BY_RESTART}，已达重试上限`, expect.any(Date), AuditAiStatusEnum.RUNNING, MAX_AI_ATTEMPTS - 1]);
      expect(queuedSql).toContain('ai_started_at = NULL');
      expect(queuedSql).toContain('COALESCE(ai_attempts, 0) < ?');
      expect(queuedParams).toEqual([AuditAiStatusEnum.PENDING, `${INTERRUPTED_BY_RESTART}，已回收重试`, AuditAiStatusEnum.RUNNING, MAX_AI_ATTEMPTS - 1]);
    });

    it('AI 未启用：仍起轮询等管理端开启（不碰数据库、不跑分析）', () => {
      auditService.isAiEnabled.mockReturnValue(false);
      worker.onApplicationBootstrap();

      // 定时器常驻：管理端保存 AI 配置后最多一个轮询周期内自动开始，不需要重启
      expect(jest.getTimerCount()).toBe(1);
      expect(auditService.registerAiRunner).toHaveBeenCalledWith({ kick: expect.any(Function) });
      expect(auditRepo.query).not.toHaveBeenCalled();
      expect(auditRepo.findOne).not.toHaveBeenCalled();
    });

    it('按配置的间隔轮询；提交后的即时触发会立刻跑一轮，不等下一个周期', async () => {
      await start();
      expect(auditRepo.query).toHaveBeenCalledTimes(2);

      registeredKick()();
      await flush();
      expect(auditRepo.query).toHaveBeenCalledTimes(4);

      await jest.advanceTimersByTimeAsync(14999);
      expect(auditRepo.query).toHaveBeenCalledTimes(4);
      await jest.advanceTimersByTimeAsync(1);
      expect(auditRepo.query).toHaveBeenCalledTimes(6);
    });

    it('轮询间隔配置过小或缺失时用默认的 15 秒（过小会频繁打库）', async () => {
      for (const pollMs of [100, undefined, NaN]) {
        jest.clearAllTimers();
        auditRepo.query.mockClear();
        aiConfigService.getSync.mockReturnValue({ pollMs, enabled: true });
        worker = new PostAuditAiWorker(auditRepo as any, auditService as any, ruleService as any, analyzer as any, aiConfigService as any);
        await start();

        await jest.advanceTimersByTimeAsync(100);
        expect(auditRepo.query).toHaveBeenCalledTimes(2);
        await jest.advanceTimersByTimeAsync(14900);
        expect(auditRepo.query).toHaveBeenCalledTimes(4);
      }
    });

    describe('轮询间隔热生效（poll_ms 改了不用重启）', () => {
      /** 模拟管理端把轮询间隔改成 pollMs 并已保存：下一轮刷新后生效 */
      const changePollMs = (pollMs: number) => aiConfigService.getSync.mockReturnValue({ pollMs, enabled: true });

      it('调大：旧间隔到期的这一轮发现间隔变了，按新间隔重建定时器，新周期从这一轮起算', async () => {
        await start();
        changePollMs(60000);
        await jest.advanceTimersByTimeAsync(15000);
        expect(auditRepo.query).toHaveBeenCalledTimes(4);
        // 旧定时器被清掉，只剩重建后的那一个
        expect(jest.getTimerCount()).toBe(1);

        // 按旧间隔 30 秒处会再触发一轮；按新间隔还没到
        await jest.advanceTimersByTimeAsync(30000);
        expect(auditRepo.query).toHaveBeenCalledTimes(4);
        await jest.advanceTimersByTimeAsync(29999);
        expect(auditRepo.query).toHaveBeenCalledTimes(4);
        await jest.advanceTimersByTimeAsync(1);
        expect(auditRepo.query).toHaveBeenCalledTimes(6);
        await jest.advanceTimersByTimeAsync(60000);
        expect(auditRepo.query).toHaveBeenCalledTimes(8);
      });

      it('调小：下一轮就按新间隔触发', async () => {
        await start();
        changePollMs(5000);
        await jest.advanceTimersByTimeAsync(15000);
        expect(auditRepo.query).toHaveBeenCalledTimes(4);

        await jest.advanceTimersByTimeAsync(5000);
        expect(auditRepo.query).toHaveBeenCalledTimes(6);
        await jest.advanceTimersByTimeAsync(5000);
        expect(auditRepo.query).toHaveBeenCalledTimes(8);
      });

      it('新间隔配置过小或缺失：与启动时一样回落默认的 15 秒', async () => {
        await start();
        changePollMs(100);
        await jest.advanceTimersByTimeAsync(15000);
        expect(jest.getTimerCount()).toBe(1);
        await jest.advanceTimersByTimeAsync(100);
        expect(auditRepo.query).toHaveBeenCalledTimes(4);
        await jest.advanceTimersByTimeAsync(14900);
        expect(auditRepo.query).toHaveBeenCalledTimes(6);
      });

      it('间隔没变时不动定时器；关闭后清理的是重建后的那一个定时器', async () => {
        const clearIntervalSpy = jest.spyOn(globalThis, 'clearInterval');
        await start();
        await jest.advanceTimersByTimeAsync(15000);
        expect(clearIntervalSpy).not.toHaveBeenCalled();
        expect(jest.getTimerCount()).toBe(1);

        changePollMs(60000);
        await jest.advanceTimersByTimeAsync(15000);
        expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
        expect(jest.getTimerCount()).toBe(1);

        worker.onApplicationShutdown();
        expect(jest.getTimerCount()).toBe(0);
        await jest.advanceTimersByTimeAsync(120000);
        expect(auditRepo.query).toHaveBeenCalledTimes(6);
      });

      it('一轮刷新配置期间服务关闭：刷新回来发现间隔变了也不再重建定时器', async () => {
        let finishRefresh: () => void = () => undefined;
        aiConfigService.refresh.mockImplementationOnce(() => new Promise<void>((resolve) => (finishRefresh = resolve)));
        await start();
        changePollMs(60000);
        await jest.advanceTimersByTimeAsync(15000);
        // 定时器已触发，这一轮卡在刷新配置上
        expect(aiConfigService.refresh).toHaveBeenCalledTimes(1);

        worker.onApplicationShutdown();
        expect(jest.getTimerCount()).toBe(0);
        finishRefresh();
        await flush();

        expect(jest.getTimerCount()).toBe(0);
      });
    });

    it('单飞：上一轮没跑完时，定时器触发与即时触发都不再开新的一轮', async () => {
      let finishAnalysis: (value: typeof verdict) => void = () => undefined;
      analyzer.analyze.mockImplementation(() => new Promise((resolve) => (finishAnalysis = resolve)));
      scriptFindOne({ id: 1 }, record());
      await start();

      await jest.advanceTimersByTimeAsync(15000);
      registeredKick()();
      await flush();
      // 第二轮被单飞标志挡住：模型只被调用一次，回收语句也没有再执行
      expect(analyzer.analyze).toHaveBeenCalledTimes(1);
      expect(auditRepo.query).toHaveBeenCalledTimes(2);

      finishAnalysis(verdict);
      await flush();
      expect(updates().filter(([, data]) => data.aiStatus === AuditAiStatusEnum.DONE)).toHaveLength(1);
    });
  });

  describe('抢占与写回', () => {
    it('抢占成功：只从「排队 + 待审核」里取，条件更新置为分析中后才调模型，结论带条件写回', async () => {
      scriptFindOne({ id: 1 }, record());
      await start();

      // 候选只看待审核的排队记录，按 id 升序（先来先审）
      expect(auditRepo.findOne).toHaveBeenNthCalledWith(1, {
        where: { aiStatus: AuditAiStatusEnum.PENDING, status: AuditRecordStatusEnum.PENDING },
        order: { id: 'ASC' },
        select: ['id'],
      });
      expect(auditRepo.findOne).toHaveBeenNthCalledWith(2, { where: { id: 1 } });
      // 条件更新抢占：仍是「排队 + 待审核」才置为分析中
      expect(updateCallsWhere((criteria) => criteria.id === 1 && criteria.aiStatus === AuditAiStatusEnum.PENDING)).toEqual([
        [{ id: 1, aiStatus: AuditAiStatusEnum.PENDING, status: AuditRecordStatusEnum.PENDING }, { aiStatus: AuditAiStatusEnum.RUNNING, aiStartedAt: expect.any(Date) }],
      ]);
      // 取当前生效规则去分析
      expect(ruleService.findActiveRule).toHaveBeenCalledTimes(1);
      expect(analyzer.analyze).toHaveBeenCalledWith(record(), { id: 3, standards: '审核标准', categories: rule.categories });
      // 写回带条件「待审核 + 分析中」
      expect(updateCallsWhere((criteria) => criteria.id === 1 && criteria.aiStatus === AuditAiStatusEnum.RUNNING)).toEqual([
        [
          { id: 1, status: AuditRecordStatusEnum.PENDING, aiStatus: AuditAiStatusEnum.RUNNING },
          {
            riskLevel: '3',
            riskTags: ['spam'],
            aiReason: '理由',
            aiHits: [],
            aiModel: 'deepseek-flash',
            aiRuleId: 3,
            aiTruncated: '0',
            aiStatus: AuditAiStatusEnum.DONE,
            aiError: null,
            aiFinishedAt: expect.any(Date),
          },
        ],
      ]);
    });

    it('被别人抢走：条件更新影响行数为 0 时放弃这一条，不调模型、不写结论', async () => {
      // 第一次 update 是每轮开头的排队收尾（未命中），第二次是抢占
      auditRepo.update.mockResolvedValueOnce({ affected: 0 }).mockResolvedValueOnce({ affected: 0 });
      scriptFindOne({ id: 1 });
      await start();

      expect(updateCallsWhere((criteria) => criteria.id === 1)).toEqual([
        [{ id: 1, aiStatus: AuditAiStatusEnum.PENDING, status: AuditRecordStatusEnum.PENDING }, { aiStatus: AuditAiStatusEnum.RUNNING, aiStartedAt: expect.any(Date) }],
      ]);
      // 抢不到就不整行读取正文
      expect(auditRepo.findOne).toHaveBeenCalledTimes(2);
      expect(analyzer.analyze).not.toHaveBeenCalled();
      expect(ruleService.findActiveRule).not.toHaveBeenCalled();
    });

    it('抢不到时换下一条继续试', async () => {
      // 依次：排队收尾、抢 1 失败、抢 2 成功、写回
      auditRepo.update
        .mockResolvedValueOnce({ affected: 0 })
        .mockResolvedValueOnce({ affected: 0 })
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 1 });
      scriptFindOne({ id: 1 }, { id: 2 }, record({ id: 2 }), null);
      await start();

      expect(analyzer.analyze).toHaveBeenCalledTimes(1);
      expect(analyzer.analyze.mock.calls[0][0]).toMatchObject({ id: 2 });
    });

    it('一轮内把队列排空（有上限）：积压的记录连续处理，不必每条等一个轮询周期', async () => {
      let nextId = 1;
      // 候选查询（带 select）依次给出 12 条；每次整行读取返回对应记录
      auditRepo.findOne.mockImplementation((options: { select?: string[] }) =>
        Promise.resolve(options.select ? (nextId <= 12 ? { id: nextId++ } : null) : record({ id: nextId - 1 })),
      );
      await start();

      expect(analyzer.analyze).toHaveBeenCalledTimes(10);
      expect(updates().filter(([, data]) => data.aiStatus === AuditAiStatusEnum.DONE)).toHaveLength(10);
    });
  });

  describe('已办结的记录', () => {
    it('分析期间被办结：条件写回影响行数为 0，结论作废，并把残留的「分析中」收尾', async () => {
      // 依次：排队收尾、抢占成功、写回未命中、收尾
      auditRepo.update
        .mockResolvedValueOnce({ affected: 0 })
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 0 })
        .mockResolvedValueOnce({ affected: 1 });
      scriptFindOne({ id: 1 }, record());
      await start();

      const writes = updateCallsWhere((criteria) => criteria.id === 1);
      expect(writes).toHaveLength(3);
      // 写回的那次只带结论字段，没有碰审核状态
      expect(writes[1][1]).not.toHaveProperty('status');
      expect(writes[2]).toEqual([
        { id: 1, aiStatus: AuditAiStatusEnum.RUNNING, status: Not(AuditRecordStatusEnum.PENDING) },
        { aiStatus: AuditAiStatusEnum.FAILED, aiError: SKIPPED_REVIEWED, aiFinishedAt: expect.any(Date) },
      ]);
    });

    it('每轮开头把「排队中」但已办结的记录收尾，不让它们永远显示排队', async () => {
      scriptFindOne(null);
      await start();

      expect(auditRepo.update).toHaveBeenCalledWith(
        { aiStatus: AuditAiStatusEnum.PENDING, status: Not(AuditRecordStatusEnum.PENDING) },
        { aiStatus: AuditAiStatusEnum.FAILED, aiError: SKIPPED_REVIEWED, aiFinishedAt: expect.any(Date) },
      );
    });

    it('任何情况下都不改动审核记录的状态：所有 update 的数据里都没有 status', async () => {
      scriptFindOne({ id: 1 }, record(), { id: 2 }, record({ id: 2, aiAttempts: 1 }));
      analyzer.analyze.mockResolvedValueOnce(verdict).mockRejectedValueOnce(new Error('模型接口请求超时'));
      await start();

      expect(updates().length).toBeGreaterThan(2);
      for (const [, data] of updates()) {
        expect(data).not.toHaveProperty('status');
      }
    });
  });

  describe('卡死回收', () => {
    it('每轮开头回收「分析中」超过 5 分钟的记录：回收算一次尝试，还有机会的回排队，没机会的标失败', async () => {
      scriptFindOne(null);
      await start();
      await jest.advanceTimersByTimeAsync(15000);

      expect(auditRepo.query).toHaveBeenCalledTimes(4);
      const [failedSql, failedParams] = auditRepo.query.mock.calls[2];
      const [queuedSql, queuedParams] = auditRepo.query.mock.calls[3];
      const threshold = new Date(Date.now() - STUCK_RUNNING_MS);
      expect(failedSql).toContain('ai_started_at < ?');
      expect(failedParams).toEqual([AuditAiStatusEnum.FAILED, `${INTERRUPTED_STUCK}，已达重试上限`, expect.any(Date), AuditAiStatusEnum.RUNNING, MAX_AI_ATTEMPTS - 1, threshold]);
      expect(queuedSql).toContain('ai_started_at < ?');
      expect(queuedParams).toEqual([AuditAiStatusEnum.PENDING, `${INTERRUPTED_STUCK}，已回收重试`, AuditAiStatusEnum.RUNNING, MAX_AI_ATTEMPTS - 1, threshold]);
    });
  });

  describe('失败处理', () => {
    it('第一次失败：记一次尝试并放回队列等下一轮，结论字段不动', async () => {
      analyzer.analyze.mockRejectedValue(new Error('模型接口请求超时（60000ms）'));
      scriptFindOne({ id: 1 }, record());
      await start();

      expect(updateCallsWhere((criteria) => criteria.id === 1 && criteria.aiStatus === AuditAiStatusEnum.RUNNING)).toEqual([
        [
          { id: 1, aiStatus: AuditAiStatusEnum.RUNNING },
          { aiStatus: AuditAiStatusEnum.PENDING, aiAttempts: 1, aiError: '模型接口请求超时（60000ms）', aiStartedAt: null },
        ],
      ]);
    });

    it('超过次数上限：标「失败」并记下原因，不再排队', async () => {
      expect(MAX_AI_ATTEMPTS).toBe(2);
      analyzer.analyze.mockRejectedValue(new Error('模型返回的结论缺少字段或字段类型不对'));
      scriptFindOne({ id: 1 }, record({ aiAttempts: MAX_AI_ATTEMPTS - 1 }));
      await start();

      expect(updateCallsWhere((criteria) => criteria.id === 1 && criteria.aiStatus === AuditAiStatusEnum.RUNNING)).toEqual([
        [
          { id: 1, aiStatus: AuditAiStatusEnum.RUNNING },
          {
            aiStatus: AuditAiStatusEnum.FAILED,
            aiAttempts: MAX_AI_ATTEMPTS,
            aiError: '模型返回的结论缺少字段或字段类型不对',
            aiFinishedAt: expect.any(Date),
          },
        ],
      ]);
    });

    it('没有生效的审核规则：按失败处理，不调模型', async () => {
      ruleService.findActiveRule.mockResolvedValue(null);
      scriptFindOne({ id: 1 }, record());
      await start();

      expect(analyzer.analyze).not.toHaveBeenCalled();
      expect(updates().some(([criteria, data]) => criteria.id === 1 && data.aiError === '没有生效的审核规则，无法分析')).toBe(true);
    });
  });

  describe('关闭', () => {
    it('关闭时清理定时器：之后不再轮询，即时触发也不再执行', async () => {
      scriptFindOne(null);
      await start();
      expect(jest.getTimerCount()).toBe(1);

      worker.onApplicationShutdown();

      expect(jest.getTimerCount()).toBe(0);
      await jest.advanceTimersByTimeAsync(60000);
      registeredKick()();
      await flush();
      expect(auditRepo.query).toHaveBeenCalledTimes(2);
    });
  });

  describe('日志', () => {
    it('成功与失败的日志里只有记录 id、结论摘要与失败原因，不输出正文内容', async () => {
      const logs: string[] = [];
      const recordLogs = (...args: unknown[]) => {
        logs.push(JSON.stringify(args));
      };
      jest.spyOn(Logger.prototype, 'log').mockImplementation(recordLogs);
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(recordLogs);
      jest.spyOn(Logger.prototype, 'error').mockImplementation(recordLogs);
      analyzer.analyze
        .mockResolvedValueOnce(verdict)
        .mockRejectedValueOnce(new Error('模型接口请求超时（60000ms）'));
      scriptFindOne({ id: 1 }, record(), { id: 2 }, record({ id: 2 }));
      await start();

      expect(analyzer.analyze).toHaveBeenCalledTimes(2);
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.join('\n')).toContain('审核记录 1');
      expect(logs.join('\n')).not.toContain('正文秘密内容MARK');
    });
  });
});
