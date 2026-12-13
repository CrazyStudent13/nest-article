import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuditChatMessage } from './prompt.builder';

/**
 * OpenAI 兼容的对话接口适配（chat/completions）
 * 只依赖通用字段（model / messages / response_format / max_tokens），不含任何厂商专有逻辑；
 * 以后换本地部署的模型时只改配置里的接口地址、模型名与附加请求体（AI_AUDIT_EXTRA_BODY），这里不用动
 */

/** 单次请求的输出上限：结论是一小段 JSON，足够用，也能挡住异常的长输出 */
export const DEFAULT_MAX_TOKENS = 2048;

/** 请求超时兜底值（毫秒）：配置缺失或非法时使用 */
const DEFAULT_TIMEOUT_MS = 60000;

/** 接口报错信息的保留长度（ai_error 列长 500，这里先粗截一次） */
const ERROR_MESSAGE_MAX_CHARS = 200;

/** 中止请求的错误名：AbortSignal.timeout 超时为 TimeoutError，其余原因为 AbortError */
const ABORT_ERROR_NAMES = new Set(['TimeoutError', 'AbortError']);

/** 是否为请求被中止（含超时）：undici 有时把真实原因包在 cause 里，沿 cause 链向下找 */
const isAbortError = (error: unknown): boolean => {
  let current = error;
  for (let depth = 0; current && typeof current === 'object' && depth < 5; depth++) {
    if (ABORT_ERROR_NAMES.has((current as { name?: unknown }).name as string)) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
};

/** 错误文本规整：压成单行、限长，并把上游回显的密钥替换掉 */
const sanitizeErrorText = (text: string, apiKey = ''): string => {
  const singleLine = text.replace(/\s+/g, ' ').trim().slice(0, ERROR_MESSAGE_MAX_CHARS);
  return apiKey ? singleLine.split(apiKey).join('***') : singleLine;
};

/** 网络层错误的一句话描述：fetch failed 本身没有信息量，带上 cause 里的错误码与原因 */
const describeNetworkError = (error: unknown): string => {
  const err = error as { message?: string; cause?: { message?: string; code?: string } } | null;
  const cause = err?.cause;
  const detail = cause?.code ? `${cause.code}${cause.message ? ` ${cause.message}` : ''}` : '';
  const message = detail ? `${(err?.message ?? '请求失败').trim() || '请求失败'}（${detail}）` : err?.message || String(error);
  return sanitizeErrorText(message);
};

@Injectable()
export class AuditAiProvider {
  constructor(private readonly nestConfigService: ConfigService) {}

  /**
   * 调一次对话接口，返回首条回复的正文
   * 接口报错、超时、空内容、响应结构异常一律抛错；错误信息里不含密钥与文章内容，可直接写入 ai_error 与日志
   * @param messages 对话消息（system / user）
   */
  async chat(messages: AuditChatMessage[]): Promise<string> {
    const ai = this.nestConfigService.get<Record<string, any>>('aiAudit') || {};
    const apiKey = String(ai.apiKey || '');
    const baseUrl = String(ai.baseUrl || '').replace(/\/+$/, '');
    const timeoutMs = Number(ai.timeoutMs) > 0 ? Number(ai.timeoutMs) : DEFAULT_TIMEOUT_MS;

    const body: Record<string, unknown> = {
      // 以下两项是默认值，可被附加参数覆盖（如换用的模型不支持 json_object）
      max_tokens: DEFAULT_MAX_TOKENS,
      response_format: { type: 'json_object' },
      ...this.parseExtraBody(ai.extraBody),
      // 以下三项由代码掌控，附加参数不能覆盖：模型名取自配置；本实现只解析整段 JSON，不走流式
      model: String(ai.model || ''),
      messages,
      stream: false,
    };

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        // 单次请求超时：模型服务无响应时不能拖住后台轮询
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new Error(isAbortError(error) ? `模型接口请求超时（${timeoutMs}ms）` : `模型接口请求失败：${describeNetworkError(error)}`);
    }

    if (!response.ok) {
      throw new Error(`模型接口返回 HTTP ${response.status}${await this.readUpstreamError(response, apiKey)}`);
    }

    let data: { choices?: Array<{ message?: { content?: unknown }; finish_reason?: string }> };
    try {
      data = await response.json();
    } catch (error) {
      // 超时信号对读响应体同样生效
      throw new Error(isAbortError(error) ? `模型接口请求超时（${timeoutMs}ms）` : '模型接口的响应不是合法 JSON');
    }
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      // JSON 模式下偶发只返回空白；带上 finish_reason 方便区分输出被截断还是空输出
      throw new Error(`模型未返回有效内容（finish_reason=${choice?.finish_reason ?? '未知'}）`);
    }
    return content;
  }

  /**
   * 取接口报错里的说明（OpenAI 兼容格式为 error.message），取不到返回空串；密钥若被回显则替换掉
   */
  private async readUpstreamError(response: Response, apiKey: string): Promise<string> {
    try {
      const data = await response.json();
      const message = (data as { error?: { message?: unknown } })?.error?.message;
      return typeof message === 'string' && message.trim() ? `：${sanitizeErrorText(message, apiKey)}` : '';
    } catch {
      return '';
    }
  }

  /**
   * 解析附加请求体：启动时已校验过是 JSON 对象，这里是兜底（配置被运行时改坏时报出明确的错，而不是静默丢掉）
   */
  private parseExtraBody(value: unknown): Record<string, unknown> {
    if (value === undefined || value === null || value === '') {
      return {};
    }
    let parsed: unknown = value;
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value);
      } catch {
        parsed = null;
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('AI_AUDIT_EXTRA_BODY 必须是合法的 JSON 对象');
    }
    return parsed as Record<string, unknown>;
  }
}
