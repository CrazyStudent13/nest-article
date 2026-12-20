import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import type { AuditAiConfigItem, SaveAuditAiConfigPayload, TestAuditAiConfigPayload, TestAuditAiConfigResult } from '@nest-article/shared';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { PostAiAuditConfigEntity } from '../entities/ai-config.entity';
import { decryptSecret, encryptSecret, maskSecret } from './ai-config.crypto';

/**
 * 运行时真正生效的 AI 接入配置（密钥为明文，只在服务端内存里用，不对外返回）
 * AI 配置只在管理端维护（多行表，取「使用中」那一行），不再读取环境变量；没有使用中的行就是未启用。
 */
export interface EffectiveAiAuditConfig {
  enabled: boolean;
  /** db = 数据库里有配置（不论是否启用）；none = 未配置 */
  source: 'db' | 'none';
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  extraBody: string;
  maxInputChars: number;
  pollMs: number;
}

const DEFAULT_TIMEOUT_MS = 60000;
const DEFAULT_MAX_INPUT_CHARS = 20000;
const DEFAULT_POLL_MS = 15000;
const TEST_TIMEOUT_CAP_MS = 15000;
const ERROR_MESSAGE_MAX_CHARS = 300;

/** 数值区间校验：数据库配置与接口入参共用，避免填进离谱的值把后台轮询/请求拖垮 */
const clampNumber = (value: unknown, fallback: number, min: number, max: number): number => {
  const num = Number(value);
  return Number.isFinite(num) && num >= min && num <= max ? Math.round(num) : fallback;
};

/** 接口地址校验：只允许 http/https，去掉末尾斜杠 */
const normalizeBaseUrl = (value: string): string => {
  const baseUrl = String(value || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return '';
  if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
    throw new BusinessException(400, '接口地址必须是 http(s) 开头的合法地址');
  }
  return baseUrl;
};

/** 附加请求体校验：空串合法；否则必须是 JSON 对象（与配置装配处的口径一致，数组/标量不行） */
const normalizeExtraBody = (value: unknown): string => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BusinessException(400, '附加请求体必须是合法的 JSON 对象');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BusinessException(400, '附加请求体必须是 JSON 对象（不能是数组或标量）');
  }
  return JSON.stringify(parsed);
};

/** 取异常上给用户看的文案：BusinessException 的文案在 msg 上（它的 message 是固定串「Business Exception」），普通 Error 在 message 上 */
const errorText = (error: unknown, fallback: string): string => {
  const err = error as { msg?: string; message?: string } | null;
  return err?.msg || err?.message || fallback;
};

@Injectable()
export class AiAuditConfigService implements OnModuleInit {
  private readonly logger = new Logger(AiAuditConfigService.name);

  /** 运行时缓存：启动时与保存后刷新；未刷新前按「未配置」处理（进程刚起时的安全默认） */
  private cache: EffectiveAiAuditConfig | null = null;

  constructor(
    private readonly nestConfigService: ConfigService,
    @InjectRepository(PostAiAuditConfigEntity)
    private readonly configRepo: Repository<PostAiAuditConfigEntity>,
  ) {}

  async onModuleInit() {
    await this.refresh();
  }

  /**
   * 同步读取当前生效配置：Provider / Analyzer / Worker / 审核服务都走这里。
   * 缓存由 onModuleInit 与配置维护接口维护，因此热更新不需要重启。
   */
  getSync(): EffectiveAiAuditConfig {
    return this.cache ?? this.disabledConfig();
  }

  /** 重新加载「使用中」的配置行（启动、保存、启停、删除、后台轮询时调用） */
  async refresh(): Promise<EffectiveAiAuditConfig> {
    let row: PostAiAuditConfigEntity | null = null;
    try {
      // 正常同一时间只有一行使用中；数据被手工改乱时以最后修改的一行为准
      row = await this.configRepo.findOne({ where: { enabled: '1' }, order: { updateTime: 'DESC', id: 'DESC' } });
    } catch (error) {
      // 读库失败不阻塞审核链路：按未配置处理，只记日志（不输出密钥）
      this.logger.error(`读取 AI 接入配置失败，按未配置处理：${(error as Error)?.message ?? error}`);
      this.cache = this.disabledConfig();
      return this.cache;
    }
    this.cache = row ? this.fromRow(row) : this.disabledConfig();
    return this.cache;
  }

