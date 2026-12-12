# 密码重置约定（邮箱链接）

面向 client 端用户的密码重置功能（2026-12 新增）：**不提供「登录后凭旧密码直接改密」**，统一改为「向账号绑定邮箱发送一次性重置链接 → 打开链接设置新密码」。这样即使登录态被他人短暂盗用，也无法在对方不知邮箱的情况下改走密码接管账号。

## 设计要点

- **令牌放 Redis，不加表**：重置令牌是纯短期凭证（30 分钟），无需审计与长期留存，Redis 的 TTL + GETDEL 天然满足「自动过期 + 一次性消费」，比新增 `pwd_reset_token` 表少一套清理逻辑。
- **链接由后端拼装**：邮件里的链接 = `app.clientBaseUrl` + `/reset-password#token=...`（令牌放 URL 哈希，不会随请求发往服务端）；站点地址缺失时接口直接拒绝发信，避免发出不可用的链接。
- **防账号枚举**：邮箱未注册、账号已注销时同样返回成功文案，仅静默不发送。
- **账号邮箱来源**：前台账号本身就是邮箱，注册（含图形验证码模式）会同时写入 `email`；服务端对「username 是邮箱格式但未提交 email」的调用兜底补存，保证账号有找回凭据。邮箱创建后不可修改（v1.13）；账号软删除时邮箱置空、释放唯一索引（v1.14.6）。
- **重置即全端下线**：改密成功后删除该账号全部 `login_tokens:*` 会话，并清空登录失败计数（避免重置后首次登录仍被要求验证码）；与 admin 端「个人中心改密」同口径。
- **与旧接口并存**：`PUT /api/system/user/profile/updatePwd`（旧密码 + 新密码）仅保留给 **admin 管理端个人中心**；client 端已移除入口与调用。

## 接口契约（无鉴权，均在 `/api` 前缀下）

| 路由 | 方法 | 入参 | 说明 |
|---|---|---|---|
| `/forgotPassword` | POST | `{ email }` | 向该邮箱发送重置链接；**无论邮箱是否注册都返回成功文案**（未注册时不发信） |
| `/resetPassword/verify` | POST | `{ token }` | 只读校验令牌，供改密页加载时预校验；无效/过期返回业务码 400 |
| `/resetPassword` | POST | `{ token, newPassword }` | 校验并**原子消费**令牌，写入新密码后强制下线全部旧会话 |

`newPassword` 校验口径与注册一致：6-20 位，且至少包含数字 / 字母 / 特殊字符中的两类（`IsPasswordComplexEnough`）；令牌为 64 位十六进制（32 字节随机数）。

### 成功响应示例

```json
{ "code": 200, "msg": "如果该邮箱已注册，重置邮件已发送，请查收", "data": null }
{ "code": 200, "msg": "密码重置成功，请使用新密码登录", "data": null }
```

### 典型失败

| 场景 | HTTP / 业务码 | 文案 |
|---|---|---|
| 邮件服务未开启 | 500 | 邮件服务未开启，暂不支持邮箱重置密码 |
| 未配置站点地址 | 500 | 密码重置服务未配置站点地址，请联系管理员 |
| 发信过于频繁 | 429 | 重置邮件发送过于频繁，请 N 秒后再试 |
| 令牌无效 / 过期 / 已使用 | 400 | 重置链接无效或已过期，请重新申请 |
| 新密码与原密码相同 | 500 | 新密码不能与原密码相同 |
| 提交过于频繁（按 IP） | 429 | 操作过于频繁，请稍后再试 |
| 预校验过于频繁（按 IP） | 429 | 操作过于频繁，请稍后再试 |

## 邮件流程

1. 用户在 `/reset-password`（无令牌态）或设置页「账号设置 → 重置密码」提交邮箱；从登录弹窗「忘记密码」进入时会预填登录框已填的邮箱，管理员也可在「用户管理」直接重置密码；
2. 后端做三层限流（见下），按 `sys_user.email` 查账号；
3. 账号存在且未注销：先按用户令牌索引作废旧令牌（**仅最新一封邮件里的链接有效**），生成新令牌并登记索引，接口立即返回统一文案；邮件由后台异步发送，失败按 1x/2x 指数退避最多尝试 3 次，仍失败只记内部日志并回收令牌与邮箱冷却，不影响响应；
4. 用户点击邮件按钮进入 `/reset-password#token=...`，页面读入令牌后立即用 `history.replaceState` 清掉地址栏中的哈希，再调用 `POST /resetPassword/verify`；
5. 校验通过后展示新密码表单，提交 `POST /resetPassword`；成功后跳转「去登录」（唤起登录弹窗）。

邮件为 HTML 模板：标题「重置密码」，含「重置密码」按钮、可见的纯文本链接（兜底复制打开）、有效期与「非本人操作请忽略」提示。

## 安全机制

