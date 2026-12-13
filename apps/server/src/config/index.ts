import { readFileSync } from 'fs';
import * as yaml from 'js-yaml';
import { join } from 'path';
import * as Joi from 'joi';

const configFileNameObj = {
  development: 'dev',
  production: 'prod',
  test: 'test',
};

/** AI 辅助审核三项数值配置的代码内默认值（与根 .env.example 一致；取值顺序：环境变量 → env yml → 这里） */
const AI_AUDIT_DEFAULT_TIMEOUT_MS = 60000;
const AI_AUDIT_DEFAULT_MAX_INPUT_CHARS = 20000;
const AI_AUDIT_DEFAULT_POLL_MS = 15000;

/**
 * AI 附加请求体统一成字符串再交给启动校验：yml 里按对象写法（extraBody: { thinking: ... }）配置的转回 JSON 文本
 */
const toExtraBodyString = (value: unknown): string => {
  if (value === undefined || value === null || value === '') {
    return '';
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

/**
 * AI_AUDIT_EXTRA_BODY 的 boot 校验：留空合法（不附加）；非空时必须是 JSON 对象。
 * 写错的后果是每一次分析都报参数错误，所以在这里直接拦下不让服务启动
 */
const checkJsonObject = (value: string, helpers: Joi.CustomHelpers<string>) => {
  if (!value.trim()) {
    return value;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return helpers.error('any.notJsonObject');
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? value : helpers.error('any.notJsonObject');
};

// boot 校验：JWT 密钥与 Redis 密码所有环境必填非空（prod 由部署环境变量注入，本地从 example 复制后填写）
const configSchema = Joi.object({
  jwt: Joi.object({
    secretkey: Joi.string().trim().min(1).required(),
  }).unknown(true),
  redis: Joi.object({
    password: Joi.string().trim().min(1).required(),
  }).unknown(true),
  aiAudit: Joi.object({
    extraBody: Joi.string().custom(checkJsonObject).messages({
      // 注意：Joi 的 messages 会把 {} 当变量插值模板，消息里不能出现 JSON 花括号（会直接抛错，服务起不来），示例放在注释与 .env.example 里
      'any.notJsonObject': 'AI_AUDIT_EXTRA_BODY 必须是合法的 JSON 对象（例如把 thinking 的 type 设为 disabled，写法见根目录 .env.example），留空表示不附加',
    }),
    // 三项数值经 Number() 转换，环境变量写成非数字会得到 NaN，这里一并拦下（否则超时与轮询间隔静默失效）
    timeoutMs: Joi.number().integer().positive().required(),
    maxInputChars: Joi.number().integer().positive().required(),
    pollMs: Joi.number().integer().positive().required(),
  }).unknown(true),
}).unknown(true);

export const getEnv = () => {
  const env = process.env.NODE_ENV || 'production';
  const fileName = configFileNameObj[env];
  if (!fileName) {
    throw new Error(`未知的 NODE_ENV '${env}'，可选值：development / production / test`);
  }
  return fileName;
};

export default () => {
  const env = getEnv();
  const url = `./env/${env}.yml`;
  let fileConfig: Record<string, any>;
  try {
    fileConfig = yaml.load(readFileSync(join(__dirname, `${url}`), 'utf8')) as Record<string, any>;
  } catch (error) {
    // NODE_ENV=test 时从 test.example.yml 复制一份 test.yml 填好本地值即可
    throw new Error(`配置文件加载失败（${url}）：${error?.message ?? error}`);
  }

  const config = {
    ...fileConfig,
    app: {
      ...fileConfig.app,
      port: Number(process.env.SERVER_PORT || fileConfig.app?.port || 8080),
      // 站点对外地址：密码重置邮件里的前端链接前缀（去掉尾部斜杠）；留空时重置接口直接报错，避免发出残缺链接
      clientBaseUrl: (process.env.CLIENT_BASE_URL || fileConfig.app?.clientBaseUrl || '').replace(/\/+$/, ''),
    },
    db: {
      ...fileConfig.db,
      mysql: {
        ...fileConfig.db?.mysql,
        host: process.env.MYSQL_HOST || fileConfig.db?.mysql?.host,
        port: Number(process.env.MYSQL_PORT || fileConfig.db?.mysql?.port || 3306),
        username: process.env.MYSQL_USERNAME || fileConfig.db?.mysql?.username,
        password: process.env.MYSQL_PASSWORD || fileConfig.db?.mysql?.password,
        database: process.env.MYSQL_DATABASE || fileConfig.db?.mysql?.database,
      },
    },
    redis: {
      ...fileConfig.redis,
      host: process.env.REDIS_HOST || fileConfig.redis?.host,
      port: Number(process.env.REDIS_PORT || fileConfig.redis?.port || 6379),
      password: process.env.REDIS_PASSWORD || fileConfig.redis?.password,
      db: Number(process.env.REDIS_DB || fileConfig.redis?.db || 0),
    },
    rustfs: {
      ...fileConfig.rustfs,
      endPoint: process.env.RUSTFS_ENDPOINT || fileConfig.rustfs?.endPoint,
      port: Number(process.env.RUSTFS_PORT || fileConfig.rustfs?.port || 9000),
      accessKey: process.env.RUSTFS_ACCESS_KEY || fileConfig.rustfs?.accessKey,
      secretKey: process.env.RUSTFS_SECRET_KEY || fileConfig.rustfs?.secretKey,
      bucket: process.env.RUSTFS_BUCKET || fileConfig.rustfs?.bucket,
    },
    jwt: {
      ...fileConfig.jwt,
      secretkey: process.env.JWT_SECRETKEY || fileConfig.jwt?.secretkey,
    },
    mail: {
      ...fileConfig.mail,
      // 布尔项用 ?? 链：yml 里显式写 false 不能被兜底值覆盖成 true
      enabled: String(process.env.MAIL_ENABLED ?? fileConfig.mail?.enabled ?? false) === 'true',
      host: process.env.MAIL_HOST || fileConfig.mail?.host || '',
      port: Number(process.env.MAIL_PORT || fileConfig.mail?.port || 465),
      secure: String(process.env.MAIL_SECURE ?? fileConfig.mail?.secure ?? true) === 'true',
      user: process.env.MAIL_USER || fileConfig.mail?.user || '',
      pass: process.env.MAIL_PASS || fileConfig.mail?.pass || '',
      from: process.env.MAIL_FROM || fileConfig.mail?.from || '',
    },
    aiAudit: {
      ...fileConfig.aiAudit,
      // 密钥留空即不启用 AI 辅助审核（见 PostAuditService.isAiEnabled）；默认值只在 .env.example / env yml 与这里出现
      apiKey: process.env.AI_AUDIT_API_KEY || fileConfig.aiAudit?.apiKey || '',
      baseUrl: process.env.AI_AUDIT_BASE_URL || fileConfig.aiAudit?.baseUrl || 'https://api.deepseek.com',
      model: process.env.AI_AUDIT_MODEL || fileConfig.aiAudit?.model || 'deepseek-flash',
      timeoutMs: Number(process.env.AI_AUDIT_TIMEOUT_MS || fileConfig.aiAudit?.timeoutMs || AI_AUDIT_DEFAULT_TIMEOUT_MS),
      // 环境变量为空串时回落到 yml 的默认值（关闭思考模式）；换模型后不需要附加参数时在环境变量里写 {} 即可清空
      extraBody: toExtraBodyString(process.env.AI_AUDIT_EXTRA_BODY || fileConfig.aiAudit?.extraBody),
      maxInputChars: Number(process.env.AI_AUDIT_MAX_INPUT_CHARS || fileConfig.aiAudit?.maxInputChars || AI_AUDIT_DEFAULT_MAX_INPUT_CHARS),
      pollMs: Number(process.env.AI_AUDIT_POLL_MS || fileConfig.aiAudit?.pollMs || AI_AUDIT_DEFAULT_POLL_MS),
    },
    swagger: {
      ...fileConfig.swagger,
      // docker 镜像固定 NODE_ENV=production（prod.yml enable: false），文档开关只能靠环境变量打开：
      // compose 传 SWAGGER_ENABLE，未设置时维持 yml 值（缺省 false），fail-safe 语义不变
      enable: String(process.env.SWAGGER_ENABLE ?? fileConfig.swagger?.enable ?? false) === 'true',
    },
  };

  // 必填项缺失直接 fail fast，禁止空密钥静默启动
  const { error } = configSchema.validate(config, { abortEarly: false });
  if (error) {
    throw new Error(`配置校验失败，服务拒绝启动：${error.details.map((d) => `${d.path.join('.')}: ${d.message}`).join('; ')}`);
  }

  return config;
};
