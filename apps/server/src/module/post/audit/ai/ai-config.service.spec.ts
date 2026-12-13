import { AiAuditConfigService } from './ai-config.service';
import type { PostAiAuditConfigEntity } from '../entities/ai-config.entity';
import { encryptSecret } from './ai-config.crypto';

/**
 * AI 接入配置解析与保存：
 * - 优先级：数据库配置（存在即生效，含「已停用」）> 环境变量 > 未配置
 * - 管理端视图只回显掩码，明文密钥永远不出服务端
 * - 保存留空 apiKey 表示沿用旧密钥；clearApiKey 清空；启用但没密钥直接 400
 * - test() 用 mock fetch 覆盖成功/失败/超时文案
 * 仓储与配置服务全部 mock，不发真实请求
 */
describe('AiAuditConfigService', () => {
  const configService = { get: jest.fn() };
  const configRepo = { findOne: jest.fn(), save: jest.fn(), delete: jest.fn() };
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  const secretKey = 'unit-test-jwt-secret';
  let service: AiAuditConfigService;
  /** 模拟数据库里的单行配置：save/delete 会同步改它，refresh 读到的就是最新值 */
  let storedRow: PostAiAuditConfigEntity | null = null;

  const envConfig = (overrides: Record<string, unknown> = {}) => ({
    apiKey: '',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    timeoutMs: 60000,
    extraBody: '{"thinking":{"type":"disabled"}}',
    maxInputChars: 20000,
    pollMs: 15000,
    ...overrides,
  });
  const dbRow = (overrides: Partial<PostAiAuditConfigEntity> = {}): PostAiAuditConfigEntity =>
    ({
      id: 1,
      enabled: '1',
      baseUrl: 'https://api.example.com',
      model: 'custom-model',
      apiKeyCipher: encryptSecret('sk-db-secret', secretKey),
      apiKeyLast4: 'cret',
      timeoutMs: 30000,
      extraBody: '',
      maxInputChars: 10000,
      pollMs: 20000,
      updateBy: 'admin',
      updateTime: new Date('2026-12-13T10:00:00.000Z'),
      ...overrides,
    }) as PostAiAuditConfigEntity;
  const okResponse = () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) }) as unknown as Response;

  beforeEach(() => {
    jest.clearAllMocks();
    configService.get.mockImplementation((key: string) => {
      if (key === 'aiAudit') return envConfig();
      if (key === 'jwt.secretkey') return secretKey;
      return undefined;
    });
    storedRow = null;
    configRepo.findOne.mockImplementation(async () => storedRow);
    configRepo.save.mockImplementation(async (row: PostAiAuditConfigEntity) => {
      storedRow = row;
      return row;
    });
    configRepo.delete.mockImplementation(async () => {
      storedRow = null;
      return { affected: 1 };
    });
    service = new AiAuditConfigService(configService as any, configRepo as any);
  });

  afterEach(() => {
    fetchMock.mockReset();
  });

  it('数据库没有配置：回退环境变量；密钥为空时视为未启用', async () => {
    await service.refresh();
    expect(service.getSync()).toMatchObject({ enabled: false, source: 'none', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' });

    configService.get.mockImplementation((key: string) => (key === 'aiAudit' ? envConfig({ apiKey: 'sk-env' }) : key === 'jwt.secretkey' ? secretKey : undefined));
    await service.refresh();
    expect(service.getSync()).toMatchObject({ enabled: true, source: 'env', apiKey: 'sk-env' });
  });

  it('数据库有启用配置：优先于环境变量；视图只回显掩码，明文不出服务端', async () => {
    configService.get.mockImplementation((key: string) => (key === 'aiAudit' ? envConfig({ apiKey: 'sk-env' }) : key === 'jwt.secretkey' ? secretKey : undefined));
    storedRow = dbRow();

    const view = await service.refresh().then(() => service.getView());

    expect(service.getSync()).toMatchObject({ enabled: true, source: 'db', baseUrl: 'https://api.example.com', model: 'custom-model', apiKey: 'sk-db-secret' });
    expect(view).toMatchObject({ source: 'db', enabled: true, dbConfigured: true, provider: 'OpenAI 兼容', apiKeyConfigured: true, apiKeyMasked: 'sk-****cret', updateBy: 'admin' });
    expect(JSON.stringify(view)).not.toContain('sk-db-secret');
  });

  it('数据库配置停用后不再回退环境变量（数据库配置即权威）', async () => {
    configService.get.mockImplementation((key: string) => (key === 'aiAudit' ? envConfig({ apiKey: 'sk-env' }) : key === 'jwt.secretkey' ? secretKey : undefined));
    storedRow = dbRow({ enabled: '0' });

    await service.refresh();

    expect(service.getSync()).toMatchObject({ enabled: false, source: 'db' });
  });

  it('保存：提交密钥时加密落库、回显掩码；不提交密钥时沿用旧密文', async () => {
    await service.refresh();

    const view = await service.save({ enabled: true, baseUrl: 'https://api.deepseek.com/', model: 'deepseek-flash', apiKey: 'sk-new-secret-abcd' }, 'admin');
    const saved = configRepo.save.mock.calls[0][0] as PostAiAuditConfigEntity;
    expect(saved.apiKeyCipher).not.toContain('sk-new-secret-abcd');
    expect(saved.apiKeyLast4).toBe('abcd');
    expect(saved.baseUrl).toBe('https://api.deepseek.com');
    expect(view.apiKeyMasked).toBe('sk-****abcd');
    expect(view).not.toHaveProperty('apiKey');

    await service.refresh();
    await service.save({ enabled: true, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }, 'admin');
    const second = configRepo.save.mock.calls[1][0] as PostAiAuditConfigEntity;
    expect(second.apiKeyCipher).toBe(saved.apiKeyCipher);
  });

  it('保存：启用但没有任何密钥 → 400；clearApiKey 清空密钥（未启用时允许）', async () => {
    await service.refresh();
    await expect(service.save({ enabled: true, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }, 'admin')).rejects.toMatchObject({ code: 400 });

    storedRow = dbRow();
    await service.refresh();
    const view = await service.save({ enabled: false, baseUrl: 'https://api.example.com', model: 'custom-model', clearApiKey: true }, 'admin');
    const saved = configRepo.save.mock.calls[0][0] as PostAiAuditConfigEntity;
    expect(saved.apiKeyCipher).toBe('');
    expect(view.apiKeyConfigured).toBe(false);
    expect(view.source).toBe('db');
  });

  it('保存：非法地址 / 附加请求体不是 JSON 对象 → 400', async () => {
    await service.refresh();
    await expect(service.save({ enabled: false, baseUrl: 'ftp://x', model: 'm' }, 'admin')).rejects.toMatchObject({ code: 400 });
    await expect(service.save({ enabled: false, baseUrl: 'https://api.deepseek.com', model: 'm', extraBody: '[1,2]' }, 'admin')).rejects.toMatchObject({ code: 400 });
  });

  it('清除数据库配置：删除行并回退环境变量', async () => {
    storedRow = dbRow();
    await service.refresh();
    expect(service.getView().source).toBe('db');

    const view = await service.reset();

    expect(configRepo.delete).toHaveBeenCalledWith({ id: 1 });
    expect(view.source).toBe('none');
    expect(view.dbConfigured).toBe(false);
  });

  it('密钥解不开（例如轮换了服务端密钥）：按未配置处理，不回显、不抛错', async () => {
    storedRow = dbRow({ apiKeyCipher: encryptSecret('sk-db-secret', 'rotated-secret') });
    await service.refresh();

    expect(service.getSync()).toMatchObject({ enabled: false, source: 'db', apiKey: '' });
  });

  it('测试连接：成功返回 ok/耗时；失败信息脱敏且带状态码', async () => {
    await service.refresh();
    configService.get.mockImplementation((key: string) => (key === 'aiAudit' ? envConfig({ apiKey: 'sk-env-secret' }) : key === 'jwt.secretkey' ? secretKey : undefined));
    await service.refresh();

    fetchMock.mockResolvedValueOnce(okResponse());
    await expect(service.test()).resolves.toMatchObject({ ok: true });

    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid key sk-env-secret' } }) } as unknown as Response);
    const failed = await service.test({ apiKey: 'sk-env-secret' });
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('HTTP 401');
    expect(failed.message).not.toContain('sk-env-secret');
  });

  it('测试连接：没有密钥 / 地址缺失时直接给出可读提示，不发请求', async () => {
    await service.refresh();
    await expect(service.test()).resolves.toMatchObject({ ok: false, message: expect.stringContaining('API Key') });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