  /** 管理端表格：全部配置行（密钥只给掩码），使用中的排最前 */
  async list(): Promise<AuditAiConfigItem[]> {
    const rows = await this.configRepo.find({ order: { enabled: 'DESC', updateTime: 'DESC', id: 'DESC' } });
    return rows.map((row) => this.toItemView(row));
  }

  /** 新建配置；enabled=true 时其它行自动停用，立即热生效 */
  async create(dto: SaveAuditAiConfigPayload, username: string): Promise<AuditAiConfigItem> {
    const data = this.prepareInput(dto, null);
    const saved = await this.switchInTransaction(async (manager) => {
      if (data.enabled) {
        await manager.update(PostAiAuditConfigEntity, { enabled: '1' }, { enabled: '0' });
      }
      return manager.save(
        PostAiAuditConfigEntity,
        manager.create(PostAiAuditConfigEntity, {
          name: data.name,
          enabled: data.enabled ? '1' : '0',
          baseUrl: data.baseUrl,
          model: data.model,
          apiKeyCipher: data.apiKeyCipher,
          apiKeyLast4: data.apiKeyLast4,
          timeoutMs: data.timeoutMs,
          extraBody: data.extraBody,
          maxInputChars: data.maxInputChars,
          pollMs: data.pollMs,
          updateBy: username || '',
        }),
      );
    });
    await this.refresh();
    return this.toItemView(saved);
  }

  /** 编辑配置：apiKey 留空沿用旧密钥；enabled=true 时其它行自动停用 */
  async update(id: number, dto: SaveAuditAiConfigPayload, username: string): Promise<AuditAiConfigItem> {
    const saved = await this.switchInTransaction(async (manager, rows) => {
      const existing = this.pickRow(rows, id);
      const data = this.prepareInput(dto, existing);
      if (data.enabled && existing.enabled !== '1') {
        await manager.update(PostAiAuditConfigEntity, { enabled: '1' }, { enabled: '0' });
      }
      Object.assign(existing, {
        name: data.name,
        enabled: data.enabled ? '1' : '0',
        baseUrl: data.baseUrl,
        model: data.model,
        apiKeyCipher: data.apiKeyCipher,
        apiKeyLast4: data.apiKeyLast4,
        timeoutMs: data.timeoutMs,
        extraBody: data.extraBody,
        maxInputChars: data.maxInputChars,
        pollMs: data.pollMs,
        updateBy: username || '',
      });
      return manager.save(PostAiAuditConfigEntity, existing);
    });
    await this.refresh();
    return this.toItemView(saved);
  }

  /** 切换「使用中」：启用一行会停用其它行；停用后没有使用中的行时 AI 关闭 */
  async setEnabled(id: number, enabled: boolean, username: string): Promise<AuditAiConfigItem> {
    const saved = await this.switchInTransaction(async (manager, rows) => {
      const row = this.pickRow(rows, id);
      if (enabled) {
        this.assertKeyUsable(row.apiKeyCipher, false);
        await manager.update(PostAiAuditConfigEntity, { enabled: '1' }, { enabled: '0' });
      }
      row.enabled = enabled ? '1' : '0';
      row.updateBy = username || '';
      return manager.save(PostAiAuditConfigEntity, row);
    });
    await this.refresh();
    return this.toItemView(saved);
  }

  /**
   * 「同一时间只有一行使用中」的切换统一在这里执行（与审核规则保存同一做法）：
   * 事务内先锁住全部配置行（SELECT … FOR UPDATE，提交即释放），停用其它行与本行的写入都放在同一事务里，
   * 并发的新建 / 编辑 / 启停在这里排队串行，后到的等先到的提交后才读各行状态，不会各切各的留下两行使用中。
   * 表里一行都没有时锁不住「不存在的行」，两个并发新建仍可能同时插入：由 InnoDB 的间隙锁互斥兜底，一方报错回滚。
   * 运行时缓存在事务提交之后由调用方 refresh。
   */
  private async switchInTransaction<T>(work: (manager: EntityManager, rows: PostAiAuditConfigEntity[]) => Promise<T>): Promise<T> {
    return this.configRepo.manager.transaction(async (manager) => {
      const rows = await manager.find(PostAiAuditConfigEntity, { lock: { mode: 'pessimistic_write' } });
      return work(manager, rows);
    });
  }

