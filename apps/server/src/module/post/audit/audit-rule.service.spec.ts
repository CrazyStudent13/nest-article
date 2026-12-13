import { PostAuditRuleService } from './audit-rule.service';
import { PostArticleAuditRuleEntity } from './entities/audit-rule.entity';

/**
 * 审核规则服务：
 * - 保存：生成新版本并设为唯一生效（锁住全部版本 → 版本号 = 最大值 + 1 → 其余置为不生效）
 * - 恢复：把旧版本设为唯一生效
 * - 试跑：用当前生效版本或表单里的规则分析一篇文章，不落库
 * - current：没有生效版本时 rule 为 null；AI 接入状态不外露密钥
 * 事务内 manager mock 与 report spec 同款
 */
describe('PostAuditRuleService', () => {
  // 事务内 manager：各动作独立 mock，测试内按需覆写返回值
  const makeManager = () => ({
    find: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    save: jest.fn().mockImplementation((_entity, data) => Promise.resolve(data)),
    create: jest.fn((_entity, data) => data),
    findOne: jest.fn().mockResolvedValue(null),
  });
  const ruleRepo = { find: jest.fn(), findOne: jest.fn(), manager: { transaction: jest.fn() } };
  const articleRepo = { findOne: jest.fn() };
  const auditService = { isAiEnabled: jest.fn() };
  const analyzer = { analyze: jest.fn() };
  const configService = {
    getSync: jest.fn(),
    providerLabel: jest.fn((baseUrl: string) => (/deepseek/i.test(baseUrl) ? 'DeepSeek' : 'OpenAI 兼容')),
  };

  let manager: ReturnType<typeof makeManager>;
  let service: PostAuditRuleService;

  const categories = [
    { key: 'spam', name: '垃圾广告', level: 'medium', description: '与主题无关的推广' },
    { key: 'abuse', name: '攻击辱骂', level: 'high', description: '辱骂、人身攻击' },
  ];
  const ruleEntity = (overrides: Record<string, any> = {}) => ({
    id: 2,
    version: 2,
    standards: '审核标准',
    categories,
    note: '第二版',
    isActive: '1',
    createBy: 'admin',
    createTime: new Date('2026-12-12T10:00:00.000+08:00'),
    ...overrides,
  });
  const article = { id: 10, title: '文章标题', desc: '简介', content: '正文内容' };
  const verdict = { riskLevel: '1', tags: ['spam'], reason: '理由', hits: [], truncated: false, imageCount: 0, model: 'deepseek-flash', ruleId: 2 };

  beforeEach(() => {
    jest.resetAllMocks();
    manager = makeManager();
    ruleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    auditService.isAiEnabled.mockReturnValue(true);
    configService.providerLabel.mockImplementation((baseUrl: string) => (/deepseek/i.test(baseUrl) ? 'DeepSeek' : 'OpenAI 兼容'));
    configService.getSync.mockReturnValue({ enabled: true, source: 'env', apiKey: 'sk-should-not-leak', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' });
    ruleRepo.findOne.mockResolvedValue(ruleEntity());
    articleRepo.findOne.mockResolvedValue(article);
    analyzer.analyze.mockResolvedValue(verdict);

    service = new PostAuditRuleService(ruleRepo as any, articleRepo as any, auditService as any, analyzer as any, configService as any);
  });

  describe('findCurrent', () => {
    it('有生效版本：返回规则（创建时间转 ISO 字符串）与 AI 接入状态，密钥不外露', async () => {
      const res = await service.findCurrent();

      expect(ruleRepo.findOne).toHaveBeenCalledWith({ where: { isActive: '1' }, order: { version: 'DESC' } });
      expect(res.data).toEqual({
        rule: {
          id: 2,
          version: 2,
          standards: '审核标准',
          categories,
          note: '第二版',
          isActive: '1',
          createBy: 'admin',
          createTime: '2026-12-12T02:00:00.000Z',
        },
        ai: { enabled: true, source: 'env', provider: 'DeepSeek', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', apiFormat: 'openai-compatible' },
      });
      expect(JSON.stringify(res.data)).not.toContain('sk-should-not-leak');
    });

    it('没有任何生效版本：rule 为 null，AI 状态照常返回', async () => {
      ruleRepo.findOne.mockResolvedValue(null);
      configService.getSync.mockReturnValue({ enabled: false, source: 'env', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' });

      const res = await service.findCurrent();

      expect(res.data).toEqual({
        rule: null,
        ai: { enabled: false, source: 'env', provider: 'DeepSeek', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', apiFormat: 'openai-compatible' },
      });
    });
  });

  describe('findList', () => {
    it('按版本号降序取全部版本', async () => {
      ruleRepo.find.mockResolvedValue([ruleEntity(), ruleEntity({ id: 1, version: 1, isActive: '0', note: null })]);

      const res = await service.findList();

      expect(ruleRepo.find).toHaveBeenCalledWith({ order: { version: 'DESC' } });
      expect((res.data as Array<{ version: number; note: string | null }>).map((item) => [item.version, item.note])).toEqual([[2, '第二版'], [1, null]]);
    });
  });

  describe('findOne', () => {
    it('返回指定版本', async () => {
      ruleRepo.findOne.mockResolvedValue(ruleEntity({ id: 5, version: 5 }));

      const res = await service.findOne(5);

      expect(ruleRepo.findOne).toHaveBeenCalledWith({ where: { id: 5 } });
      expect(res.data).toMatchObject({ id: 5, version: 5 });
    });

    it('版本不存在：抛 404', async () => {
      ruleRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toMatchObject({ code: 404, msg: '规则版本不存在' });
    });
  });

  describe('save', () => {
    it('新建版本并切换生效：锁住全部版本，版本号取最大值 + 1，其余版本置为不生效', async () => {
      manager.find.mockResolvedValue([ruleEntity({ id: 1, version: 1, isActive: '1' }), ruleEntity({ id: 2, version: 2, isActive: '0' })]);
      manager.findOne.mockResolvedValue(ruleEntity({ id: 3, version: 3, standards: '新标准', note: null }));

      const res = await service.save({ standards: ' 新标准 ', categories, note: '  ' }, 'admin');

      expect(manager.find).toHaveBeenCalledWith(PostArticleAuditRuleEntity, { lock: { mode: 'pessimistic_write' } });
      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(manager.update).toHaveBeenCalledWith(PostArticleAuditRuleEntity, { isActive: '1' }, { isActive: '0' });
      expect(manager.create).toHaveBeenCalledWith(PostArticleAuditRuleEntity, {
        version: 3,
        standards: '新标准',
        categories,
        note: null,
        isActive: '1',
        createBy: 'admin',
      });
      expect(manager.save).toHaveBeenCalledWith(PostArticleAuditRuleEntity, expect.objectContaining({ version: 3, isActive: '1' }));
      // 返回回读后的完整行
      expect(res.data).toMatchObject({ id: 3, version: 3, standards: '新标准', isActive: '1', note: null });
    });

    it('表里没有任何版本时从第 1 版开始，createBy 缺省为空串', async () => {
      await service.save({ standards: '标准', categories }, undefined);

      expect(manager.create.mock.calls[0][1]).toMatchObject({ version: 1, isActive: '1', createBy: '' });
      expect(manager.update).toHaveBeenCalledWith(PostArticleAuditRuleEntity, { isActive: '1' }, { isActive: '0' });
    });

    it('只保留分类的约定字段：多出来的属性不进库，也就不会进提示词', async () => {
      await service.save({ standards: '标准', categories: [{ ...categories[0], extra: 'x' } as any] }, 'admin');

      expect(manager.create.mock.calls[0][1].categories).toEqual([categories[0]]);
    });

    it('分类 key 重复：抛 400，不进事务', async () => {
      await expect(service.save({ standards: '标准', categories: [categories[0], { ...categories[1], key: 'spam' }] }, 'admin')).rejects.toMatchObject({
        code: 400,
        msg: '风险分类标识重复：spam',
      });
      expect(ruleRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('审核标准、分类名称、判定说明是空白：抛 400，不进事务', async () => {
      const invalid = [
        { standards: '   ', categories },
        { standards: '标准', categories: [{ ...categories[0], name: ' ' }] },
        { standards: '标准', categories: [{ ...categories[0], description: '  ' }] },
      ];
      for (const dto of invalid) {
        await expect(service.save(dto as any, 'admin')).rejects.toMatchObject({ code: 400 });
      }
      expect(ruleRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('并发保存撞上版本号唯一索引（表里原本没有版本时锁不住）：转成友好的报错', async () => {
      ruleRepo.manager.transaction.mockImplementation(() =>
        Promise.reject(Object.assign(new Error("Duplicate entry '1' for key 'uk_audit_rule_version'"), { code: 'ER_DUP_ENTRY' })),
      );

      await expect(service.save({ standards: '标准', categories }, 'admin')).rejects.toMatchObject({ msg: '规则版本保存冲突，请刷新后重试' });
    });

    it('其它数据库错误原样抛出', async () => {
      const dbError = new Error('connect ECONNREFUSED');
      ruleRepo.manager.transaction.mockImplementation(() => Promise.reject(dbError));

      await expect(service.save({ standards: '标准', categories }, 'admin')).rejects.toBe(dbError);
    });
  });

  describe('activate', () => {
    it('恢复旧版本：先锁住全部版本，再把其它版本置为不生效、目标置为生效', async () => {
      manager.find.mockResolvedValue([ruleEntity({ id: 1, version: 1, isActive: '0' }), ruleEntity({ id: 2, version: 2, isActive: '1' })]);

      const res = await service.activate(1);

      expect(manager.find).toHaveBeenCalledWith(PostArticleAuditRuleEntity, { lock: { mode: 'pessimistic_write' } });
      expect(manager.update.mock.calls).toEqual([
        [PostArticleAuditRuleEntity, { isActive: '1' }, { isActive: '0' }],
        [PostArticleAuditRuleEntity, { id: 1 }, { isActive: '1' }],
      ]);
      expect(res.data).toMatchObject({ id: 1, version: 1, isActive: '1' });
    });

    it('要恢复的版本不存在：抛 404，不切换生效', async () => {
      await expect(service.activate(999)).rejects.toMatchObject({ code: 404, msg: '规则版本不存在' });
      expect(manager.update).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('不传规则：用当前生效版本分析文章的当前内容，ruleId 指向该版本；不落库', async () => {
      const res = await service.preview({ articleId: 10 });

      expect(articleRepo.findOne).toHaveBeenCalledWith({ where: { id: 10, delFlag: '0' }, select: ['id', 'title', 'desc', 'content'] });
      expect(analyzer.analyze).toHaveBeenCalledWith({ title: '文章标题', desc: '简介', content: '正文内容' }, { id: 2, standards: '审核标准', categories });
      expect(res.data).toEqual(verdict);
      expect(ruleRepo.manager.transaction).not.toHaveBeenCalled();
      expect(ruleRepo.find).not.toHaveBeenCalled();
    });

    it('传了表单里的规则：用表单规则分析，ruleId 为 null（规则尚未保存）', async () => {
      analyzer.analyze.mockResolvedValue({ ...verdict, ruleId: null });

      const res = await service.preview({ articleId: 10, standards: '表单里的新标准', categories: [categories[0]] });

      expect(analyzer.analyze).toHaveBeenCalledWith(expect.anything(), { id: null, standards: '表单里的新标准', categories: [categories[0]] });
      expect(res.data.ruleId).toBeNull();
    });

    it('只传分类：审核标准取当前生效版本，但用的不是完整的一版，ruleId 仍为 null', async () => {
      await service.preview({ articleId: 10, categories: [categories[0]] });

      expect(analyzer.analyze).toHaveBeenCalledWith(expect.anything(), { id: null, standards: '审核标准', categories: [categories[0]] });
    });

    it('表单里的分类 key 重复：抛 400，不调模型', async () => {
      await expect(service.preview({ articleId: 10, categories: [categories[0], { ...categories[1], key: 'spam' }] })).rejects.toMatchObject({
        code: 400,
        msg: '风险分类标识重复：spam',
      });
      expect(analyzer.analyze).not.toHaveBeenCalled();
    });

    it('文章不存在：抛 404，不调模型', async () => {
      articleRepo.findOne.mockResolvedValue(null);

      await expect(service.preview({ articleId: 999 })).rejects.toMatchObject({ code: 404, msg: '文章不存在' });
      expect(analyzer.analyze).not.toHaveBeenCalled();
    });

    it('AI 未启用：抛业务错误并提示未启用，不查文章', async () => {
      auditService.isAiEnabled.mockReturnValue(false);

      await expect(service.preview({ articleId: 10 })).rejects.toMatchObject({ code: 500, msg: 'AI 辅助审核未启用，请先在服务端配置 AI_AUDIT_API_KEY' });
      expect(articleRepo.findOne).not.toHaveBeenCalled();
    });

    it('没有生效版本且没传规则：抛 400，提示先填写规则', async () => {
      ruleRepo.findOne.mockResolvedValue(null);

      await expect(service.preview({ articleId: 10 })).rejects.toMatchObject({ code: 400, msg: '还没有生效的审核规则，请先填写审核标准与风险分类' });
      expect(analyzer.analyze).not.toHaveBeenCalled();
    });

    it('分析失败：把失败原因带给站长（试跑就是用来诊断配置的），文案不含密钥', async () => {
      analyzer.analyze.mockRejectedValue(new Error('模型接口返回 HTTP 401：Authentication Fails, Your api key: *** is invalid'));

      await expect(service.preview({ articleId: 10 })).rejects.toMatchObject({ code: 500, msg: '试跑失败：模型接口返回 HTTP 401：Authentication Fails, Your api key: *** is invalid' });
    });
  });
});
