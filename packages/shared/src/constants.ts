/**
 * 跨端共享的业务常量
 */

/**
 * 响应信封的业务码约定（HTTP 状态与业务码解耦，以 body.code 为准）
 * 契约来源：apps/server/src/common/utils/result.ts + all-exceptions-filter
 * 与 admin composables/common/useRequest.ts、client composables/api.ts 的分支处理保持同步
 */
export const SUCCESS_CODE = 200;

/** 未登录/登录过期（前端触发重新登录） */
export const UNAUTHORIZED_CODE = 401;

/** 无权限 */
export const FORBIDDEN_CODE = 403;

/** 资源不存在 */
export const NOT_FOUND_CODE = 404;

/** 服务器内部错误 */
export const SERVER_ERROR_CODE = 500;

/**
 * 账号已存在（注册撞号：账号名或邮箱已被占用）
 * 契约来源：apps/server AuthService.register 抛出；apps/client components/Auth/Modal.vue 据此转登录引导
 * 非 HTTP 状态码：server 的 BusinessException 对它统一出 HTTP 500，前端以信封 body.code 为准
 */
export const ACCOUNT_EXISTS_CODE = 602;

/**
 * 账号已被停用（登录拦截：密码校验通过后检查状态，信封 data 携带 { stopTime, stopReason }）
 * 契约来源：apps/server AuthService.doLogin 抛出；apps/client components/Auth/Modal.vue 据此
 * 在登录弹窗内渲染处置说明（不做 toast——文案较长且需常驻）
 * 非 HTTP 状态码：server 的 BusinessException 对 603 特殊映射为 HTTP 403，前端以信封 body.code 为准
 */
export const ACCOUNT_DISABLED_CODE = 603;

/**
 * 用户处于禁评 / 禁言期（发言与发帖接口拦截）
 * 契约来源：server UserRestrictionService；信封 data 携带 { restriction: { id, type, reason, startTime, endTime } }
 * 非 HTTP 状态码：server 的 BusinessException 对 604 特殊映射为 HTTP 403，前端以信封 body.code 为准
 */
export const USER_RESTRICTED_CODE = 604;

/**
 * 权限字面量（RuoYi 约定）
 * 契约来源：apps/server 侧权限校验与 apps/admin/src/utils/permission.ts 等
 */
/** 全权限通配符：拥有它即视为拥有任意权限 */
export const ALL_PERMISSION = '*:*:*';

/** 超级管理员角色 key：拥有它即视为拥有任意角色 */
export const SUPER_ADMIN_ROLE = 'admin';

/**
 * 文章定时发布可选时间窗口（相对「现在」的提前量，毫秒，含边界）
 * 提交审核与过审后改时间共用同一窗口，不做区分：下限给审核留出时间，上限避免定得太远；
 * 想在窗口下限之内发布只能走「立即发布」（内容须已过审）
 * 契约来源：server PostAuditService.submit / PostArticleScheduleService.reschedule 校验，client usePublish 选择器范围
 */
export const ARTICLE_SCHEDULE_MIN_LEAD_MS = 8 * 60 * 60 * 1000;
export const ARTICLE_SCHEDULE_MAX_LEAD_MS = 7 * 24 * 60 * 60 * 1000;

/** 定时发布可选窗口的统一文案：服务端校验错误与客户端选择器 / 弹窗提示共用，避免两端各拼一遍 */
export const ARTICLE_SCHEDULE_WINDOW_LABEL = `${ARTICLE_SCHEDULE_MIN_LEAD_MS / 3600000} 小时后至 ${ARTICLE_SCHEDULE_MAX_LEAD_MS / 86400000} 天内`;
