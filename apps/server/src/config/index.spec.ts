import configuration from './index';

/**
 * 服务配置装配里的 AI 辅助审核项（aiAudit）：
 * - 取值顺序：环境变量 → env yml → 代码内默认值
 * - AI_AUDIT_EXTRA_BODY 启动校验：留空合法，非空必须是 JSON 对象，否则服务拒绝启动并给出明确报错
 * 走 prod.yml（docker 镜像固定 NODE_ENV=production），JWT / Redis 密码用环境变量补齐以通过原有校验
 */
describe('服务配置装配（AI 辅助审核）', () => {
  const AI_ENV_KEYS = ['AI_AUDIT_API_KEY', 'AI_AUDIT_BASE_URL', 'AI_AUDIT_MODEL', 'AI_AUDIT_TIMEOUT_MS', 'AI_AUDIT_EXTRA_BODY', 'AI_AUDIT_MAX_INPUT_CHARS', 'AI_AUDIT_POLL_MS'];
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NODE_ENV: 'production', JWT_SECRETKEY: 'unit-test-secret', REDIS_PASSWORD: 'unit-test-password' };
    for (const key of AI_ENV_KEYS) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  const loadAiAudit = () => configuration().aiAudit;

  it('未配置环境变量时取 prod.yml 的默认值：密钥留空即不启用，附加请求体默认关闭思考模式', () => {
    expect(loadAiAudit()).toEqual({
      apiKey: '',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      timeoutMs: 60000,
      extraBody: '{"thinking":{"type":"disabled"}}',
      maxInputChars: 20000,
      pollMs: 15000,
    });
  });

  it('环境变量覆盖 yml：数值项转成数字，附加请求体写成 {} 表示不附加', () => {
    Object.assign(process.env, {
      AI_AUDIT_API_KEY: 'sk-from-env',
      AI_AUDIT_BASE_URL: 'http://127.0.0.1:11434/v1',
      AI_AUDIT_MODEL: 'qwen3',
      AI_AUDIT_TIMEOUT_MS: '30000',
      AI_AUDIT_EXTRA_BODY: '{}',
      AI_AUDIT_MAX_INPUT_CHARS: '8000',
      AI_AUDIT_POLL_MS: '5000',
    });

    expect(loadAiAudit()).toEqual({
      apiKey: 'sk-from-env',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3',
      timeoutMs: 30000,
      extraBody: '{}',
      maxInputChars: 8000,
      pollMs: 5000,
    });
  });

  it('AI_AUDIT_EXTRA_BODY 是空串时回落到 yml 的默认值（compose 未配置时注入的就是空串）', () => {
    process.env.AI_AUDIT_EXTRA_BODY = '';

    expect(loadAiAudit().extraBody).toBe('{"thinking":{"type":"disabled"}}');
  });

  it('AI_AUDIT_EXTRA_BODY 不是合法 JSON、或是数组 / 标量时拒绝启动，报错指明变量名', () => {
    for (const extraBody of ['{"thinking": disabled}', '[]', '"text"', '42', '{']) {
      process.env.AI_AUDIT_EXTRA_BODY = extraBody;

      let message = '';
      try {
        loadAiAudit();
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('配置校验失败，服务拒绝启动');
      expect(message).toContain('aiAudit.extraBody');
      expect(message).toContain('AI_AUDIT_EXTRA_BODY 必须是合法的 JSON 对象');
    }
  });

  it('合法的附加请求体（对象，含嵌套）通过校验并原样保留', () => {
    for (const extraBody of ['{}', '{"thinking":{"type":"enabled"}}', ' { "chat_template_kwargs": { "enable_thinking": false } } ']) {
      process.env.AI_AUDIT_EXTRA_BODY = extraBody;

      expect(loadAiAudit().extraBody).toBe(extraBody);
    }
  });

  it('数值项写成非数字或非正数时拒绝启动（否则超时与轮询间隔静默失效）', () => {
    const cases: Array<[string, string, string]> = [
      ['AI_AUDIT_TIMEOUT_MS', 'abc', 'aiAudit.timeoutMs'],
      ['AI_AUDIT_MAX_INPUT_CHARS', '-1', 'aiAudit.maxInputChars'],
      ['AI_AUDIT_POLL_MS', '0', 'aiAudit.pollMs'],
    ];
    for (const [key, value, path] of cases) {
      process.env[key] = value;

      let message = '';
      try {
        loadAiAudit();
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('配置校验失败，服务拒绝启动');
      expect(message).toContain(path);
      delete process.env[key];
    }
  });
});
