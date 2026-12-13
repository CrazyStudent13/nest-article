import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuditAiConfigView, SaveAuditAiConfigPayload, TestAuditAiConfigPayload, TestAuditAiConfigResult } from '@nest-article/shared';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { PostAiAuditConfigEntity } from '../entities/ai-config.entity';
import { decryptSecret, encryptSecret, maskSecret } from './ai-config.crypto';

/** 运行时真正生效的 AI 接入配置（密钥为明文，只在服务端内存里用，不对外返回） */
export interface EffectiveAiAuditConfig {
  enabled: boolean;
  /** db = 数据库里有配置（不论是否启用）；env = 仅环境变量；none = 都没配 */
  source: 'db' | 'env' | 'none';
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

@Injectable()
export class AiAuditConfigService implements OnModuleInit {
  private readonly logger = new Logger(AiAuditConfigService.name);

  /** 运行时缓存：启动时与保存后刷新；未刷新前回退到环境变量（进程刚起时的安全默认） */
  private cache: EffectiveAiAuditConfig | null = null;

  /** 当前数据库里的配置行（用于回显 updateBy / updateTime 与判断「是否配置过」） */
  private dbRow: PostAiAuditConfigEntity | null = null;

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
   * 缓存由 onModuleInit 与保存接口维护，因此热更新不需要重启。
   */
  getSync(): EffectiveAiAuditConfig {
    return this.cache ?? this.fromEnv();
  }

  /** 重新加载数据库配置（启动、保存、清除、后台轮询时调用） */
  async refresh(): Promise<EffectiveAiAuditConfig> {
    let row: PostAiAuditConfigEntity | null = null;
    try {
      row = await this.configRepo.findOne({ where: { id: 1 } });
    } catch (error) {
      // 读库失败不阻塞审核链路：回退环境变量，只记日志（不输出密钥）
      this.logger.error(`读取 AI 接入配置失败，回退环境变量：${(error as Error)?.message ?? error}`);
      this.dbRow = null;
      this.cache = this.fromEnv();
      return this.cache;
    }
    this.dbRow = row;
    this.cache = row ? this.fromRow(row) : this.fromEnv();
    return this.cache;
  }

  /** 保存配置：apiKey 留空表示沿用已保存的密钥；勾选清除则清空。保存后立即热生效 */
  async save(dto: SaveAuditAiConfigPayload, username: string): Promise<AuditAiConfigView> {
    const enabled = Boolean(dto.enabled);
    const baseUrl = normalizeBaseUrl(String(dto.baseUrl ?? ''));
    const model = String(dto.model ?? '').trim();
    if (enabled && (!baseUrl || !model)) {
      throw new BusinessException(400, '启用 AI 辅助审核前需要填写接口地址与模型');
    }
    const extraBody = normalizeExtraBody(dto.extraBody);
    const timeoutMs = clampNumber(dto.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 300000);
    const maxInputChars = clampNumber(dto.maxInputChars, DEFAULT_MAX_INPUT_CHARS, 1000, 100000);
    const pollMs = clampNumber(dto.pollMs, DEFAULT_POLL_MS, 5000, 3600000);

    const existing = await this.configRepo.findOne({ where: { id: 1 } });
    let apiKeyCipher = existing?.apiKeyCipher ?? '';
    let apiKeyLast4 = existing?.apiKeyLast4 ?? '';
    const submittedKey = String(dto.apiKey ?? '').trim();
    if (dto.clearApiKey) {
      apiKeyCipher = '';
      apiKeyLast4 = '';
    } else if (submittedKey) {
      apiKeyCipher = encryptSecret(submittedKey, this.encryptionSecret());
      apiKeyLast4 = submittedKey.slice(-4);
    }
    // 启用时校验已保存的密钥能否解开（例如轮换过 JWT_SECRETKEY 之后旧密文失效），避免「填了启用但实际没生效」
    if (enabled && !submittedKey && !dto.clearApiKey && apiKeyCipher) {
      try {
        decryptSecret(apiKeyCipher, this.encryptionSecret());
      } catch {
        throw new BusinessException(400, '已保存的 API Key 无法解密（服务端密钥可能轮换过），请重新填写 API Key 后再启用');
      }
    }
    if (enabled && !apiKeyCipher && !apiKeyLast4) {
      throw new BusinessException(400, '启用 AI 辅助审核需要填写 API Key（或先保存密钥再启用）');
    }

    const row: PostAiAuditConfigEntity = {
      id: 1,
      enabled: enabled ? '1' : '0',
      baseUrl,
      model,
      apiKeyCipher,
      apiKeyLast4,
      timeoutMs,
      extraBody,
      maxInputChars,
      pollMs,
      updateBy: username || '',
      updateTime: new Date(),
    } as PostAiAuditConfigEntity;
    await this.configRepo.save(row);
    await this.refresh();
    return this.getView();
  }

