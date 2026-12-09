/**
 * 登录用户 redis key 过期时间
 * 24h
 */
export const LOGIN_TOKEN_EXPIRESIN = 1000 * 60 * 60 * 24;

/**
 * 注册 IP 频率限制
 * 同一 IP 每小时最多注册次数
 */
export const REGISTER_IP_LIMIT = 10;
export const REGISTER_RATE_EXPIRESIN = 1000 * 60 * 60;

/**
 * 注册邮箱验证码有效期（毫秒）
 */
export const EMAIL_CODE_EXPIRESIN = 1000 * 60 * 5;

/**
 * 邮箱验证码发送冷却
 * 同一邮箱两次发码最小间隔
 */
export const EMAIL_SEND_COOLDOWN = 1000 * 60;

/**
 * 邮箱验证码发送邮箱频率限制
 * 同一邮箱每小时最多发码次数（防止单个邮箱被轰炸触发邮件服务商拦截）
 */
export const EMAIL_SEND_HOURLY_LIMIT = 10;
export const EMAIL_SEND_HOURLY_EXPIRESIN = 1000 * 60 * 60;

/**
 * 邮箱验证码发送 IP 频率限制
 * 同一 IP 每小时最多发码次数
 */
export const EMAIL_SEND_IP_LIMIT = 10;
export const EMAIL_SEND_IP_EXPIRESIN = 1000 * 60 * 60;

/**
 * 密码重置令牌有效期（毫秒）：30 分钟
 * 令牌存 Redis（一次性，提交即作废），过期后需重新申请
 */
export const PWD_RESET_TOKEN_EXPIRESIN = 1000 * 60 * 30;

/**
 * 密码重置令牌格式：32 字节随机数的十六进制串
 */
export const PWD_RESET_TOKEN_PATTERN = /^[a-f0-9]{64}$/;

/**
 * 密码重置令牌索引有效期（毫秒）
 * 比令牌多留 1 分钟：索引先写入、令牌后写入，避免索引先过期导致旧令牌无法被回收
 */
export const PWD_RESET_TOKEN_INDEX_EXPIRESIN = PWD_RESET_TOKEN_EXPIRESIN + 1000 * 60;

/**
 * 密码重置邮件后台发送最大尝试次数（含首次）
 */
export const PWD_RESET_MAIL_RETRY_LIMIT = 3;

/**
 * 密码重置邮件重试基础间隔（毫秒），按 1x / 2x 指数退避
 */
export const PWD_RESET_MAIL_RETRY_BASE_DELAY = 500;

/**
 * 密码重置邮件发送冷却
 * 同一邮箱两次发送最小间隔（与注册验证码同口径）
 */
export const PWD_RESET_SEND_COOLDOWN = 1000 * 60;

/**
 * 密码重置邮件发送邮箱频率限制
 * 同一邮箱每小时最多发送次数
 */
export const PWD_RESET_SEND_HOURLY_LIMIT = 5;
export const PWD_RESET_SEND_HOURLY_EXPIRESIN = 1000 * 60 * 60;

/**
 * 密码重置邮件发送 IP 频率限制
 * 同一 IP 每小时最多发送次数
 */
export const PWD_RESET_SEND_IP_LIMIT = 10;
export const PWD_RESET_SEND_IP_EXPIRESIN = 1000 * 60 * 60;

/**
 * 密码重置提交 IP 频率限制
 * 同一 IP 每小时最多提交次数（令牌为 256 位随机串，限流仅作纵深防御）
 */
export const PWD_RESET_IP_LIMIT = 10;
export const PWD_RESET_IP_EXPIRESIN = 1000 * 60 * 60;

/**
 * 密码重置令牌预校验 IP 频率限制
 * 只读接口按 IP 限流，防止无成本刷 Redis；令牌不可猜，额度可放宽
 */
export const PWD_RESET_VERIFY_IP_LIMIT = 120;
export const PWD_RESET_VERIFY_IP_EXPIRESIN = 1000 * 60 * 60;

/**
 * 注册用户默认角色（按 role_key 查询，避免各环境角色 ID 不一致）
 */
export const REGISTER_DEFAULT_ROLE_KEY = 'member';

/**
 * 编辑角色 key（init.sql sys_role role_id=3）
 * 可修改、上下架他人的文章与专栏（归属校验按本角色放行，见 common/query 的 assertContentOwnership）；
 * 不含删除与举报处理，这两类仍由超管把关
 */
export const EDITOR_ROLE_KEY = 'editor';

/**
 * 个人中心自助权限（只操作当前登录用户，与管理端用户管理权限隔离）
 */
export const PERM_PROFILE_VIEW = 'system:user:profile:view';
export const PERM_PROFILE_EDIT = 'system:user:profile:edit';

/**
 * 用户类型
 * 00系统用户,10自定义用户
 *
 * 20 客户端用户
 */
export const enum SYS_USER_TYPE {
  SYS = '00',
  CUSTOM = '10',
  CLIENT = '20',
}

/**
 * 单文件大小上限（MB）
 * 与 yml app.file.maxSize 保持一致；Multer limits 与服务层大小校验同源使用
 */
export const UPLOAD_MAX_SIZE_MB = 10;
export const UPLOAD_MAX_SIZE_BYTES = UPLOAD_MAX_SIZE_MB * 1024 * 1024;

/**
 * 上传扩展名默认白名单（可用 yml app.file.allowedExts 覆盖，逗号分隔）
 * .svg/.html 等可内联执行的类型刻意排除，防止经静态服务造成存储型 XSS
 */
export const UPLOAD_DEFAULT_ALLOWED_EXTS = [
  // 图片
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.ico',
  // 文档
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv',
  // 压缩包
  '.zip', '.rar', '.7z', '.tar', '.gz',
  // 媒体
  '.mp3', '.mp4', '.wav', '.mov', '.avi', '.webm', '.flv',
];

/**
 * 允许内联展示（不加 Content-Disposition: attachment）的静态文件扩展名
 * 仅限位图类图片；.svg 刻意排除（内联渲染有 XSS 风险）
 */
export const INLINE_IMAGE_EXT_PATTERN = /\.(png|jpe?g|gif|webp|bmp|ico)$/i;
