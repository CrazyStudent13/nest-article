import { AiAuditConfigService } from './ai-config.service';
import { PostAiAuditConfigEntity } from '../entities/ai-config.entity';
import { encryptSecret } from './ai-config.crypto';

/**
 * AI 接入配置（多行表）：
 * - 每行一套 接口地址 / 模型 / 密钥 / 高级参数，同一时间只有一行「使用中」，运行时取这一行
 * - 管理端视图只回显掩码，明文密钥永远不出服务端
 * - 新建 / 编辑 / 启停 / 删除都会刷新运行时缓存，热生效；其中涉及「停用其它行」的切换在事务内加锁串行
 * - test() 用 mock fetch 验证「密钥与地址同源」：已保存的密钥只发往它自己那一行（或使用中配置）的地址
 * 仓储与配置服务全部 mock（内存行数组模拟表，事务 mock 带回滚），不发真实请求
 */
describe('AiAuditConfigService', () => {
  const configService = { get: jest.fn() };
  /** 事务内 manager：与仓储共用同一张内存表 */
  const manager = { find: jest.fn(), update: jest.fn(), create: jest.fn(), save: jest.fn() };
  /** 事务提交时刻打的点：用来断言运行时缓存在提交之后才刷新 */
  const afterCommit = jest.fn();
  const configRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  const secretKey = 'unit-test-jwt-secret';
  let service: AiAuditConfigService;
  /** 内存里的配置表：save / delete / update 会同步改它 */
  let rows: PostAiAuditConfigEntity[];
  let nextId: number;

  const dbRow = (overrides: Partial<PostAiAuditConfigEntity> = {}): PostAiAuditConfigEntity =>
    ({
      id: nextId++,
      name: 'DeepSeek 正式',
      enabled: '0',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      apiKeyCipher: encryptSecret('sk-db-secret-abcd', secretKey),
      apiKeyLast4: 'abcd',
      timeoutMs: 30000,
      extraBody: '',
      maxInputChars: 10000,
      pollMs: 20000,
      updateBy: 'admin',
      updateTime: new Date('2026-12-13T10:00:00.000Z'),
      ...overrides,
    }) as PostAiAuditConfigEntity;
  const okResponse = () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) }) as unknown as Response;
  const matches = (where: Record<string, unknown>) => (row: PostAiAuditConfigEntity) =>
    Object.entries(where).every(([key, value]) => (row as unknown as Record<string, unknown>)[key] === value);
  /** 内存表上的写操作：仓储与事务 manager 共用 */
  const saveRow = async (row: PostAiAuditConfigEntity) => {
    if (!rows.includes(row)) {
      rows.push(row);
    }
    return row;
  };
  const updateRows = async (where: Record<string, unknown>, patch: Partial<PostAiAuditConfigEntity>) => {
    const hit = rows.filter(matches(where));
    hit.forEach((row) => Object.assign(row, patch));
    return { affected: hit.length };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    configService.get.mockImplementation((key: string) => (key === 'jwt.secretkey' ? secretKey : undefined));
    rows = [];
    nextId = 1;
    configRepo.find.mockImplementation(async () =>
      [...rows].sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.id - a.id));
    configRepo.findOne.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
      const hit = rows.filter(matches(where)).sort((a, b) => b.id - a.id);
      return hit[0] ?? null;
    });
    configRepo.create.mockImplementation((input: Partial<PostAiAuditConfigEntity>) => ({ ...input }));
    configRepo.save.mockImplementation(saveRow);
    configRepo.delete.mockImplementation(async ({ id }: { id: number }) => {
      const before = rows.length;
      rows = rows.filter((row) => row.id !== id);
      return { affected: before - rows.length };
    });
    configRepo.update.mockImplementation(updateRows);
    manager.find.mockImplementation(async (_entity: unknown, options: { where?: Record<string, unknown> } = {}) => rows.filter(matches(options.where ?? {})));
    manager.update.mockImplementation(async (_entity: unknown, where: Record<string, unknown>, patch: Partial<PostAiAuditConfigEntity>) => updateRows(where, patch));
    manager.create.mockImplementation((_entity: unknown, input: Partial<PostAiAuditConfigEntity>) => ({ ...input }));
    manager.save.mockImplementation(async (_entity: unknown, row: PostAiAuditConfigEntity) => saveRow(row));
    configRepo.manager.transaction.mockImplementation(async (cb: (m: typeof manager) => unknown) => {
      // 模拟事务：开事务前记下每一行的字段；回调抛错时按原对象逐行恢复并撤掉新插入的行（等价回滚）
      const snapshot = rows.map((row) => ({ row, props: { ...row } }));
      try {
        const result = await cb(manager);
        afterCommit();
        return result;
      } catch (error) {
        snapshot.forEach(({ row, props }) => Object.assign(row, props));
        rows = rows.filter((row) => snapshot.some((item) => item.row === row));
        throw error;
      }
    });
    service = new AiAuditConfigService(configService as any, configRepo as any);
  });

  afterEach(() => {
    fetchMock.mockReset();
  });

  it('表里没有配置：按未配置处理（关闭），数值项回显默认值', async () => {
    await service.refresh();
    expect(service.getSync()).toMatchObject({ enabled: false, source: 'none', baseUrl: '', model: '', apiKey: '', timeoutMs: 60000, maxInputChars: 20000, pollMs: 15000 });
    await expect(service.list()).resolves.toEqual([]);
  });

  it('只有使用中的行参与运行：列表只回显掩码，明文不出服务端', async () => {
    rows = [dbRow({ enabled: '1' }), dbRow({ name: '备用', apiKeyCipher: encryptSecret('sk-backup-secret-wxyz', secretKey) })];

    await service.refresh();
    const items = await service.list();

    expect(service.getSync()).toMatchObject({ enabled: true, source: 'db', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: 'sk-db-secret-abcd' });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ name: 'DeepSeek 正式', enabled: true, apiKeyConfigured: true, apiKeyMasked: 'sk-db-se*****abcd' });
    expect(JSON.stringify(items)).not.toContain('sk-db-secret-abcd');
    expect(JSON.stringify(items)).not.toContain('sk-backup-secret-wxyz');
  });

  it('没有使用中的行：列表仍有数据，但运行时关闭', async () => {
    rows = [dbRow({ enabled: '0' })];

    await service.refresh();

    expect(service.getSync()).toMatchObject({ enabled: false, source: 'none' });
    expect(await service.list()).toHaveLength(1);
  });

  it('新建使用中配置：加密落库、回显掩码，其它行被自动停用', async () => {
    rows = [dbRow({ enabled: '1' })];

    const item = await service.create({ name: ' 新配置 ', enabled: true, baseUrl: 'https://api.deepseek.com/', model: 'deepseek-chat', apiKey: 'sk-new-secret-abcd' }, 'admin');

    const saved = rows.find((row) => row.name === '新配置');
    expect(saved?.apiKeyCipher).not.toContain('sk-new-secret-abcd');
    expect(saved?.baseUrl).toBe('https://api.deepseek.com');
    expect(saved?.enabled).toBe('1');
    expect(item).toMatchObject({ name: '新配置', enabled: true, apiKeyMasked: 'sk-new-s*****abcd' });
    expect(item).not.toHaveProperty('apiKey');
    expect(rows.filter((row) => row.enabled === '1')).toHaveLength(1);
    expect(service.getSync()).toMatchObject({ enabled: true, model: 'deepseek-chat', apiKey: 'sk-new-secret-abcd' });
  });

  it('新建校验：名称 / 地址 / 模型必填，启用必须有密钥；未启用允许先存空密钥', async () => {
    await service.refresh();
    await expect(service.create({ name: '', baseUrl: 'https://api.deepseek.com', model: 'm', apiKey: 'sk-x' }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.create({ name: 'x', baseUrl: '', model: 'm', apiKey: 'sk-x' }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.create({ name: 'x', baseUrl: 'https://api.deepseek.com', model: '', apiKey: 'sk-x' }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.create({ name: 'x', baseUrl: 'ftp://x', model: 'm' }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.create({ name: 'x', baseUrl: 'https://api.deepseek.com', model: 'm', enabled: true }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.create({ name: 'x', baseUrl: 'https://api.deepseek.com', model: 'm', extraBody: '[1,2]' }, 'admin')).rejects.toMatchObject({ code: 400 });

    const item = await service.create({ name: '备用', baseUrl: 'https://api.deepseek.com', model: 'm' }, 'admin');
    expect(item).toMatchObject({ enabled: false, apiKeyConfigured: false, apiKeyMasked: '' });
  });

  it('编辑：不提交密钥沿用旧密文；不传 enabled 保持原启停；clearApiKey 清空', async () => {
    const row = dbRow({ enabled: '1' });
    const spare = dbRow({ name: '备用' });
    rows = [row, spare];
    const originalCipher = row.apiKeyCipher;

    await service.update(row.id, { name: '改名', enabled: true, baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' }, 'admin');
    expect(row.apiKeyCipher).toBe(originalCipher);
    expect(row.name).toBe('改名');
    expect(row.enabled).toBe('1');

    // 管理端弹窗不管启停：编辑请求不带 enabled 时保持原状态
    await service.update(row.id, { name: '再改名', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' }, 'admin');
    await service.update(spare.id, { name: '备用2', baseUrl: 'https://api.deepseek.com', model: 'm' }, 'admin');
    expect(row.enabled).toBe('1');
    expect(spare.enabled).toBe('0');

    await expect(service.update(999, { name: 'x', baseUrl: 'https://api.deepseek.com', model: 'm' }, 'admin')).rejects.toMatchObject({ code: 400 });

    const cleared = await service.update(row.id, { name: '改名', enabled: false, baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', clearApiKey: true }, 'admin');
    expect(cleared.apiKeyConfigured).toBe(false);
    expect(row.apiKeyCipher).toBe('');
  });

  it('编辑 / 启停：沿用解不开的旧密文并要求启用时 → 400（轮换 JWT_SECRETKEY 的预期行为）', async () => {
    const broken = dbRow({ apiKeyCipher: encryptSecret('sk-db-secret', 'rotated-secret') });
    rows = [broken];

    await expect(service.update(broken.id, { name: 'x', enabled: true, baseUrl: 'https://api.deepseek.com', model: 'm' }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.setEnabled(broken.id, true, 'admin')).rejects.toMatchObject({ code: 400 });
  });

  it('设为使用中：停用其它行并热生效；停用当前行后 AI 关闭；没有密钥的行不能启用', async () => {
    const first = dbRow({ enabled: '1' });
    const second = dbRow({ name: '备用' });
    const blank = dbRow({ name: '空密钥', apiKeyCipher: '', apiKeyLast4: '' });
    rows = [first, second, blank];

    await service.setEnabled(second.id, true, 'admin');
    expect(first.enabled).toBe('0');
    expect(second.enabled).toBe('1');
    expect(service.getSync().enabled).toBe(true);

    await service.setEnabled(second.id, false, 'admin');
    expect(service.getSync().enabled).toBe(false);
    expect(second.enabled).toBe('0');

    await expect(service.setEnabled(blank.id, true, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.setEnabled(999, true, 'admin')).rejects.toMatchObject({ code: 400 });
  });

  it('删除：删掉使用中的行后 AI 关闭；不存在返回 400', async () => {
    const active = dbRow({ enabled: '1' });
    rows = [active, dbRow({ name: '备用' })];

    await service.remove(active.id);

    expect(rows).toHaveLength(1);
    expect(service.getSync().enabled).toBe(false);
    await expect(service.remove(active.id)).rejects.toMatchObject({ code: 400 });
  });

  describe('切换「使用中」：事务内锁住全部行再切换', () => {
    const EXCLUSIVE_LOCK = { mode: 'pessimistic_write' };
    const enabledRows = () => rows.filter((row) => row.enabled === '1');
    const newConfig = (name: string) => ({ name, baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: `sk-${name}-secret-abcd` });
    let refreshSpy: jest.SpyInstance;
    /** 各步骤的调用序号：加锁读 → 停用其它行 → 写入本行 → 事务提交 → 刷新运行时缓存 */
    const callOrder = () => ({
      lock: manager.find.mock.invocationCallOrder[0],
      disableOthers: manager.update.mock.invocationCallOrder[0],
      save: manager.save.mock.invocationCallOrder[0],
      commit: afterCommit.mock.invocationCallOrder[0],
      refresh: refreshSpy.mock.invocationCallOrder[refreshSpy.mock.calls.length - 1],
    });

    beforeEach(() => {
      refreshSpy = jest.spyOn(service, 'refresh');
    });

    it('新建使用中的配置：先锁全部行，再停用其它行、写入新行；写入都走事务 manager，提交之后才刷新运行时缓存', async () => {
      rows = [dbRow({ enabled: '1' })];

      const item = await service.create({ ...newConfig('新配置'), enabled: true }, 'admin');

      expect(configRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(manager.find).toHaveBeenCalledWith(PostAiAuditConfigEntity, { lock: EXCLUSIVE_LOCK });
      expect(manager.update).toHaveBeenCalledWith(PostAiAuditConfigEntity, { enabled: '1' }, { enabled: '0' });
      expect(manager.save).toHaveBeenCalledTimes(1);
      // 不绕过事务直接写表
      expect(configRepo.update).not.toHaveBeenCalled();
      expect(configRepo.save).not.toHaveBeenCalled();
      const order = callOrder();
      expect(order.lock).toBeLessThan(order.disableOthers);
      expect(order.disableOthers).toBeLessThan(order.save);
      expect(order.save).toBeLessThan(order.commit);
      expect(order.commit).toBeLessThan(order.refresh);
      expect(item.enabled).toBe(true);
      expect(enabledRows().map((row) => row.name)).toEqual(['新配置']);
    });

    it('新建未启用的配置：同样进事务加锁，但不停用其它行', async () => {
      rows = [dbRow({ enabled: '1' })];

      const item = await service.create(newConfig('备用'), 'admin');

      expect(configRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(manager.find).toHaveBeenCalledWith(PostAiAuditConfigEntity, { lock: EXCLUSIVE_LOCK });
      expect(manager.update).not.toHaveBeenCalled();
      expect(item.enabled).toBe(false);
      expect(enabledRows()).toHaveLength(1);
    });

    it('编辑：目标行取自事务里锁住的全部行；不带 enabled 保持原状态，不停用其它行；目标不存在抛 400 不写库', async () => {
      const row = dbRow({ enabled: '1' });
      const spare = dbRow({ name: '备用' });
      rows = [row, spare];

      const item = await service.update(row.id, { name: '改名', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' }, 'admin');

      expect(configRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(manager.find).toHaveBeenCalledWith(PostAiAuditConfigEntity, { lock: EXCLUSIVE_LOCK });
      expect(manager.save).toHaveBeenCalledWith(PostAiAuditConfigEntity, row);
      expect(manager.update).not.toHaveBeenCalled();
      expect(configRepo.save).not.toHaveBeenCalled();
      expect(item).toMatchObject({ enabled: true });
      expect(row).toMatchObject({ name: '改名', enabled: '1', updateBy: 'admin' });
      expect(spare.enabled).toBe('0');

      await expect(service.update(999, { name: 'x', baseUrl: 'https://api.deepseek.com', model: 'm' }, 'admin')).rejects.toMatchObject({
        code: 400,
        msg: '配置不存在或已被删除',
      });
      expect(manager.save).toHaveBeenCalledTimes(1);
    });

    it('编辑时把备用的行设为使用中：事务内停用其它行，最终只有这一行使用中', async () => {
      const active = dbRow({ enabled: '1' });
      const spare = dbRow({ name: '备用' });
      rows = [active, spare];

      const item = await service.update(spare.id, { ...newConfig('备用'), enabled: true }, 'admin');

      expect(manager.update).toHaveBeenCalledWith(PostAiAuditConfigEntity, { enabled: '1' }, { enabled: '0' });
      expect(callOrder().lock).toBeLessThan(callOrder().disableOthers);
      expect(item.enabled).toBe(true);
      expect(enabledRows().map((row) => row.id)).toEqual([spare.id]);
    });

    it('启停：启用走事务加锁并停用其它行；停用不发停用语句；密钥不可用的行拒绝启用，表不变、不刷新缓存', async () => {
      const active = dbRow({ enabled: '1' });
      const second = dbRow({ name: '备用' });
      const broken = dbRow({ name: '坏密钥', apiKeyCipher: encryptSecret('sk-broken-secret', 'rotated-secret') });
      rows = [active, second, broken];

      await service.setEnabled(second.id, true, 'admin');

      expect(configRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(manager.find).toHaveBeenCalledWith(PostAiAuditConfigEntity, { lock: EXCLUSIVE_LOCK });
      expect(manager.update).toHaveBeenCalledWith(PostAiAuditConfigEntity, { enabled: '1' }, { enabled: '0' });
      expect(enabledRows().map((row) => row.id)).toEqual([second.id]);
      expect(second.updateBy).toBe('admin');

      jest.clearAllMocks();
      await service.setEnabled(second.id, false, 'admin');

      expect(enabledRows()).toHaveLength(0);
      expect(configRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.save).toHaveBeenCalledWith(PostAiAuditConfigEntity, second);

      jest.clearAllMocks();
      await expect(service.setEnabled(broken.id, true, 'admin')).rejects.toMatchObject({ code: 400 });

      expect(enabledRows()).toHaveLength(0);
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
      expect(afterCommit).not.toHaveBeenCalled();
      expect(refreshSpy).not.toHaveBeenCalled();
    });

    it('事务内写入失败：整体回滚（被停用的行恢复使用中、新行不落表），错误上抛，运行时缓存不刷新', async () => {
      const active = dbRow({ enabled: '1' });
      rows = [active];
      // 先让运行时缓存装上当前使用中的那一行
      await service.refresh();
      refreshSpy.mockClear();
      manager.save.mockRejectedValueOnce(new Error('写入失败'));

      await expect(service.create({ ...newConfig('新配置'), enabled: true }, 'admin')).rejects.toThrow('写入失败');

      expect(rows).toHaveLength(1);
      expect(active.enabled).toBe('1');
      expect(afterCommit).not.toHaveBeenCalled();
      expect(refreshSpy).not.toHaveBeenCalled();
      expect(service.getSync()).toMatchObject({ enabled: true, apiKey: 'sk-db-secret-abcd' });
    });

    it('模拟行锁：两个并发新建都勾选使用中，后到的在锁上等先到的提交，再停用它刚建的行，最终只有一行使用中', async () => {
      const original = dbRow({ enabled: '1', name: '原有' });
      rows = [original];
      /** 配置表上的行锁：加锁读是入口，有事务持有时别的事务的加锁读排队等它释放 */
      let holder: symbol | null = null;
      const waiters: Array<() => void> = [];
      const acquire = async (me: symbol) => {
        while (holder) {
          await new Promise<void>((resolve) => waiters.push(resolve));
        }
        holder = me;
      };
      const release = (me: symbol) => {
        if (holder !== me) return;
        holder = null;
        waiters.shift()?.();
      };
      /** 让第一个事务停在「停用其它行」上，制造第二个新建并发到达的窗口 */
      let openGate: () => void = () => undefined;
      let gateNextUpdate: Promise<void> | null = new Promise<void>((resolve) => (openGate = resolve));
      /** 每个事务自己的 manager：加锁读（带 lock）才拿锁，事务结束释放 */
      const beginTx = () => {
        const me = Symbol('tx');
        const txManager = {
          find: jest.fn(async (_entity: unknown, options: { lock?: unknown; where?: Record<string, unknown> } = {}) => {
            if (options.lock) {
              await acquire(me);
            }
            return rows.filter(matches(options.where ?? {}));
          }),
          update: jest.fn(async (_entity: unknown, where: Record<string, unknown>, patch: Partial<PostAiAuditConfigEntity>) => {
            if (gateNextUpdate) {
              await gateNextUpdate;
              gateNextUpdate = null;
            }
            return updateRows(where, patch);
          }),
          create: jest.fn((_entity: unknown, input: Partial<PostAiAuditConfigEntity>) => ({ ...input })),
          save: jest.fn(async (_entity: unknown, row: PostAiAuditConfigEntity) => saveRow(row)),
        };
        return { txManager, commit: () => release(me) };
      };
      const transactions: ReturnType<typeof beginTx>[] = [];
      configRepo.manager.transaction.mockImplementation(async (cb: (m: ReturnType<typeof beginTx>['txManager']) => unknown) => {
        const tx = beginTx();
        transactions.push(tx);
        try {
          return await cb(tx.txManager);
        } finally {
          tx.commit();
        }
      });

      const first = service.create({ ...newConfig('甲'), enabled: true }, 'admin');
      await new Promise<void>((resolve) => setImmediate(resolve));
      const second = service.create({ ...newConfig('乙'), enabled: true }, 'admin');
      await new Promise<void>((resolve) => setImmediate(resolve));

      // 第一个拿到锁、停在停用其它行上；第二个已发起加锁读但还在等锁，表里还没出现第二行
      expect(transactions).toHaveLength(2);
      const [firstTx, secondTx] = transactions;
      expect(firstTx.txManager.find).toHaveBeenCalledWith(PostAiAuditConfigEntity, { lock: EXCLUSIVE_LOCK });
      expect(secondTx.txManager.find).toHaveBeenCalledTimes(1);
      expect(secondTx.txManager.update).not.toHaveBeenCalled();
      expect(secondTx.txManager.save).not.toHaveBeenCalled();
      expect(enabledRows().map((row) => row.name)).toEqual(['原有']);

      openGate();
      await Promise.all([first, second]);

      expect(enabledRows().map((row) => row.name)).toEqual(['乙']);
      expect(rows.map((row) => [row.name, row.enabled])).toEqual([['原有', '0'], ['甲', '0'], ['乙', '1']]);
    });
  });

  describe('测试连接：密钥与接口地址同源，已保存的密钥只发往它自己的地址', () => {
    const ROW_URL = 'https://api.deepseek.com/chat/completions';
    const IN_USE_URL = 'https://in-use.example.com/chat/completions';
    const IN_USE_KEY = 'sk-in-use-secret-1111';
    /** 另起一行「使用中」配置：地址与密钥都和默认行不同，能分辨出密钥被发去了哪里 */
    const withInUseRow = async () => {
      rows = [...rows, dbRow({ name: '使用中', enabled: '1', baseUrl: 'https://in-use.example.com', apiKeyCipher: encryptSecret(IN_USE_KEY, secretKey), apiKeyLast4: '1111' })];
      await service.refresh();
    };
    /** 第 index 次请求发往的地址、带上的密钥与请求体 */
    const sentTo = (index = 0) => {
      const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
      return { url, auth: (init.headers as Record<string, string>).Authorization, body: JSON.parse(String(init.body)) as Record<string, unknown> };
    };

    it('入参给了密钥：用入参的密钥发往入参的地址，不碰任何已保存的密钥', async () => {
      const row = dbRow();
      rows = [row];
      await withInUseRow();
      fetchMock.mockResolvedValueOnce(okResponse());

      const result = await service.test({ baseUrl: 'https://api.other.com', model: 'other-model', apiKey: ' sk-typed-secret-wxyz ' });

      expect(result).toMatchObject({ ok: true, latencyMs: expect.any(Number) });
      expect(sentTo()).toMatchObject({ url: 'https://api.other.com/chat/completions', auth: 'Bearer sk-typed-secret-wxyz', body: { model: 'other-model' } });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('入参只带 id：用该行已保存的密钥，发往该行保存的地址（不是使用中配置的）；模型可用入参覆盖', async () => {
      const row = dbRow();
      rows = [row];
      await withInUseRow();
      fetchMock.mockResolvedValueOnce(okResponse());

      const result = await service.test({ id: row.id, model: 'other-model', extraBody: '' });

      expect(result.ok).toBe(true);
      expect(sentTo()).toMatchObject({ url: ROW_URL, auth: 'Bearer sk-db-secret-abcd', body: { model: 'other-model' } });
    });

    it('入参地址与该行保存的地址写法不同但等价（末尾斜杠、首尾空白）：仍按同一地址放行', async () => {
      const row = dbRow();
      rows = [row];
      fetchMock.mockResolvedValueOnce(okResponse());

      const result = await service.test({ id: row.id, baseUrl: ' https://api.deepseek.com/// ' });

      expect(result.ok).toBe(true);
      expect(sentTo()).toMatchObject({ url: ROW_URL, auth: 'Bearer sk-db-secret-abcd' });
    });

    it('带 id 但入参改了地址：拒绝，不发请求——已保存的密钥不能发往别的地址，提示重新填写密钥', async () => {
      const row = dbRow();
      rows = [row];

      const result = await service.test({ id: row.id, baseUrl: 'https://api.other.com', model: 'other-model' });

      expect(result).toMatchObject({ ok: false, latencyMs: 0, message: '接口地址与该配置已保存的不一致，已保存的 API Key 只发往它原来的地址，请重新填写 API Key 后再测试' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('带 id 改了地址并重新填写了密钥：用新填的密钥发往新地址', async () => {
      const row = dbRow();
      rows = [row];
      await withInUseRow();
      fetchMock.mockResolvedValueOnce(okResponse());

      const result = await service.test({ id: row.id, baseUrl: 'https://api.other.com', model: 'other-model', apiKey: 'sk-typed-secret-wxyz' });

      expect(result.ok).toBe(true);
      expect(sentTo()).toMatchObject({ url: 'https://api.other.com/chat/completions', auth: 'Bearer sk-typed-secret-wxyz' });
    });

    it('带 id 但该行密文解不开：直接报错，不换成使用中配置的密钥发出去', async () => {
      const broken = dbRow({ apiKeyCipher: encryptSecret('sk-broken-secret', 'rotated-secret') });
      rows = [broken];
      await withInUseRow();

      const result = await service.test({ id: broken.id });

      expect(result).toMatchObject({ ok: false, latencyMs: 0, message: expect.stringContaining('无法解密') });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('带 id 但该行没有密钥 / 行不存在：直接报错，不回落到使用中配置的密钥', async () => {
      const blank = dbRow({ name: '空密钥', apiKeyCipher: '', apiKeyLast4: '' });
      rows = [blank];
      await withInUseRow();

      await expect(service.test({ id: blank.id })).resolves.toMatchObject({ ok: false, message: expect.stringContaining('API Key') });
      await expect(service.test({ id: 999 })).resolves.toMatchObject({ ok: false, message: '配置不存在或已被删除' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('不带 id 也没给密钥：回落使用中配置时地址也用使用中配置的；入参换了地址则拒绝，密钥不出服务端', async () => {
      rows = [dbRow()];
      await withInUseRow();
      fetchMock.mockResolvedValueOnce(okResponse());

      const same = await service.test({ model: 'other-model' });
      expect(same.ok).toBe(true);
      expect(sentTo()).toMatchObject({ url: IN_USE_URL, auth: `Bearer ${IN_USE_KEY}`, body: { model: 'other-model' } });

      const hijack = await service.test({ baseUrl: 'https://evil.example.com', model: 'm' });
      expect(hijack).toMatchObject({ ok: false, latencyMs: 0, message: '接口地址与当前使用中配置不一致，已保存的 API Key 只发往该配置的地址，请重新填写 API Key 后再测试' });
      // 全程只有第一次测试发过请求，且发往的是使用中配置自己的地址
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls.every(([url]) => url === IN_USE_URL)).toBe(true);
    });

    it('使用中配置的密钥解不开：直接报错，不拿别的行的密钥顶上', async () => {
      rows = [dbRow({ name: '使用中', enabled: '1', apiKeyCipher: encryptSecret('sk-in-use-secret', 'rotated-secret') })];
      await service.refresh();

      const result = await service.test({});

      expect(result).toMatchObject({ ok: false, latencyMs: 0, message: expect.stringContaining('使用中配置的 API Key 不可用') });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('没有使用中的配置且没给密钥：提示填写 API Key，不发请求', async () => {
      rows = [dbRow()];
      await service.refresh();

      const result = await service.test({ baseUrl: 'https://api.deepseek.com', model: 'm' });

      expect(result).toMatchObject({ ok: false, latencyMs: 0, message: '当前没有使用中的配置，请填写 API Key 后再测试' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('入参地址 / 附加请求体不合法：返回具体的校验文案（不是「Business Exception」），不发请求', async () => {
      rows = [dbRow({ enabled: '1' })];
      await service.refresh();

      await expect(service.test({ baseUrl: 'ftp://x', apiKey: 'sk-typed' })).resolves.toMatchObject({
        ok: false,
        latencyMs: 0,
        message: '接口地址必须是 http(s) 开头的合法地址',
      });
      await expect(service.test({ baseUrl: 'ftp://x' })).resolves.toMatchObject({ ok: false, message: '接口地址必须是 http(s) 开头的合法地址' });
      await expect(service.test({ baseUrl: 'https://api.deepseek.com', model: 'm', apiKey: 'sk-typed', extraBody: '[1,2]' })).resolves.toMatchObject({
        ok: false,
        message: '附加请求体必须是 JSON 对象（不能是数组或标量）',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('失败信息脱敏且带状态码，不回显密钥', async () => {
      await service.refresh();
      fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid key sk-env-secret' } }) } as unknown as Response);

      const failed = await service.test({ baseUrl: 'https://api.deepseek.com', model: 'm', apiKey: 'sk-env-secret' });

      expect(failed.ok).toBe(false);
      expect(failed.message).toContain('HTTP 401');
      expect(failed.message).not.toContain('sk-env-secret');
    });
  });
});