  /** 从锁住的全部配置行里取出目标行 */
  private pickRow(rows: PostAiAuditConfigEntity[], id: number): PostAiAuditConfigEntity {
    const row = rows.find((item) => item.id === id);
    if (!row) {
      throw new BusinessException(400, '配置不存在或已被删除');
    }
    return row;
  }

  /** 删除配置行（删掉使用中的那行时 AI 关闭） */
  async remove(id: number): Promise<void> {
    await this.findRowOrFail(id);
    await this.configRepo.delete({ id });
    await this.refresh();
  }

  /** 校验并归一化新建 / 编辑入参；existing 为空表示新建 */
  private prepareInput(dto: SaveAuditAiConfigPayload, existing: PostAiAuditConfigEntity | null) {
    const name = String(dto.name ?? '').trim();
    if (!name) {
      throw new BusinessException(400, '请填写配置名称');
    }
    if (name.length > 30) {
      throw new BusinessException(400, '配置名称最多 30 个字');
    }
    const baseUrl = normalizeBaseUrl(String(dto.baseUrl ?? ''));
    const model = String(dto.model ?? '').trim();
    if (!baseUrl || !model) {
      throw new BusinessException(400, '接口地址与模型都要填写');
    }
    const extraBody = normalizeExtraBody(dto.extraBody);
    const timeoutMs = clampNumber(dto.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 300000);
    const maxInputChars = clampNumber(dto.maxInputChars, DEFAULT_MAX_INPUT_CHARS, 1000, 100000);
    const pollMs = clampNumber(dto.pollMs, DEFAULT_POLL_MS, 5000, 3600000);

    // 启停以列表行操作为准：编辑时不传 enabled 保持原状态；新建不传默认停用
    const enabled = dto.enabled === undefined ? existing?.enabled === '1' : Boolean(dto.enabled);
    const submittedKey = String(dto.apiKey ?? '').trim();
    let apiKeyCipher = existing?.apiKeyCipher ?? '';
    let apiKeyLast4 = existing?.apiKeyLast4 ?? '';
    if (dto.clearApiKey) {
      apiKeyCipher = '';
      apiKeyLast4 = '';
    } else if (submittedKey) {
      apiKeyCipher = encryptSecret(submittedKey, this.encryptionSecret());
      apiKeyLast4 = submittedKey.slice(-4);
    }
    if (enabled) {
      this.assertKeyUsable(apiKeyCipher, !!submittedKey && !dto.clearApiKey);
    }
    return { name, enabled, baseUrl, model, apiKeyCipher, apiKeyLast4, timeoutMs, extraBody, maxInputChars, pollMs };
  }

  /**
   * 启用前校验密钥可用：必须有密钥；沿用旧密文时先解密试一次
   * （例如轮换过 JWT_SECRETKEY 之后旧密文失效），避免「启用了但实际没生效」
   */
  private assertKeyUsable(apiKeyCipher: string, reentered: boolean): void {
    if (!apiKeyCipher) {
      throw new BusinessException(400, '启用配置前需要填写 API Key');
    }
    if (reentered) {
      return;
    }
    try {
      decryptSecret(apiKeyCipher, this.encryptionSecret());
    } catch {
      throw new BusinessException(400, '已保存的 API Key 无法解密（服务端密钥可能轮换过），请重新填写 API Key 后再启用');
    }
  }

  private async findRowOrFail(id: number): Promise<PostAiAuditConfigEntity> {
    const row = await this.configRepo.findOne({ where: { id } });
    if (!row) {
      throw new BusinessException(400, '配置不存在或已被删除');
    }
    return row;
  }

  /** 管理端表格行：密钥只给掩码（解不开按未配置处理，不回显密文、不抛错） */
  private toItemView(row: PostAiAuditConfigEntity): AuditAiConfigItem {
    let apiKey = '';
    if (row.apiKeyCipher) {
      try {
        apiKey = decryptSecret(row.apiKeyCipher, this.encryptionSecret());
      } catch {
        apiKey = '';
      }
    }
    return {
      id: row.id,
      name: row.name || '',
      enabled: row.enabled === '1',
      provider: this.providerLabel(row.baseUrl),
      baseUrl: row.baseUrl || '',
      model: row.model || '',
      apiKeyConfigured: !!apiKey,
      apiKeyMasked: maskSecret(apiKey),
      timeoutMs: clampNumber(row.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 300000),
      extraBody: row.extraBody ?? '',
      maxInputChars: clampNumber(row.maxInputChars, DEFAULT_MAX_INPUT_CHARS, 1000, 100000),
      pollMs: clampNumber(row.pollMs, DEFAULT_POLL_MS, 5000, 3600000),
      updateBy: row.updateBy || '',
      updateTime: row.updateTime ? new Date(row.updateTime).toISOString() : '',
    };
  }

