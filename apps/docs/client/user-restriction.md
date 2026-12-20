# 用户禁评 / 禁言约定

2026-12 新增的用户发言处罚系统：独立于“停用账号”，只限制发言与发帖，不封登录、不下架既有内容、不踢在线会话。管理端入口为「系统管理 → 用户处罚」，举报处理弹窗也可联动处罚用户。

## 两档处罚与行为矩阵

| 用户动作 | 正常 | 禁评（轻档） | 禁言（重档） |
| --- | --- | --- | --- |
| 登录、浏览、搜索、看通知 | 可 | 可 | 可 |
| 发表评论 / 回复评论 | 可 | **禁止** | **禁止** |
| 新建文章（草稿、直发都拦） | 可 | 可 | **禁止** |
| 编辑文章并保存、提交文章审核、上架/重新上架 | 可 | 可 | **禁止** |
| 新建专栏、更新专栏 | 可 | 可 | **禁止** |
| 撤回自己的待审核提交、下架自己的已发布文章、删除自己的内容、仅调整文章所属专栏 | 可 | 可 | 可（保留止损能力） |
| 点赞/取消赞、关注/取关、收藏/取消收藏、订阅/退订、反馈、举报、个人资料/头像/密码 | 可 | 可 | 可 |

- 禁评只拦评论 / 回复；禁言同时包含评论与发帖限制。二者都**不限制点赞等轻互动**。
- 处罚**只针对注册会员**（`sys_role.role_key='member'` 且没有任何其他角色）。管理员、普通后台角色、编辑、审核机器人等账号不能作为处罚目标；新增处罚统一从用户管理列表发起，只有标记 `restrictable` 的纯注册会员行显示处罚入口。
- 已有账号停用逻辑不变：停用不能登录；发言处罚不踢下线，用户保持登录态，只是受限操作被拦。

## 数据与生效规则

处罚记录在 `sys_user_restriction` 表（一行一次处罚，保留完整历史，不软删）：

- 关键字段：`user_id / type / reason / start_time / end_time / granted_by / source / source_id / revoked_at / revoked_by / revoke_reason / create_time`。
- `type`：`comment` 禁评、`mute` 禁言；`end_time=NULL` 表示永久；`source=manual` 手动处罚，`source=report` 为举报处理联动且 `source_id` 指向举报单 id。
- **生效判定实时计算**：`revoked_at IS NULL AND (end_time IS NULL OR end_time > NOW())`。到期自动恢复，无需定时任务；解除、升级立即生效，不需要用户重新登录。
- **同一用户同一时刻只保留一条生效处罚**：
  - 同档再次处罚 = 从原到期时间顺延固定时长；原为永久则仍为永久。
  - 自定义截止时间作为新的绝对到期时间，必须晚于当前到期时间。
  - 禁评生效中升为禁言：原禁评立即被“升级为禁言，被新处罚替代”，新禁言从当前时刻按所选时长计算。
  - 禁言生效中再发禁评：拒绝并提示“当前已有更重的禁言处罚生效中，无需再禁评”。
  - 被替代 / 被解除的旧记录保留并标 `revoked_at`，历史可回溯；同一事务内关旧插新。
- 时长选项：`1 小时 / 1 天 / 7 天 / 30 天 / 永久 / 自定义截止时间`。固定时长服务端按当前/原到期时间计算，自定义时间必须晚于当前时间（同档顺延时须晚于原到期时间）。

## 管理端入口

### 独立入口：系统管理 → 用户处罚