  /** 清除数据库配置，回退到环境变量（部署侧仍是 env 管理模式） */
  async reset(): Promise<AuditAiConfigView> {
    await this.configRepo.delete({ id: 1 });
    await this.refresh();
    return this.getView();
  }

  /** 管理端只读视图：密钥只给掩码 */
  getView(): AuditAiConfigView {
    const effective = this.getSync();
    return {
      source: effective.source,
      enabled: effective.enabled,
      dbConfigured: !!this.dbRow,
      provider: this.providerLabel(effective.baseUrl),
      baseUrl: effective.baseUrl,
      model: effective.model,
      apiKeyConfigured: !!effective.apiKey,
      apiKeyMasked: maskSecret(effective.apiKey),
      timeoutMs: effective.timeoutMs,
      extraBody: effective.extraBody,
      maxInputChars: effective.maxInputChars,
      pollMs: effective.pollMs,
      updateBy: this.dbRow?.updateBy ?? '',
      updateTime: this.dbRow?.updateTime ? new Date(this.dbRow.updateTime).toISOString() : '',
    };
  }

  /** 测试连接：入参留空时用当前生效配置；只发一次最小请求，错误信息脱敏 */
  async test(input: TestAuditAiConfigPayload = {}): Promise<TestAuditAiConfigResult> {
    const effective = this.getSync();
    const apiKey = String(input.apiKey ?? '').trim() || effective.apiKey;
    if (!apiKey) {
      return { ok: false, latencyMs: 0, message: '未配置 API Key，无法测试' };
    }
    let baseUrl = '';
    try {
      baseUrl = normalizeBaseUrl(input.baseUrl || effective.baseUrl);
    } catch (error) {
      return { ok: false, latencyMs: 0, message: (error as BusinessException)?.message || '接口地址不合法' };
    }
    const model = String(input.model ?? '').trim() || effective.model;
    if (!baseUrl || !model) {
      return { ok: false, latencyMs: 0, message: '接口地址与模型都要填写后才能测试' };
    }
    let extraBody: Record<string, unknown> = {};
    try {
      const extraText = normalizeExtraBody(input.extraBody ?? effective.extraBody);
      extraBody = extraText ? JSON.parse(extraText) : {};
    } catch (error) {
      return { ok: false, latencyMs: 0, message: (error as BusinessException)?.message || '附加请求体不合法' };
    }
    const timeoutMs = Math.min(effective.timeoutMs || DEFAULT_TIMEOUT_MS, TEST_TIMEOUT_CAP_MS);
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

  private fromEnv(): EffectiveAiAuditConfig {
    const ai = this.nestConfigService.get<Record<string, any>>('aiAudit') || {};
    const baseUrl = String(ai.baseUrl || '').replace(/\/+$/, '');
    const model = String(ai.model || '');
    const apiKey = String(ai.apiKey || '');
    return {
      enabled: !!(apiKey && baseUrl && model),
      source: apiKey ? 'env' : 'none',
      baseUrl,
      model,
      apiKey,
      timeoutMs: clampNumber(ai.timeoutMs, DEFAULT_TIMEOUT_MS, 1000, 300000),
      extraBody: String(ai.extraBody || ''),
      maxInputChars: clampNumber(ai.maxInputChars, DEFAULT_MAX_INPUT_CHARS, 1000, 100000),
      pollMs: clampNumber(ai.pollMs, DEFAULT_POLL_MS, 5000, 3600000),
    };
  }

  private fromRow(row: PostAiAuditConfigEntity): EffectiveAiAuditConfig {
    const env = this.fromEnv();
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
      baseUrl: normalizeBaseUrlSafe(row.baseUrl || env.baseUrl),
      model: row.model || env.model,
      apiKey,
      timeoutMs: clampNumber(row.timeoutMs, env.timeoutMs, 1000, 300000),
      extraBody: row.extraBody ?? env.extraBody,
      maxInputChars: clampNumber(row.maxInputChars, env.maxInputChars, 1000, 100000),
      pollMs: clampNumber(row.pollMs, env.pollMs, 5000, 3600000),
    };
  }

  /** 加密密钥：AI_AUDIT_SECRET 可覆盖；默认由 JWT_SECRETKEY 派生（启动必填，无需新增部署配置） */
  private encryptionSecret(): string {
    const secret = String(process.env.AI_AUDIT_SECRET || this.nestConfigService.get('jwt.secretkey') || '');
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
