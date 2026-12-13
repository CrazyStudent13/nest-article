import { AiAuditConfigService } from './ai-config.service';
import type { PostAiAuditConfigEntity } from '../entities/ai-config.entity';
import { encryptSecret } from './ai-config.crypto';

/**
 * AI 接入配置（多行表）：
 * - 每行一套 接口地址 / 模型 / 密钥 / 高级参数，同一时间只有一行「使用中」，运行时取这一行
 * - 管理端视图只回显掩码，明文密钥永远不出服务端
 * - 新建 / 编辑 / 启停 / 删除都会刷新运行时缓存，热生效
 * - test() 用 mock fetch 覆盖指定行密钥、入参覆盖、失败脱敏
 * 仓储与配置服务全部 mock（内存行数组模拟表），不发真实请求
 */
describe('AiAuditConfigService', () => {
  const configService = { get: jest.fn() };
  const configRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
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
    configRepo.save.mockImplementation(async (row: PostAiAuditConfigEntity) => {
      if (!rows.includes(row)) {
        rows.push(row);
      }
      return row;
    });
    configRepo.delete.mockImplementation(async ({ id }: { id: number }) => {
      const before = rows.length;
      rows = rows.filter((row) => row.id !== id);
      return { affected: before - rows.length };
    });
    configRepo.update.mockImplementation(async (where: Record<string, unknown>, patch: Partial<PostAiAuditConfigEntity>) => {
      rows.filter(matches(where)).forEach((row) => Object.assign(row, patch));
      return { affected: rows.length };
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

  it('测试连接：带 id 时用该行已保存的密钥；入参字段覆盖行内值', async () => {
    const row = dbRow();
    rows = [row];
    fetchMock.mockResolvedValueOnce(okResponse());

    const result = await service.test({ id: row.id, baseUrl: 'https://api.other.com', model: 'other-model' });

    expect(result.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.other.com/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-db-secret-abcd');
    expect(JSON.parse(String(init.body)).model).toBe('other-model');
  });

  it('测试连接：失败信息脱敏且带状态码；未配置密钥时直接提示不发请求', async () => {
    await service.refresh();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid key sk-env-secret' } }) } as unknown as Response);

    const failed = await service.test({ baseUrl: 'https://api.deepseek.com', model: 'm', apiKey: 'sk-env-secret' });
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('HTTP 401');
    expect(failed.message).not.toContain('sk-env-secret');

    const noKey = await service.test({ baseUrl: 'https://api.deepseek.com', model: 'm' });
    expect(noKey).toMatchObject({ ok: false, message: expect.stringContaining('API Key') });
  });
});