- 菜单 219，权限 `system:restriction:list`；按钮权限 `system:restriction:add`（新增处罚）、`system:restriction:revoke`（解除）。默认只授超级管理员通配与普通角色（role_id=2），编辑角色不授权。
- 列表可按用户昵称 / 账号、处罚类型、记录状态（生效中 / 已到期 / 已解除或被替代）、来源、处罚时间筛选；列展示原因（对用户展示原文）、生效时间、到期时间、操作人、来源举报单和当前状态。
- 新增处罚弹窗：从用户管理行「处罚」进入，目标用户已确定，标题旁直接展示目标用户（头像、昵称、账号）、不再搜索选人。随后选禁评（轻档）/ 禁言（重档）（标准单选，下方附所选类型的影响说明）→ 选时长（自定义时选截止时间）→ 填写处罚原因 → 二次确认。原因必填（≤255 字）且必须写清具体事实。
- 生效中的记录可“解除”并填解除说明（可选）；已到期 / 已解除 / 被替代的记录不能重复解除。解除后权限立即恢复。
- 用户管理页状态列显示“禁评中 / 禁言中”徽标（悬浮可看原因与到期时间），处于生效处罚中的用户整行浅红底标红、账号名红色加粗，并可在该行直接「解除处罚」（需 `system:restriction:revoke` 权限，可选填解除原因并二次确认）；只有 `restrictable=true` 的纯注册会员行显示禁评/禁言处罚入口。悬浮用户账号可看通用 `UserHoverCard` 资料卡（头像旁展示昵称、性别括号后缀与邮箱，不展示 ID；处于禁评 / 禁言时昵称与邮箱标红并在邮箱后显示处罚状态标签；下方用 `el-descriptions` 展示个性签名、注册时间、最后登录、登录地点（IP）、备注信息、停用原因及处罚原因 / 解封时间等私密资料，标签统一四字定宽对齐；邮箱或账号与昵称重复时不重复展示，手机号暂不展示），列表行内同时展示文章数、粉丝量、获赞、阅读等关键数据。用户处罚记录列表与用户管理列表行高一致，被处罚用户列只展示登录账号 / 邮箱，悬浮同样可看该资料卡；已解除原因在状态标签 tooltip。
- 管理操作接入操作日志（`@Operlog`）。

### 举报处理联动

处理举报且结论为成立、目标为 **用户** 时，处置动作新增：

- `commentBan`：禁评用户
- `muteUser`：禁言用户

选择后必须填“处罚时长”和“对用户展示的处罚原因”（弹窗会按举报理由字典与补充说明预填一段具体原因，管理员可修改；原因不允许留空）。结论、`sys_user_restriction` 记录、给被处罚用户的处罚通知、给举报人的处理反馈同一事务提交，任一步失败整体回滚。举报单 `handle_action` 记 `commentBan` / `muteUser`，处罚记录 `source=report, source_id=举报单id`。原 `unpublish`（文章下架）与 `disableUser`（停用用户）行为不变；禁评/禁言动作只能用于用户目标，驳回时强制不执行处罚。

## 通知与用户侧提示（必须写明原因）

- `sys_notice_type` 字典新增 `6 账号处罚`。授予处罚（手动或举报联动）与手动解除时，**在同一事务内**写一条 `sys_notice` 定向私密通知给被处罚用户，notice_type=`6`。
- 授予通知固定写清：处罚类型（禁评/禁言）、**处罚原因原文**、生效时间、解除时间（永久则明确“永久有效（需管理员解除）”）、受限范围与仍可做的操作、申诉指引。解除通知写清原处罚类型、解除时间、原处罚原因和解除说明。**原因不允许空**：手动入口表单必填，举报联动同样必填；服务端 `grantInTransaction` 兜底校验，通知插入失败会使整笔处罚回滚。
- 客户端登录/刷新时 `/api/getInfo` 顶层新增 `restriction`（无则 null）：`{ id, type, reason, startTime, endTime }`，实时查询数据库，不写进 Redis 登录会话快照。客户端 `useRestriction()` 保存并按 `endTime` 计算是否生效，每 30 秒心跳，到期后页面提示自动消失。
- 受限提示位置：
  - 评论区（`CommentSection`）：登录且被禁评或禁言时，编辑区显示“你当前处于禁评/禁言期，暂不能发表评论或回复”、具体原因与解除时间；回复按钮隐藏。
  - 编辑器（`editor/new`）：禁言时顶部常驻提示；发布/保存/提交审核按钮置灰，仍可编辑与本地自动保存草稿。
  - 创作者文章管理：禁言时顶部常驻提示；提交审核 / 重新上架置灰；撤回审核、下架已发布文章、删除、管理专栏归属保持可用。
  - 创作者专栏管理：禁言时顶部常驻提示；新建专栏、编辑专栏按钮置灰；删除专栏、管理专栏内文章仍可用。