| 机制 | 实现 |
|---|---|
| 令牌强度 | `crypto.randomBytes(32)` → 64 位十六进制，不可枚举 |
| 不落明文令牌 | Redis 只存令牌的 SHA-256：键后缀与用户索引成员均为哈希，原始令牌仅出现在邮件链接中；verify/reset 提交原始令牌后由服务端哈希再查 |
| 有效期 | Redis TTL 30 分钟（`PWD_RESET_TOKEN_EXPIRESIN`） |
| 一次性 | 提交时 `GETDEL` 原子消费，并同步从用户索引 `SREM`；预校验（verify）只读不消费 |
| 仅最新链接有效 | 重新申请时按 `userId` 读取令牌索引（Redis Set），删除该用户全部旧令牌，不做全库 `KEYS` 扫描 |
| 防刷/防轰炸 | 同邮箱 60 秒冷却、同邮箱每小时 5 封、同 IP 每小时 10 封；发信失败不占用冷却 |
| 防爆破/防刷接口 | 提交接口按 IP 每小时 10 次、令牌预校验按 IP 每小时 120 次限流（令牌本身不可猜，限流属纵深防御） |
| 防枚举 | 未注册/已注销返回相同文案与状态，跳过发信时执行等价的索引清理与建令牌；发信异步，SMTP 耗时与失败不形成响应差异 |
| 会话失效 | 改密后删除该用户全部登录会话；本地若残留登录态由前端同步清除 |
| 不落敏感日志 | 令牌与密码均不写日志；邮件发送日志只含收件邮箱 |
| 日志脱敏 | 令牌只放 URL fragment；异常日志与操作日志对 token、password 等参数打码；nginx 访问日志不记录 query，Referer 去掉 query |

Redis key 一览（`CacheEnum`）：

| key | 内容 | TTL |
|---|---|---|
| `pwd_reset_token:<sha256(token)>` | `{ userId, email }` | 30 分钟 |
| `pwd_reset_token_index:<userId>` | 该用户未使用令牌的 Set（成员为令牌 SHA-256） | 31 分钟（比令牌多 1 分钟） |
| `pwd_reset_send_rate:<email>` | 冷却计数 | 60 秒 |
| `pwd_reset_send_hourly:<email>` | 每小时发信计数 | 1 小时 |
| `pwd_reset_send_ip_rate:<ip>` | 每小时发信计数（按 IP） | 1 小时 |
| `pwd_reset_ip_rate:<ip>` | 每小时提交计数（按 IP） | 1 小时 |
| `pwd_reset_verify_ip_rate:<ip>` | 每小时令牌预校验计数（按 IP） | 1 小时 |

## 前端页面与入口

- **`/reset-password`**（`apps/client/pages/reset-password.vue`，`ssr: false`，未登录可访问）：
  - 无 `token`：请求重置链接表单（邮箱 + 发送；发送后展示成功态与 60 秒重发冷却）；从登录弹窗「忘记密码」进入时会预填登录框已填的邮箱，直接点发送即可；
  - 有 `token`（从 `#token=` 读取）：读入后立即清空地址栏，加载即校验 → 有效则展示新密码表单，无效则展示「重新申请」；
  - 重置成功后展示「去登录」。
- **设置页**「账号设置」：只读展示脱敏后的绑定邮箱，点击「发送重置邮件」（前端 60 秒冷却与后端对齐）；账号未绑定邮箱时按钮禁用并提示联系管理员。
- **登录弹窗**：「忘记密码」把登录框已填邮箱通过 Nuxt 共享状态（不进 URL）带到 `/reset-password` 并预填；邮箱为空或格式不对时先就地标红提示，不跳转。
- 本地登录态清理走 `useUser().clearLocalAuth()`；接口调用封装在 `useUser`（`sendResetPasswordEmail` / `verifyResetToken` / `resetPassword`）。

## 配置项

| 配置 | 位置 | 说明 |
|---|---|---|
| `app.clientBaseUrl` | `env/*.yml`；环境变量 `CLIENT_BASE_URL` 优先 | 站点对外地址（邮件链接前缀），如 `https://example.com`；**生产必须配置**，否则重置接口拒绝发信 |
| `mail.*` / `MAIL_*` | `env/*.yml`；环境变量优先 | SMTP 配置；`mail.enabled=true` 且 host/user/pass 齐全时功能才可用（与邮箱注册验证码开关同源） |

`docker-compose.yml` 已透传 `CLIENT_BASE_URL`（取自根目录 `.env`），示例见 `.env.example`。部署后建议用真实邮箱走一遍「申请 → 收信 → 改密 → 旧会话失效 → 新密码登录」。

## 使用示例

```bash
# 1) 申请重置链接（未注册邮箱也返回同样文案）
curl -X POST http://localhost:8080/api/forgotPassword \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com"}'

# 2) 校验链接（改密页加载时调用，令牌放请求体）
curl -X POST http://localhost:8080/api/resetPassword/verify \
  -H 'Content-Type: application/json' \
  -d '{"token":"<64位hex>"}'

# 3) 提交新密码（令牌一次性，成功后旧会话全部失效）
curl -X POST http://localhost:8080/api/resetPassword \
  -H 'Content-Type: application/json' \
  -d '{"token":"<64位hex>","newPassword":"newPass#123"}'
```

## 排查

- **收不到邮件**：确认 `mail.enabled`（或 `MAIL_ENABLED=true`）且 host/user/pass 齐全；看服务端日志「密码重置邮件已发送至 / 发送失败」。开发环境默认 `mail.enabled=false`，本地联调可临时用环境变量打开。
- **设置页提示「账号未绑定邮箱」**：v1.14.6 前以图形验证码注册或后台创建时未填邮箱的存量账号没有 email，不会自动回填；v1.14.8 发布说明提供一条 `UPDATE IGNORE` 回填 SQL（username 为邮箱格式时），也可由管理员在「用户管理 → 重置密码」处理，或按需手工补 `sys_user.email`（注意唯一索引冲突）。
- **打开链接提示无效**：令牌 30 分钟过期、已被一次提交消费，或之后又申请了新链接（旧令牌会被作废）。
- **重置成功但旧页面仍显示登录态**：后端会话已删，刷新页面即回游客态；新登录需输入验证码的旧计数也已清零。