  /**
   * 测试连接：密钥与接口地址必须同源——已保存的密钥只发往它自己那一行（或使用中配置）保存的地址；只发一次最小请求，错误信息脱敏
   * - 入参带了 apiKey：用入参的密钥，只发往入参的地址（地址留空时取所选来源保存的地址，发出去的是本次填写的密钥）
   * - 入参只带 id：用该行已保存的密钥，只能发往该行保存的地址；入参地址与该行不一致时要求重新填写密钥
   * - 都没带：回落当前使用中的配置，地址同样只用该配置的
   * - 行不存在、没有密钥或密文解不开时直接报错，不换成别的密钥发出去
   * 模型 / 附加请求体 / 超时：入参优先，没传的取指定行，再回落使用中配置
   */
  async test(input: TestAuditAiConfigPayload = {}): Promise<TestAuditAiConfigResult> {
    const fail = (message: string): TestAuditAiConfigResult => ({ ok: false, latencyMs: 0, message });
    const inputId = Number(input.id) > 0 ? Number(input.id) : null;
    let sourceRow: PostAiAuditConfigEntity | null = null;
    if (inputId) {
      sourceRow = await this.configRepo.findOne({ where: { id: inputId } });
      if (!sourceRow) {
        return fail('配置不存在或已被删除');
      }
    }
    const effective = this.getSync();
    const submittedKey = String(input.apiKey ?? '').trim();
    let submittedBaseUrl = String(input.baseUrl ?? '').trim();
    try {
      submittedBaseUrl = normalizeBaseUrl(submittedBaseUrl);
    } catch (error) {
      return fail(errorText(error, '接口地址不合法'));
    }

    // 密钥来源决定地址：已保存的密钥绝不发往别处
    let apiKey = '';
    let baseUrl = '';
    if (submittedKey) {
      apiKey = submittedKey;
      baseUrl = submittedBaseUrl || normalizeBaseUrlSafe(sourceRow?.baseUrl ?? '') || effective.baseUrl;
    } else if (sourceRow) {
      if (!sourceRow.apiKeyCipher) {
        return fail('该配置还没有保存 API Key，请填写后再测试');
      }
      try {
        apiKey = decryptSecret(sourceRow.apiKeyCipher, this.encryptionSecret());
      } catch {
        return fail('该配置已保存的 API Key 无法解密（服务端密钥可能轮换过），请重新填写 API Key 后再测试');
      }
      baseUrl = normalizeBaseUrlSafe(sourceRow.baseUrl);
      if (submittedBaseUrl && submittedBaseUrl !== baseUrl) {
        return fail('接口地址与该配置已保存的不一致，已保存的 API Key 只发往它原来的地址，请重新填写 API Key 后再测试');
      }
    } else if (effective.source === 'none') {
      return fail('当前没有使用中的配置，请填写 API Key 后再测试');
    } else if (!effective.apiKey) {
      return fail('使用中配置的 API Key 不可用（未填写或无法解密），请重新填写 API Key 后再测试');
    } else {
      baseUrl = effective.baseUrl;
      if (submittedBaseUrl && submittedBaseUrl !== baseUrl) {
        return fail('接口地址与当前使用中配置不一致，已保存的 API Key 只发往该配置的地址，请重新填写 API Key 后再测试');
      }
      apiKey = effective.apiKey;
    }
    if (!apiKey) {
      return fail('未配置 API Key，无法测试');
    }
    const model = String(input.model ?? '').trim() || sourceRow?.model || effective.model;
    if (!baseUrl || !model) {
      return fail('接口地址与模型都要填写后才能测试');
    }
    let extraBody: Record<string, unknown> = {};
    try {
      const extraText = input.extraBody !== undefined && input.extraBody !== null
        ? normalizeExtraBody(input.extraBody)
        : normalizeExtraBody(sourceRow?.extraBody ?? effective.extraBody);
      extraBody = extraText ? JSON.parse(extraText) : {};
    } catch (error) {
      return fail(errorText(error, '附加请求体不合法'));
    }
    const timeoutMs = Math.min(
      clampNumber(sourceRow?.timeoutMs ?? effective.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 300000),
      TEST_TIMEOUT_CAP_MS,
    );
    const startedAt = Date.now();
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
          max_tokens: 8,
          ...extraBody,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return { ok: false, latencyMs, message: this.sanitize(`模型接口返回 HTTP ${response.status}${await this.readUpstreamError(response, apiKey)}`, apiKey) };
      }
      return { ok: true, latencyMs, message: '连接成功，模型返回正常' };
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const message = (error as { name?: string })?.name === 'TimeoutError' ? `请求超时（${timeoutMs}ms）` : `请求失败：${(error as Error)?.message ?? error}`;
      return { ok: false, latencyMs, message: this.sanitize(message, apiKey) };
    }
  }

  /** 接口地址推导厂商展示名（与审核规则页的既有口径一致） */
  providerLabel(baseUrl: string): string {
    if (!baseUrl) return '—';
    return /deepseek/i.test(baseUrl) ? 'DeepSeek' : 'OpenAI 兼容';
  }

  /** 未配置（数据库没有配置行）：AI 关闭，只提供默认数值供表单回显 */
  private disabledConfig(): EffectiveAiAuditConfig {
    return {
      enabled: false,
      source: 'none',
      baseUrl: '',
      model: '',
      apiKey: '',
      timeoutMs: DEFAULT_TIMEOUT_MS,
      extraBody: '',
      maxInputChars: DEFAULT_MAX_INPUT_CHARS,
      pollMs: DEFAULT_POLL_MS,
    };
  }

  private fromRow(row: PostAiAuditConfigEntity): EffectiveAiAuditConfig {
    let apiKey = '';
    if (row.apiKeyCipher) {
      try {
        apiKey = decryptSecret(row.apiKeyCipher, this.encryptionSecret());
      } catch (error) {
        // 密文解不开（如轮换了 JWT_SECRETKEY）：按未配置处理并提示到日志，不回显密文
        this.logger.error(`AI 接入配置里的密钥解密失败，请在管理端重新填写：${(error as Error)?.message ?? error}`);
      }
    }
    const enabled = row.enabled === '1' && !!apiKey;
    return {
      enabled,
      source: 'db',
      baseUrl: normalizeBaseUrlSafe(row.baseUrl),
      model: row.model || '',
      apiKey,
      timeoutMs: clampNumber(row.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 300000),
      extraBody: row.extraBody ?? '',
      maxInputChars: clampNumber(row.maxInputChars, DEFAULT_MAX_INPUT_CHARS, 1000, 100000),
      pollMs: clampNumber(row.pollMs, DEFAULT_POLL_MS, 5000, 3600000),
    };
  }

  /** 加密密钥：固定由 JWT_SECRETKEY 派生（启动必填项，无需新增部署配置；轮换后需在管理端重填密钥） */
  private encryptionSecret(): string {
    const secret = String(this.nestConfigService.get('jwt.secretkey') || '');
    if (!secret) {
      throw new BusinessException(500, '服务端缺少 JWT_SECRETKEY，无法加密保存 AI 密钥');
    }
    return secret;
  }

  private sanitize(text: string, apiKey: string): string {
    const singleLine = text.replace(/\s+/g, ' ').trim().slice(0, ERROR_MESSAGE_MAX_CHARS);
    return apiKey ? singleLine.split(apiKey).join('***') : singleLine;
  }

  private async readUpstreamError(response: Response, apiKey: string): Promise<string> {
    try {
      const data = (await response.json()) as { error?: { message?: unknown } };
      const message = data?.error?.message;
      return typeof message === 'string' && message.trim() ? `：${this.sanitize(message, apiKey)}` : '';
    } catch {
      return '';
    }
  }
}

/** 保存时校验用（抛错）；读取旧配置时不能因为历史脏数据把服务拖挂，这里静默回落到空串 */
const normalizeBaseUrlSafe = (value: string): string => {
  try {
    return normalizeBaseUrl(value);
  } catch {
    return '';
  }
};