- 服务端是最终权威：被拒不依赖前端状态。受限写接口统一抛业务码 **604**（`USER_RESTRICTED_CODE`，HTTP 映射 403），信封 `data.restriction` 带当前生效处罚（含原因、到期时间）；`apiFetch` 收到 604 时同步刷新本地处罚状态，页面上即使旧状态未更新也会立刻切到受限提示。
- 通知中心与通知详情新增“账号处罚”徽标（noticeType=6，橙红警示色）。

## 服务端校验点

`UserRestrictionService.assertAllowed(userId, capability)`（`comment` 禁评或禁言都拒绝；`publish` 仅禁言拒绝）接入各服务写入口、早于频控/事务/写库：

1. `PostCommentService.create` → `comment`（禁评与禁言都拦评论/回复）。
2. `PostArticleService.create` → `publish`（新建草稿也拦）。
3. `PostAuditService.submit` → `publish`（先于每小时限频自增与并发锁，被拒不消耗配额）。
4. `PostSubjectService.create` / `update` → `publish`。
5. `PostArticleService.update` → `publish`，但放行“本人仅把已发布文章改为已下架”和“无实际内容变化”的请求——放行只认值未变的标题 / 简介 / 正文 / 封面与专栏归属（`subjectId`），请求里其余键（署名 / 来源 / 排序 / 定时发布等）值确有变化时照常过校验；所有内容改动、重新上架、提交修改都会被拦。

不挂校验的写操作：评论/文章删除自己的内容、评论点赞/文章点赞、关注、收藏/取消收藏、专栏订阅、反馈、举报、通知已读、个人资料/头像/密码等；审核撤回 `PostAuditService.withdraw` 与文章删除 `PostArticleService.remove` 也不拦。

## 接口速览

| 方法与路径 | 鉴权 | 说明 |
| --- | --- | --- |
| `GET /api/system/restriction/list` | `system:restriction:list` | 处罚记录分页、筛选（状态由服务端实时推导） |
| `POST /api/system/restriction` | `system:restriction:add` | 手动处罚：`{ userId, type, reason, duration, endTime? }` |
| `PUT /api/system/restriction/:id/revoke` | `system:restriction:revoke` | 提前解除：`{ reason? }` |
| `PUT /api/post/report/handle/:id` | `post:report:handle` | 原举报处理入口；新增 `commentBan` / `muteUser` 及 `restrictionDuration` / `restrictionEndTime` / `restrictionReason` |

共享契约在 `@nest-article/shared`：`UserRestrictionTypeEnum`、`UserRestrictionDurationEnum`、`UserRestrictionStatusEnum`、`USER_RESTRICTED_CODE=604` 及 `types/restriction.ts` 中的管理行 / 用户生效中 / 列表摘要类型。

## 数据库与升级

- 全新环境：`apps/server/db/init.sql` 已包含 `sys_user_restriction` 表（35 号表）、菜单 219 / 2190 / 2191、普通角色 menu 授权（role_id=2）、`sys_dict_data` 88（`sys_notice_type` 值 6）。
- 存量库：勿重跑全量 `init.sql`（会 drop 重建）。按 CHANGELOG 未发布段的“存量库增量 SQL”建表并补种子；若已有同 id 菜单 / 字典请顺延并同步权限串。修改角色菜单后，已登录的管理员需重新登录（或清理会话权限快照）才能看到新菜单与权限。
- 该功能涉及 server（含 shared 契约构建）、admin（用户处罚页 / 用户徽标入口 / 举报处理弹窗）、client（受限提示 / 通知徽标）与 docs，发布时需同批更新；数据库变更与种子必须先执行。

## 相关文档

- [Admin 端概览](/admin/overview)
- [举报模块约定](/client/report)
- [发布与审核流程](/client/publish-audit)
