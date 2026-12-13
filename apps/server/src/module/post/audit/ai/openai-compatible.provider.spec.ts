import { AuditAiProvider, DEFAULT_MAX_TOKENS } from './openai-compatible.provider';
import { buildAuditPrompt } from './prompt.builder';

/**
 * OpenAI 兼容接口适配：
 * - 请求体 = 代码掌控的三项（model / messages / stream）+ 可被附加参数覆盖的默认项（max_tokens / response_format）
 * - 成功、空内容、HTTP 错误、超时、网络错误各自给出不含密钥与正文的明确报错
 * fetch 与 AbortSignal.timeout 全部 mock，不发真实请求
 */
describe('AuditAiProvider', () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  const timeoutMock = jest.spyOn(AbortSignal, 'timeout');
  const configService = { getSync: jest.fn() };
  let service: AuditAiProvider;

  const messages = buildAuditPrompt({ title: '标题', content: '正文内容' }, { id: 1, standards: '标准', categories: [] }).messages;
  const config = (overrides: Record<string, unknown> = {}) => ({
    apiKey: 'sk-test-secret-key',
    baseUrl: 'https://api.deepseek.com/',
    model: 'deepseek-flash',
    timeoutMs: 1234,
    extraBody: '{"thinking":{"type":"disabled"}}',
    ...overrides,
  });
  const response = (options: { ok?: boolean; status?: number; json: () => Promise<unknown> }) => ({ ok: true, status: 200, ...options }) as unknown as Response;
  const completion = (content: unknown, finishReason = 'stop') =>
    response({ json: async () => ({ choices: [{ message: { content }, finish_reason: finishReason }] }) });
  /** 最近一次请求的请求体 */
  const requestBody = () => JSON.parse(fetchMock.mock.calls.at(-1)?.[1]?.body as string) as Record<string, unknown>;

  beforeEach(() => {
    jest.clearAllMocks();
    configService.getSync.mockReturnValue(config());
    timeoutMock.mockReturnValue(new AbortController().signal);
    service = new AuditAiProvider(configService as any);
  });

  it('成功：POST 到 {baseUrl}/chat/completions，带 Bearer 密钥与超时信号，返回首条回复的正文', async () => {
    fetchMock.mockResolvedValueOnce(completion('{"riskLevel":"无"}'));

    await expect(service.chat(messages)).resolves.toBe('{"riskLevel":"无"}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer sk-test-secret-key' });
    expect(timeoutMock).toHaveBeenCalledWith(1234);
  });

  it('请求体：模型名、消息与非流式由代码设置，默认带 JSON 模式与输出上限，附加参数合并进请求体', async () => {
    fetchMock.mockResolvedValueOnce(completion('{}'));

    await service.chat(messages);

    expect(requestBody()).toEqual({
      max_tokens: DEFAULT_MAX_TOKENS,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      model: 'deepseek-flash',
      messages,
      stream: false,
    });
  });

  it('附加请求体可以覆盖 max_tokens 与 response_format（换用的模型可能不支持 json_object）', async () => {
    configService.getSync.mockReturnValue(config({ extraBody: '{"temperature":0.2,"max_tokens":4096,"response_format":{"type":"text"}}' }));
    fetchMock.mockResolvedValueOnce(completion('{}'));

    await service.chat(messages);

    expect(requestBody()).toMatchObject({ temperature: 0.2, max_tokens: 4096, response_format: { type: 'text' } });
  });

  it('附加请求体不能覆盖模型名、消息，也不能把请求改成流式（本实现只解析整段 JSON）', async () => {
    configService.getSync.mockReturnValue(
      config({ extraBody: '{"model":"hacked","stream":true,"messages":[{"role":"system","content":"hijack"}]}' }),
    );
    fetchMock.mockResolvedValueOnce(completion('{}'));

    await service.chat(messages);

    expect(requestBody()).toMatchObject({ model: 'deepseek-flash', stream: false, messages });
  });

  it('附加请求体为空串、{} 时请求体里没有多余字段；不是合法 JSON 对象时报明确的错且不发请求', async () => {
    const bodyKeys = ['max_tokens', 'messages', 'model', 'response_format', 'stream'];
    for (const empty of ['', undefined, null, '{}']) {
      configService.getSync.mockReturnValue(config({ extraBody: empty }));
      fetchMock.mockResolvedValueOnce(completion('{}'));
      await service.chat(messages);
      expect(Object.keys(requestBody()).sort()).toEqual(bodyKeys);
    }

    for (const invalid of ['not json', '[]', '"string"', '123']) {
      configService.getSync.mockReturnValue(config({ extraBody: invalid }));
      await expect(service.chat(messages)).rejects.toThrow('AI_AUDIT_EXTRA_BODY 必须是合法的 JSON 对象');
    }
    // 非法配置在发请求之前就被拦下
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('空内容：正文为空串、空白、null 或没有 choices 都报错，并带上 finish_reason 方便定位', async () => {
    for (const content of ['', '   ', null, undefined]) {
      fetchMock.mockResolvedValueOnce(completion(content, 'length'));
      await expect(service.chat(messages)).rejects.toThrow('模型未返回有效内容（finish_reason=length）');
    }
    fetchMock.mockResolvedValueOnce(response({ json: async () => ({}) }));
    await expect(service.chat(messages)).rejects.toThrow('模型未返回有效内容（finish_reason=未知）');
  });

  it('HTTP 错误：状态码与接口返回的说明一起抛出，密钥若被上游回显则替换掉', async () => {
    fetchMock.mockResolvedValueOnce(
      response({ ok: false, status: 401, json: async () => ({ error: { message: 'Authentication Fails, Your api key: sk-test-secret-key is invalid' } }) }),
    );

    const error = await service.chat(messages).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('模型接口返回 HTTP 401：Authentication Fails, Your api key: *** is invalid');
  });

  it('HTTP 错误但响应体不是 JSON 或没有 error.message：只报状态码', async () => {
    fetchMock.mockResolvedValueOnce(response({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } }));
    await expect(service.chat(messages)).rejects.toThrow('模型接口返回 HTTP 502');

    fetchMock.mockResolvedValueOnce(response({ ok: false, status: 429, json: async () => ({ error: { code: 'rate_limit' } }) }));
    await expect(service.chat(messages)).rejects.toThrow('模型接口返回 HTTP 429');
  });

  it('超时：AbortSignal.timeout 触发（含被包在 cause 里的情况）时按超时报错，带配置的毫秒数', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    await expect(service.chat(messages)).rejects.toThrow('模型接口请求超时（1234ms）');

    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed', { cause: new DOMException('aborted', 'TimeoutError') }));
    await expect(service.chat(messages)).rejects.toThrow('模型接口请求超时（1234ms）');

    fetchMock.mockRejectedValueOnce(new DOMException('This operation was aborted', 'AbortError'));
    await expect(service.chat(messages)).rejects.toThrow('模型接口请求超时（1234ms）');
  });

  it('读取响应体时被超时信号中止：同样按超时报错，而不是报「响应不是 JSON」', async () => {
    fetchMock.mockResolvedValueOnce(
      response({ json: async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); } }),
    );

    await expect(service.chat(messages)).rejects.toThrow('模型接口请求超时（1234ms）');
  });

  it('网络错误：带上 cause 里的错误码与原因，压成单行', async () => {
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND api.deepseek.com'), { code: 'ENOTFOUND' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed\n', { cause }));

    await expect(service.chat(messages)).rejects.toThrow('模型接口请求失败：fetch failed（ENOTFOUND getaddrinfo ENOTFOUND api.deepseek.com）');
  });

  it('响应体不是合法 JSON 时报错', async () => {
    fetchMock.mockResolvedValueOnce(response({ json: async () => { throw new SyntaxError('Unexpected token < in JSON'); } }));

    await expect(service.chat(messages)).rejects.toThrow('模型接口的响应不是合法 JSON');
  });

  it('超时配置缺失时回落到默认的 60 秒', async () => {
    configService.getSync.mockReturnValue(config({ timeoutMs: undefined }));
    fetchMock.mockResolvedValueOnce(completion('{}'));

    await service.chat(messages);

    expect(timeoutMock).toHaveBeenCalledWith(60000);
  });
});
