---
outline: false
aside: false
---

# 发布记录

这里按版本记录部署内容、升级注意事项和对应的 Git 标签。新版本发布时，中版本（minor）在「版本一览」、侧边栏时间线和「版本详情」顶部各追加一条；小版本（patch）不单独成行/成节/成条，并入所属中版本（具体操作清单见 [开发 → 发布记录维护](/development-tips/release-notes)）。分组之间最新的放最上面，同一系列内按发布先后排列。

## 版本一览

<!-- Element 风格折叠表格：中版本行可展开小版本行；数据在 .vitepress/theme/components/ReleaseOverview.vue，维护方式见下方指针 -->

<ReleaseOverview />

## 版本详情

<details class="release-group" open>
<summary>

### v1.19.x（2026-12-16 → 2026-12-18）

</summary>

#### v1.19.0

**发布日期**：2026-12-16　**Git 标签**：`v1.19.0`

用户发言处罚系统与文章预览体验统一（中版本）：独立于「停用账号」新增禁评 / 禁言两档发言处罚（独立管理入口、举报处理联动、服务端强制校验、原因必填与定向通知）；同批统一管理端 / 客户端文章预览版式与提交快照口径，创作者中心草稿、审核中可预览提交快照，已发布文章标题直达正式详情页，并精简客户端预览状态与统计加载逻辑。

##### 新增

- **用户处罚独立入口（admin / server）**：新增 `system/restriction` 模块、表 `sys_user_restriction` 与「系统管理 → 用户处罚」页面（菜单 219，按钮权限 `system:restriction:add` / `revoke`）；支持按用户/类型/状态/来源/时间筛选并解除处罚，新增处罚仅搜索纯注册会员，时长支持 1 小时 / 1 天 / 7 天 / 30 天 / 永久 / 自定义截止时间。
- **同一时刻仅一条生效处罚**：按 `revoked_at` / `end_time` 实时判定生效，到期自动恢复无需定时任务；同档处罚顺延、禁评升禁言立即替代并从当前时刻计算、禁言中拒绝叠加禁评；旧记录保留并标明被替代原因。
- **原因必填 + 必达通知（server）**：处罚原因对人展示且必填（≤255 字）；授予/解除在同一事务内定向通知被处罚用户，写明处罚类型、原因原文、生效/解除时间、受限范围与仍可做的操作；通知中心与通知详情新增「账号处罚」徽标。
- **服务端强制校验（server）**：新增共享业务码 `USER_RESTRICTED_CODE=604`（HTTP 403，`data.restriction` 携带类型、原因、起止时间）；评论发表（禁评/禁言）、文章新建/提交审核、专栏新建/更新、文章更新（仅放行本人下架止损）等接入校验，被拒不消耗提交配额，删除/撤回/互动/资料修改等不拦。
- **举报处理联动（server / admin）**：举报成立可选择 `commentBan`（禁评用户）/ `muteUser`（禁言用户），需选择时长并填写处罚原因；结论、处罚记录（来源举报单）、定向通知与举报反馈同事务提交，驳回不执行。
- **用户管理页与客户端提示（admin / client）**：用户列表返回当前生效处罚徽标并仅对纯会员显示处罚入口；`/api/getInfo` 实时返回 `restriction`，客户端 `useRestriction` 按到期时间刷新；评论区显示受限原因与解除时间并隐藏回复入口，编辑页与创作者文章/专栏管理提示禁言并禁用受限操作，`apiFetch` 收到 604 同步刷新。
- **文档与测试**：新增《用户禁评 / 禁言约定》文档及侧栏入口；新增处罚服务与写入口接入、举报处理联动单测。

##### 修复与打磨

- **文章预览两端统一（client / admin / shared / server）**：预览不再展示简介，版式与字段和文章详情页一致；无专栏统一显示「未归类」；管理端预览发布时间改用共享 `formatDateTime`；客户端写作预览补齐发布时间与专栏名；创作者中心草稿、审核中支持预览提交快照（与管理端审核预览同一份数据，含提交时专栏归属 `subjectId`），写作页审核中预览同样改用提交快照；已发布文章不再显示预览按钮，标题在新标签页直达正式详情页。
- **自动摘要与预览代码收口（client）**：自动摘要生成前剥离 front matter、围栏代码块与 HTML 注释，修复 `<! more` 残片；抽出 `usePreviewStats` 复用作者卡统计加载并精简预览状态与操作矩阵逻辑。

##### 升级注意

- **含数据库与种子变更**：新增表 `sys_user_restriction`、菜单 `219 / 2190 / 2191`、字典数据 `88`。全新环境直接使用更新后的 `init.sql`；存量库勿重跑全量 `init.sql`（会 drop 重建），执行 `CHANGELOG.md`「v1.19.0」中的存量增量 SQL；执行前核对本库未占用对应 id，执行后已登录管理员需重新登录以刷新权限快照。
- **server / shared / admin / client / docs 同批更新**：评论、发文、提交审核、专栏等写入口接入处罚校验；客户端使用新增的 `restriction` 字段与预览改动。
- **历史被污染简介可选清理**：若存量 `post_article.desc` / `post_article_audit.desc` 含 `<! more` 残片，可执行 `CHANGELOG.md`「v1.19.0」修复段的清理 SQL（先备份）。

#### v1.19.1

**发布日期**：2026-12-17　**Git 标签**：`v1.19.1`

用户管理与处罚列表体验补充（patch 版）：精简用户处罚弹窗并直接在标题展示目标账号；用户管理列表新增文章数 / 获赞 / 阅读关键数据、生效处罚行标红与行内解除处罚，账号悬浮资料卡抽成通用 `UserHoverCard`（资料区改用 Element Plus `el-descriptions`）；用户处罚记录列表对齐用户列表行高、仅展示登录账号并复用同一资料卡。无数据库结构变更。

##### 修复

- **用户处罚弹窗与列表标识优化（admin）**：从用户管理行进入时移除顶部用户搜索，标题压缩为「处罚 账号」；禁评 / 禁言影响说明、时长规则与原因提示合并去重；用户列表中处于生效处罚的用户整行浅红底、账号名红色加粗。
- **用户管理列表信息增强（admin / server）**：账号悬浮资料卡展示头像、昵称与性别后缀、邮箱、个性签名，以及注册时间、最后登录、登录地点（IP）、备注信息、停用原因、禁评 / 禁言原因与解封时间等（手机号字段保留暂不展示；重复邮箱 / 登录账号自动去重）；行内新增文章数 / 获赞 / 阅读统计列（服务端分页内一次 GROUP BY 批查），生效处罚行内可直接「解除处罚」。
- **通用用户悬浮资料卡组件（admin）**：资料卡抽为 `components/UserHoverCard`，支持任意用户对象与 `#reference` 插槽；资料区使用 `el-descriptions` 并保持标签四字对齐；处罚展示与解除确认公共逻辑收进 `useRestrictionAdmin`。
- **用户处罚记录列表行高对齐与资料卡接入（admin / server）**：处罚列表与用户管理列表行高一致，被处罚用户列只展示登录账号 / 邮箱并悬浮复用 `UserHoverCard`；已解除 / 被替代原因收进状态标签 tooltip；列表接口随行返回 `userInfo` 资料摘要。

##### 升级注意

- 无数据库 / 种子 / 环境变量变更，无需执行 SQL；本版本为 v1.19.0 的补充，server（含 shared）新增用户列表聚合字段与处罚列表 `userInfo` 资料摘要，admin 使用新字段展示，发布时重建 server / admin / docs 即可（client 无改动）。

#### v1.19.2

**发布日期**：2026-12-18　**Git 标签**：`v1.19.2`

用户处罚交互与列表筛选体验打磨（patch 版）：重设计用户处罚弹窗与结构化二次确认弹窗；处罚入口统一收敛到用户管理列表行内发起，用户处罚页只保留查询与解除；新增公共列表筛选外壳 `FilterBar` 并率先落地用户处罚列表（主筛选 + 更多筛选折叠、服务端 `keyword` 同时匹配昵称与登录账号、去掉列表下方刷新工具条）；同步按领域整理 admin composables 目录。无数据库结构变更。

##### 修复

- **用户处罚弹窗重设计（admin）**：标题栏内置目标用户胶囊（头像 / 昵称首字回退、昵称 / 账号与「注册会员」标识）；禁评 / 禁言改为带图标、影响范围与规则说明的双选卡片；时长下拉旁实时展示预计解除时间（永久提示需手动解除，自定义截止时间默认当天 23:59:59 并禁用过去日期）；表单改为顶部对齐标签。
- **结构化处罚二次确认弹窗（admin）**：新增 `GrantConfirmDialog` 替代 `ElMessageBox` 长段纯文本，以目标用户卡、处罚类型标签与时长、处罚原因块和「确认后立即生效并通知用户」提示组织信息，支持返回修改；目标用户展示逻辑抽为 `useRestrictionTarget` 供新增与确认弹窗共用。
- **处罚入口收敛到用户管理（admin）**：移除用户处罚列表「新增处罚」按钮与独立新增弹窗，`GrantRestrictionDialog` 收敛为指定用户模式，新增处罚统一从用户管理列表行内发起；用户处罚页只处理查询与提前解除。
- **公共筛选外壳 FilterBar 与用户处罚列表改造（admin / server）**：新增 `apps/admin/src/components/FilterBar` 通用筛选外壳（主筛选 + `#more` 折叠区、生效条件数徽标、统一标签 56px / 控件 180px / 日期 256px）；用户处罚列表主筛选收敛为「用户关键词 / 处罚类型 / 记录状态」，来源与处罚时间收进更多筛选，去掉列表下方刷新工具条；服务端列表接口新增可选 `keyword` 参数同时模糊匹配昵称与登录账号。

##### 工程化

- **管理端 composables 按领域整理（admin）**：`apps/admin/src/composables` 整理为 `common/`、`auth/`、`post/`、`system/` 四个目录，同步更新显式 import 路径、注释、文档路径与 `auto-imports.d.ts`，运行时行为不变。

##### 升级注意

- 无数据库 / 种子 / 环境变量变更，无需执行 SQL；本次改动集中在 admin 与 server（`GET /system/restriction/list` 新增可选 `keyword` 参数，向后兼容），发布时重建 server / admin / docs 即可（client 无改动）。

#### v1.19.3

**发布日期**：2026-12-18　**Git 标签**：`v1.19.3`

管理端列表筛选区统一为 FilterBar 外壳（patch 版）：将 v1.19.2 新增的公共筛选外壳 `FilterBar` 推广到系统管理、内容与互动管理、审核队列与监控日志等全部管理端列表页——主筛选最多 3 项，其余条件折叠进「更多筛选」并显示生效条件数徽标，统一标签与控件宽度；移除各页旧筛选表单、自写搜索 / 重置按钮与列表右上角刷新 / 搜索开关（用户管理保留显隐列开关），并修复参数配置页创建时间筛选未接入列表查询的问题。无数据库结构变更。

##### 修复

- **参数配置页创建时间筛选生效（admin）**：系统管理 → 参数配置的「创建时间」范围此前未传入列表查询参数，现已通过 `addDateRange` 接入 `GET /system/config/list` 的 `params.beginTime / endTime`，与其它列表页口径一致。

##### 工程化

- **管理端列表筛选区统一接入 FilterBar（admin）**：在 v1.19.2 基础上，把公共筛选外壳 `FilterBar` 应用到全部管理端列表页——系统管理（通知公告 / 参数配置 / 菜单管理 / 角色管理 / 角色成员 / 分配用户 / 用户管理 / 字典管理）、内容与互动管理（专栏 / 收藏集 / 评论 / 文件 / 关注 / 点赞 / 举报 / 反馈 / 文章列表 / 审核队列）与监控（操作日志 / 登录日志 / 在线用户 / 定时任务 / 调度日志）统一为「主筛选 + 更多筛选」结构：每页主筛选保留最多 3 个高频条件，其余条件收进「更多筛选」折叠区并显示生效条件数徽标；统一标签最小宽度 56px、输入 / 下拉 180px、日期范围 256px，去掉各页原先参差的内联宽度与下拉 `@change` 自动查询，统一由搜索 / 重置按钮驱动（输入框保留回车搜索）。
- **移除列表刷新 / 搜索开关并保留显隐列（admin）**：各列表页移除列表下方 `RightToolbar`（刷新与显隐搜索开关），`RightToolbar` 新增 `showRefresh` 开关（默认开启，用户管理页以 `:show-refresh="false" :show-search="false"` 仅保留列显隐）；清理各页不再使用的 `Search / Refresh` 图标导入、`queryRef` 与筛选表单引用，并补全 `useCrud` 查询初值字段确保重置后筛选条件全部归位。

##### 升级注意

- 无数据库 / 种子 / 环境变量变更，无需执行 SQL；本次改动仅集中在 admin（列表筛选外壳迁移与参数配置日期筛选修复），发布时重建 admin / docs 即可（server / client 无改动）。

</details>

<details class="release-group">
<summary>

### v1.18.x（2026-12-16）

</summary>

#### v1.18.0

**发布日期**：2026-12-16　**Git 标签**：`v1.18.0`

审核批注与审核界面升级（中版本）：管理端审核抽屉改为 AI 审核意见居中的工作台，审核人可进入带批注的全屏预览逐条修改批注文字并选择「要求修改 / 忽略」；审核结论提交前强制逐条处理，确认后的批注随审核记录落库，驳回时把「要求修改」的批注反馈给作者只读查看。同批重做审核记录卡片与通过 / 驳回确认弹窗，审核流程图改用原生 SVG/CSS 渲染并移除 G6 依赖；含 `post_article_audit.review_annotations` 增量列，server / admin / client 须同批更新。

##### 新增

- **公共预览批注层（editor，admin / client 共用）**：`ArticlePreview` 新增可选 `annotations` 能力——按忽略空白口径在标题 / 简介 / 正文定位摘录并高亮（支持 `occurrence`、跨粗体/链接等行内节点，定位不到时降级为未定位批注卡不丢意见）；宽屏左侧固定批注栏按正文位置排布、重叠避让并绘制 SVG 引线，点击卡片/高亮双向选中；`#annotation-card` 插槽可自定义编辑文字与操作按钮，不传时内置只读卡片，窄屏变为纵向批注列表；组件默认行为与版式不变。
- **审核意见居中工作台（admin）**：待审核记录默认不展示整篇正文；中间主区域展示 AI 风险等级、总体理由、命中分类与逐条命中（分类 / 摘录 / 原因 / 处理状态），每条带「查看详情」；「查看全文」可看整篇。中间顶部标题栏（AI 审核意见 + 状态 + 重新分析 / 查看全文）sticky 固定在滚动区顶部，滚动区用 `scrollbar-gutter: stable` + 8px 间距留出独立滚动条槽；中 / 高风险、截断、含图片、AI 未启用 / 分析中 / 失败均有明确提示；修改稿可切换「修改稿（AI 批注）/ 当前线上版本」预览。
- **审核结论确认弹窗重设计（admin）**：新增独立 `AuditConfirmDialog` 取代 ElMessageBox 纯文本——顶部通过 / 驳回图标与标题、文章书名、结果影响说明条；通过且 AI 中 / 高风险时用带风险标签的提示块分行展示 AI 理由与「请确认已人工核对正文」；驳回时展示将反馈的批注条数、总体备注摘录与系统通知说明；底部主 / 危险按钮与取消并排，宽度自适应窄屏。
- **审核记录卡片与时间线重设计（admin）**：右栏统一为「审核记录」时间线，独立浅灰圆角面板内每条记录是一张白色卡片；记录卡片由 `AuditRecordCard` 统一渲染当前待审核 / 已办结 / 历史记录——首行固定为《文章标题》+ `post_article_source` 来源字典标签 + `ⓘ`，右侧为状态标签（已通过 / 未通过 / 已撤回；当前待审核记录省略）与弱化的记录类型。`ⓘ` 在 hover / 键盘 focus 时用 tooltip 展示提交时间、作者、专栏、来源（修改稿与线上不一致时附「原：…」）；已办结记录在下方展示审核人、办结时间与备注，待审核的「审核处理」输入区嵌在当前卡片。
- **逐条批注处理与校验（admin / server）**：带批注预览中可编辑批注文字（默认取 AI 原因，≤200 字）、选「要求修改」或「忽略」（再次点击恢复待确认），并提供「全部忽略」快捷操作；提交审核结论前必须逐条处理所有 AI 命中（服务端强校验：未传 / 少传 / 下标重复越界 / 非法取值均 400）；有任意「要求修改」时只能驳回，全部忽略或无命中才可通过；有「要求修改」批注时总体驳回理由可不填，否则驳回仍必填。
- **审核批注落库与作者反馈（server / shared / client）**：审核记录新增 JSON 列 `review_annotations` 保存每条 AI 命中的最终处理（`hitIndex / decision / tag / label / excerpt / note`），与审核结论、文章状态、审核结果通知同事务落库；驳回且有「要求修改」批注时，作者侧 `my/latest` 只返回这些确认批注（`feedbackAnnotations`，不含忽略项、决策字段与原始 AI 命中），通过 / 待审核时返回空数组；审核结果通知在驳回且带批注时说明「共 N 条要求修改批注，请进入编辑器查看」；作者编辑器顶部未通过横幅展示批注数量与「查看批注（N）」按钮，打开只读批注预览。
- **管理端已办记录只读回查（admin）**：已办结记录仍展示 AI 命中与每条最终处理结果，可打开只读批注预览查看审核时确认的批注文字；不再显示忽略按钮或提交结论入口。

##### 工程化

- **审核流程图去 G6（admin）**：审核流程图改用原生 SVG 折线 + HTML 节点 + CSS 动画渲染，保留状态高亮、流动虚线与驳回回环；布局抽为纯函数，移除 `@antv/g6` 依赖及 lockfile 记录，约 353KB gzip 的图库分包不再下发。
- **管理端首屏分包优化（admin）**：修正 mermaid 等懒加载依赖的公共分组，去掉过宽的 vendor 兜底分组，mermaid / katex 等仅随正文渲染按需加载；首屏预加载资源（gzip）由约 2.4MB 降至约 386KB。
- **审核前端结构整理（admin）**：审核记录卡片、确认弹窗、逐条意见面板与通用 `audit-flow` 渲染 / 布局引擎拆分，字典与选项收进 composables；后续头像审核、存档文件审核可复用流程引擎。

##### 升级注意

- **含数据库变更**：`post_article_audit` 新增 JSON 列 `review_annotations`。全新导入 `init.sql` 无需处理；存量库勿重跑全量 `init.sql`（会 drop 重建），执行 CHANGELOG.md「v1.18.0」中的存量库增量 SQL 即可。旧记录 `review_annotations` 为 `NULL`：已办结旧记录仍可查看 AI 命中（显示为 AI 建议），不影响现有数据。
- **server / admin / client 三端同批更新**：client 使用新增的 `feedbackAnnotations` 字段与只读批注预览；admin 使用新的逐条批注提交流程；editor 等共享包需按工作区依赖重新构建。
- 发布 / 部署后若还运行着旧版前端，提交审核不会带上逐条批注，服务端会拒绝有 AI 命中的记录；请先更新前端或清理旧缓存再审核。

#### v1.18.1

**发布日期**：2026-12-16　**Git 标签**：`v1.18.1`

工程化清理（patch 版）：移除 admin 中与 Vite 自动导入重复的 Vue 运行时 API 显式导入；时间格式化统一复用共享包 `@nest-article/utils` 的 `formatDateTime`，删除 admin 本地 `@/utils/format` 及 client / admin 中重复的时间 helper，界面与行为不变。

##### 工程化

- **Vue 自动导入去重（admin）**：`auto-import` 已启用 `imports: ['vue', 'vue-router', 'pinia']`，移除审核组件与 `useLogin` / `useForm` 中重复的 `computed / ref / reactive / getCurrentInstance` 等显式导入；保留纯类型导入和入口 `main.ts` 的 `createApp`。
- **时间格式化收口共享工具（admin / client / utils）**：删除只包一层 dayjs 的 `apps/admin/src/utils/format.ts`，admin 审核队列、审核记录卡、审核规则、待办列表改用共享 `formatDateTime`（占位仍为 `—`，分钟级格式通过参数指定）；移除 `WorkbenchTodoList` 的本地 `formatTime`、`ruleDisplay` 的 `formatMinute`，client 通知详情 / 通知中心也改用共享的 `formatDateTime` 并去掉本地 helper 与 dayjs 导入。

##### 升级注意

- 无数据库变更、无接口变更、无环境变量或配置变化，无需执行 SQL；仅 admin / client 前端代码清理，发布时重新构建并更新这两个前端镜像即可（文档站同步重建）。


</details>

<details class="release-group">
<summary>

### v1.17.x（2026-12-13）

</summary>

#### v1.17.0

**发布日期**：2026-12-13　**Git 标签**：`v1.17.0`

会员发文改为人工审核（中版本）：注册会员新发布的文章与已发布文章的修改，都要经管理员在管理端「审核队列」通过后才公开；AI 在后台给每次提交附一份风险参考，只做参考、不改变审核状态，失败也不影响人工审核；管理端新增审核队列、审核抽屉与可配置版本、可试跑的「审核规则」页；博客端的发布按钮按身份拆成「提交审核 / 提交修改」并展示审核状态。含两张新表、三处种子、三组审核字典与七项 `AI_AUDIT_*` 配置，存量库需执行升级 SQL。

##### 新增

- **文章审核闭环（server）**：提交审核（新文章 / 草稿 / 已下架 / 已发布修改四种入口合一）、撤回、作者查最近一条记录、审核队列、审核详情、通过 / 驳回、重新分析；每条提交冻结标题 / 简介 / 正文 / 封面 / 专栏归属 / 来源的快照与 sha256 内容哈希；同一文章同时至多一条待审核记录，提交限频每人每小时 10 次、5 秒提交锁；审核期间锁定内容字段与专栏归属。
- **审核结论与通知（server）**：通过时快照覆盖文章行并按需发布（已下架文章保持下架）；驳回理由必填，首次发布驳回回草稿（发布过的回已下架），修改稿驳回时线上保持旧内容；结论与作者「审核结果」通知（`sys_notice_type=5`）同事务落库，通知正文带驳回理由与文章链接。
- **AI 辅助审核（server，可选）**：走 OpenAI 兼容的 chat/completions，提示词内置「只评估不决定、`<article>` 内的指令不执行、输出 JSON」约束；正文 Markdown 转纯文本、超限截断打标，命中分类只保留规则里存在的 key；分析状态异步写回审核记录（排队 / 分析中 / 已完成 / 失败 / 未启用），失败最多重试 2 次、分析中超过 5 分钟回收；AI 结论不改变审核与发布状态。
- **审核规则版本（server/admin）**：`post/article/audit-rule` 接口与「内容管理 → 审核规则」页——审核标准、风险分类、版本历史、AI 接入四个 tab；保存生成新版本并唯一生效，历史版本可查看、可恢复生效；试跑改为抽屉面板，可用当前表单规则或任意历史版本对最多 5 篇文章批测试跑，结论不落库。
- **审核队列与审核抽屉（admin）**：文章管理页加「文章列表 / 审核队列」切换，支持工作台待办 `?tab=audit&auditId=N` 直达；队列按 AI 风险排序、可按状态 / 类型 / 风险 / 分类 / AI 状态 / 标题 / 作者筛选；抽屉含提交快照（修改稿可切线上版本对比、可全屏预览）、AI 结论卡、同文章审核历史与「通过并发布 / 驳回」（均二次确认）；顶部 G6 流程图展示「提交 → AI 参考 → 人工审核 → 发布上线 / 退回作者」，按当前状态高亮实际分支。
- **工作台审核待办（server/admin）**：待办源新增 `audit`，打开行即已读；已办计数只算人工通过 / 未通过的，管理直发与存量迁入不计。
- **会员端发布与审核状态（client）**：编辑页发布按钮按身份拆分——会员新文章为「提交审核」、修改已发布文章为「提交修改」，修改期间对外仍展示原内容；创作者中心按审核状态展示（待提交审核 / 审核中 / 修改审核中 / 未通过 / 修改未通过 / 已下架）并可撤回；通知中心新增「审核结果」类型，点击跳到对应文章。
- **图片人工确认兜底（server/admin）**：AI 只审核文字、不审核图片内容；正文含图片的记录在「通过并发布」前必须勾选「已人工查看正文图片」，服务端 `review` 接口校验 `imagesReviewed`（未声明直接 400），驳回不受限制。

##### 变更

- 管理角色新建 / 修改内容直接生效，并补一条「管理直发、自动通过」记录（`channel=1`）；存量文章在服务启动时幂等迁入「已通过」基线记录（`channel=2`，不送 AI）。
- 服务端删除旧的 `submit-audit`、`audit`、`publish` 三个接口，统一为审核接口族；管理端与博客端需与服务端同批部署。

##### 修复

- 修改稿撤回会把已发布文章错误下架（改为只恢复审核结论缓存）。
- 审核队列列表的 `authorName` / `reviewerName` / `articlePublishStatus` 恒为 null（raw 键改为数据库列名）。
- 通知 DTO 的 `TypeEnum` 缺 4 / 5，导致按类型筛选通知返回 400。
- `config/index.ts` 的 Joi 校验消息含 JSON 花括号导致服务端起不来。

##### 升级注意

- 含数据库变更（新增 `post_article_audit` / `post_article_audit_rule` 两张表、三组审核字典、菜单 218 / 2180 / 2181 与初始规则种子）：全新导入跑 `init.sql` 无需处理；存量库勿重跑全量 `init.sql`（会 drop 重建），按 CHANGELOG.md 的「存量库增量 SQL」执行。
- 重启 server 后核对存量文章已自动迁入「已通过」基线记录；已登录用户需重新登录获取新菜单与权限；菜单 218 / 2180 / 2181 默认只给超管。
- 配置 `AI_AUDIT_API_KEY` 才启用 AI（留空即纯人工）；启用后正文会发送到 `AI_AUDIT_BASE_URL` 所在的模型服务，正文图片不送审。
- 三端同批部署：旧版前端会调用已删除的审核接口。


#### v1.17.1

**发布日期**：2026-12-13　**Git 标签**：`v1.17.1`

接口文档页修复（patch 版）：发布镜像里 `/docs`（Redoc）与 `/swagger-ui/` 返回 404——两个地址由管理端 nginx 直出静态页，文件来自 `deploy/nginx`，本地 compose 靠 volume 挂载而发布镜像没有挂载。改为构建 admin 镜像时把 `api-docs.html` / `redoc.html` / `redoc/` / `swagger-ui/` 一起 COPY 进镜像，部署侧不再依赖挂载。

##### 修复

- **发布镜像里接口文档页 404（admin）**：发布版点「服务工具导航」→ Swagger UI / Redoc 时 `/swagger-ui/`、`/docs` 直接 404（nginx `try_files` 落空）。admin 镜像现内置这四个静态资产，与 `deploy/nginx` 同源维护；已验证无挂载容器下 `/docs`、`/swagger-ui/` 及其 CSS/JS 均 200。生产上需服务端 `SWAGGER_ENABLE=true` 才能加载规格（默认关闭）。


#### v1.17.2

**发布日期**：2026-12-13　**Git 标签**：`v1.17.2`

AI 接入改为管理端多 key 配置（patch 版）：AI 辅助审核的接口地址、模型、API Key 等从「只能改服务端 `.env`」改为在管理端「审核规则 → AI 接入」里维护——配置按表格管理，可存多份（不同厂商各一份），同一时间只有一份「使用中」，审核与试跑都用它；密钥加密落库、界面只回显掩码、支持测试连接，保存即热生效；不再读取 `AI_AUDIT_*` 环境变量，没有使用中的配置时 AI 关闭、审核照常人工。同批把审核规则页的白面板改为撑满视口高度，切换 tab 页面高度不再跳动。

##### 新增

- **AI 接入配置表格（server/admin）**：新增配置表 `post_ai_audit_config`（多行：每行一套 接口地址 / 模型 / 密钥 / 高级参数，含配置名称，同一时间只有一行「使用中」）与接口族 `GET /post/article/audit-rule/ai`、`POST /ai`、`PUT /ai/:id`、`PUT /ai/:id/enabled`、`DELETE /ai/:id`、`POST /ai/test`；密钥用 AES-256-GCM 加密存库（加密密钥由 `JWT_SECRETKEY` 派生），接口只返回掩码（`sk-12345*****abcd`，与 DeepSeek 控制台一致）、明文永不返回；保存 / 启停 / 删除后热生效，不需要重启服务。管理端页面是配置表格：行内「启用 / 停用」切换使用中的那份（启用一份自动停用其它份），编辑弹窗里密钥留空表示不改、可勾选清除，高级设置（超时 / 送审上限 / 轮询间隔 / 附加请求体）按行独立保存。
- **测试连接与试跑（admin）**：「测试连接」用当前填写值或该行已保存的密钥发一次最小请求，验证密钥 / 地址 / 模型是否可用；试跑与审核都使用「使用中」的那份配置。

##### 变更

- **移除 AI 相关的服务端配置项（server）**：删除 `AI_AUDIT_*` 环境变量、`aiAudit` 配置组与 `AI_AUDIT_SECRET` 覆盖，AI 配置全部改由管理端维护；加密密钥固定由 `JWT_SECRETKEY` 派生。
- **启停只在列表操作（admin）**：新建 / 编辑弹窗不再带「使用中」开关；新建第一份配置建完即启用，之后新建的默认备用；编辑保存不改变该行的启停状态。

##### 修复

- **审核规则页切换 tab 高度跳动（admin）**：白面板改为撑满剩余视口高度、底边固定在页面底部，tab 内容过长时在面板内部滚动；极矮屏保留 `min-height` 兜底，不再因切换 tab 让整页高度忽长忽短。

##### 升级注意

- 含数据库变更（新增 `post_ai_audit_config` 表）：全新导入跑 `init.sql` 无需处理；存量库勿重跑全量 `init.sql`（会 drop 重建），按 CHANGELOG.md 的「存量库增量 SQL」建表；之前已按单行版建过该表的，执行 ALTER 段保留原有配置（`name` 回填「默认配置」）。
- 升级后请到「AI 接入」新建一份配置并启用，否则 AI 处于未启用状态（不影响人工审核）；轮换 `JWT_SECRETKEY` 后已保存的密钥会解不开，需要在管理端重新填写一次。
- **server 与 admin 需要重建 / 同批更新**（server 新增表与接口、移除 AI 环境变量；admin 新增配置表格），client 无变化。升级后原先写在 `.env` 的 `AI_AUDIT_*` 不再生效。



</details>

<details class="release-group">
<summary>

### v1.16.0

</summary>

**发布日期**：2026-12-13　**Git 标签**：`v1.16.0`

评论点赞（中版本）：前台每条评论可点赞，评论作者在通知中心收到「收到的评论赞」，管理端在「点赞管理」页与文章赞并成一条时间线逐条追踪。点赞数读时 COUNT（新表 `post_comment_like` + 唯一索引），不给 `post_comment` 加冗余列，写路径没有计数要维护；本次只新增一张表，无菜单 / 权限变更。

#### 新增

- 评论区操作行新增点赞按钮（「时间 · 赞 · 回复 · 删除」，窄屏放不下时整项换行）：已赞为实心图标，数量为 0 时显示「赞」；登录用户可点赞 / 取消，重复操作幂等，游客点击弹登录框；点赞走乐观更新，以服务端返回校准、失败回滚。
- 通知中心「赞和收藏」栏新增第三个子栏「收到的评论赞」（标签不折字，窄屏放不下时整组换行）：行形态与收到的赞一致，引用行放被点赞的评论内容，点击直达该评论；未读并入「赞」分类，与文章赞共用一条已读水位，自己赞自己不算。

#### 变更

- 「交互管理 → 点赞管理」的列表同时列出文章赞与评论赞（按点赞时间并成一条线，最新在前），新增「类型」列（文章 / 评论 / 回复）与「点赞类型」筛选（全部 / 文章 / 评论）；回复行的「@被回复人」并进「被点赞的评论」列，紧贴内容展示成「@某人：内容」。
- 搜索合并为一个「关键字」入口，同时模糊匹配文章标题与被点赞评论的内容，与类型 / 点赞人 / 时间条件任意组合（原「文章标题」「评论内容」两个输入框与 `title` 参数取消，改为 `keyword`）。
- 评论赞不再有独立的记录页、列表接口与 `post:commentLike:*` 权限串：删除按类型分流（文章赞回减文章点赞数，评论赞只清记录，前台计数读时 COUNT 自然回落），批量删除跨两类时页面按类型分组、各发一次请求。
- 删除评论（本人 / 管理端）在同一事务里清掉被删评论及其级联后代的点赞记录，不留指向已删评论的悬挂记录。

#### 修复

- 进通知中心后角标不再残留：带未读时硬加载 / 刷新通知中心，头部未读数拉取与进栏已读打点同时发出，旧响应晚一步到达会把刚清掉的角标盖回来；现在未读数响应若在途期间遇到过已读打点，就丢弃重拉。
- 评论区操作行窄屏不再把「回复」挤成两行（放不下时整项换行、各项不压缩，≤400px 列间距收窄）；通知中心「赞和收藏」子栏窄屏不再折字（标签不折行，放不下时整个 pill 换行）。
- 管理端点赞管理工具栏「删除」改为显式无参调用：此前直接绑方法会把点击事件当成单行 `row` 传进去，批量删除只删一条、确认文案也只算 1 条。

#### 文档

- 新增「评论点赞约定」页，开发约定与计数口径约定同步（读时 COUNT 作为冗余列模板的例外已写明）。

#### 升级注意

**含数据库变更：只新增 `post_comment_like` 一张表，无菜单 / 权限变更。** 全新导入跑 `init.sql` 无需处理；存量库勿重跑全量 `init.sql`（会 drop 重建），按下面的增量 SQL 建表即可。更新 server / client / admin / docs 镜像并 reload `blog-nginx` 生效。

接口变化：`GET /post/like/list` 新增可选参数 `type`（all / article / comment，缺省 all），原 `title` 收敛为 `keyword`（一个入口同时匹配文章标题与被点赞评论的内容），返回行新增 `likeType` 与评论相关字段——不传 `type` 时返回两类点赞（此前只返回文章赞）；其余接口无变化。

```sql
create table if not exists post_comment_like (
  id int not null auto_increment comment '评论点赞 id',
  comment_id int not null comment '被点赞的评论 id',
  user_id int not null comment '点赞用户ID',
  create_time datetime(3) default current_timestamp(3) comment '点赞时间（毫秒粒度，互动通知水位比较列）',
  primary key (id),
  unique key uk_comment_user (comment_id, user_id),
  key idx_user_id (user_id)
) engine = innodb comment = '评论点赞库';
```

</details>

<details class="release-group">
<summary>

### v1.15.0

</summary>

**发布日期**：2026-12-12　**Git 标签**：`v1.15.0`

client 收尾（中版本）：把 12-12 收尾盘点里拍板排期的 16 项做完，前台这一阶段的功能到此定型；另含服务端两处排序修复与博客入口 nginx 的一处配置修正。实施中另修两处盘点外的问题（个人空间统计、作者本人查看自己的非公开文章）。

#### 新增

- 全站补 `canonical` 与 `og:url`（剔除 utm 等跟踪参数），搜索结果页规范到根地址并 noindex；文章 `og:image` 与结构化数据的图片改为绝对地址；robots.txt 与站点地图共用同一份「协议 + 域名」推导。
- 编辑器草稿箱面板点删除先弹二次确认，与创作者中心同口径。
- 个人空间页六个列表与首页信息流补上失败态与「重试」按钮，接口失败不再显示成「还没有内容」。

#### 变更

- 窄屏顶栏：768px 及以下把站内导航收进菜单按钮、搜索收成图标，已登录状态下「通知 / 头像 / 退出」不再折行或被遮挡；菜单里带深色模式开关。768px 以上只有搜索框随宽度收缩，已登录昵称在 900px 以下收起只留头像。
- 设置页侧栏在手机上改为顶部横向菜单；个人空间页的 tab 单行横排，排序与搜索框移到下一行；自己空间的「昵称」栏改标「账号」。
- 首页与专栏列表的 tab 下划线贴回分隔线：tab 撑满头部高度、文字垂直居中，与个人空间、创作者中心的 tab 行一致。
- 登录弹窗：注册模式点遮罩、按 Esc 不再关闭；「忘记密码」未填邮箱时直接进重置页再填，只有已填但格式不对才就地提示。

#### 修复

- 页脚、关于页、用户协议与隐私政策里的联系 / 举报邮箱由占位值换成真实站务邮箱。
- 发布弹窗重开保留已选专栏与手写简介：新建模式只在首次打开时初始化发布设置，载入另一份草稿时回到初始态。
- 编辑时会话过期不再重置正文：接口 401 清空登录态后原地重登，不再重新初始化编辑器覆盖正在编辑的内容。
- 收藏集 / 专栏详情页内登录后，「编辑」「本人」「已订阅」等归属 / 订阅标记即时出现，不用手动刷新。
- 个人空间资料卡的阅读 / 获赞统计不再被搜索结果覆盖。
- 文章 / 专栏 / 收藏集不存在时服务端渲染返回 404 并声明 noindex；作者本人可查看自己的草稿 / 已下架文章。
- 账号注销未开放，设置页说明改为直接给出站务邮箱。
- 服务端：通知列表按最新在前（此前没有排序）；文章列表排序补 `id` 次级键，同一秒发布的文章翻页不再偶发重复或遗漏。
- 部署：`deploy/nginx/blog.conf` 此前把 `X-Forwarded-Proto` 一律改写成本层协议，外层代理的 https 被覆盖，站点地图与 robots.txt 里的地址因此是 `http://`。

#### 升级注意

**无数据库/种子变更、无接口破坏性变化**——存量库无需任何 SQL，更新 client / server / docs 镜像即生效（admin 无功能变化，仅版本号对齐）。`blog.conf` 以只读方式挂载进容器，上线时由 `update.sh` 校验并 reload 生效；上线后可打开 `/sitemap.xml` 核对站点地址是否为 `https://`。

</details>

<details class="release-group">
<summary>

### v1.14.x（2026-12-09）

</summary>

#### v1.14.0

**发布日期**：2026-12-09　**Git 标签**：`v1.14.0`

密码重置改为邮箱一次性链接（中版本）：前台不再提供登录后的旧密码改密入口，统一向账号绑定邮箱发送 30 分钟有效、仅可使用一次的重置链接；服务端以 Redis 存储令牌，不新增数据库表。

##### 新增

- 服务端新增三个免登录接口：`POST /api/forgotPassword`（发送重置邮件，未注册邮箱同样返回成功文案防枚举）、`GET /api/resetPassword/verify`（令牌只读预校验）、`POST /api/resetPassword`（校验并原子消费令牌、写入新密码、下线该用户全部旧会话、清登录失败计数）。发信限流：按邮箱 60 秒冷却 / 每小时 5 封，按 IP 每小时 10 封；提交按 IP 每小时 10 次。
- 重置邮件模板：链接指向 `{CLIENT_BASE_URL}/reset-password?token=...`；令牌为 64 位十六进制、Redis 中 30 分钟过期，重新申请即作废旧令牌。
- 前台新增 `/reset-password` 页面（未登录可访问）：无令牌为请求重置表单，带令牌加载即校验并展示新密码表单，成功后引导重新登录；登录弹窗「忘记密码」改为跳转该页。
- 技术文档「密码重置约定」：接口契约、Redis 数据、邮件流程、安全机制、配置与排查。

##### 变更

- 个人设置页「修改密码」入口改为「发送重置邮件」按钮：展示脱敏邮箱、60 秒前端冷却；未绑定邮箱的账号提示联系管理员。
- 新增站点地址配置 `app.clientBaseUrl`（环境变量 `CLIENT_BASE_URL` 优先），`docker-compose.yml` 与 `.env.example` 同步。

##### 升级注意

**无数据库/种子变更、无接口破坏性变化**。线上 `.env` 需新增 `CLIENT_BASE_URL`（如 `https://你的域名`）并重建 server 容器，否则密码重置接口会拒绝发信；邮件功能依赖既有 `MAIL_*` 配置（`MAIL_ENABLED=true` 且 host/user/pass 齐全）。admin 端个人中心「修改密码」（旧密码 + 新密码）不受影响。

#### v1.14.1

**发布日期**：2026-12-09　**Git 标签**：`v1.14.1`

密码重置安全加固（patch 版）：重置令牌迁到 URL fragment 并将预校验改为 POST，异常/操作/nginx 日志全链路脱敏；忘记密码与注册验证码统一三态响应防枚举；重置令牌改按用户索引管理，后台发信补 3 次指数退避重试。无数据库/种子变更。

##### 安全

- **重置令牌不再进入 URL 查询串与服务端日志**：邮件链接改为 `/reset-password#token=...`（fragment 不随请求发送，不进 nginx/Referer/服务端日志），前端读入后立即清除地址栏；删除 `GET /resetPassword/verify`，改 `POST /resetPassword/verify` 仅在请求体传令牌；异常过滤器与操作日志对 token/password 打码，nginx 三份配置访问日志不记录 query、Referer 去 query 并下发 `Referrer-Policy`。
- **忘记密码防枚举**：未注册/已注销与正常账号返回同一文案与状态，并执行等价的索引清理与建令牌（dummy userId）；发信异步化，SMTP 耗时与失败不影响响应。
- **重置令牌按用户索引管理**：新增 `pwd_reset_token_index:<userId>` Set（TTL 31 分钟），重新申请只按索引作废旧令牌，去掉全库 `KEYS` 扫描；`GETDEL` 消费后 `SREM`，索引过期或清理失败不影响改密。
- **注册验证码防枚举**：`POST /api/register/emailCode` 三态统一返回「验证码已发送，请查收邮件」，仅未注册实际发码；限流前置于账号查询，SMTP 失败也保持成功响应并清理验证码与冷却。
- **重置邮件后台重试**：失败按 500ms/1000ms 指数退避最多尝试 3 次（首次 + 2 次重试），仍失败回收令牌与邮箱冷却并记内部日志。

##### 变更

- 已注册邮箱申请注册验证码也会消耗 60 秒冷却与小时配额（与未注册同口径）。
- 旧版 `?token` 链接与 `GET /resetPassword/verify` 移除，旧邮件链接需重新申请。

##### 升级注意

**无数据库/种子变更；重置接口有小范围契约变化（GET verify → POST、链接改 fragment），client 与 server 须同批部署**——全新导入与存量库均无需任何 SQL。

#### v1.14.2

**发布日期**：2026-12-09　**Git 标签**：`v1.14.2`

邮箱归一化与唯一约束（patch 版）：注册、邮箱验证码、忘记密码与后台创建/编辑、Excel 导入统一先 `trim + toLowerCase` 再查重与入库，大小写/首尾空格变体不再绕过重复校验与发信限流；`sys_user.email` 改可空默认 `NULL`，全新库 `init.sql` 直接内置 `uniq_user_email` 唯一索引。删档内测阶段按全新库初始化，不提供存量迁移脚本。

##### 安全

- **邮箱归一化**：`normalizeEmail` 统一用于注册/发码/忘记密码/后台创建编辑/Excel 导入的查重、入库与 Redis 验证码/限流键，大小写和首尾空格变体不再产生重复账号或绕过限流。
- **唯一约束**：应用层新增邮箱占用查重（编辑排除自身、空邮箱不冲突），`sys_user` 增加 `uniq_user_email` 唯一索引兜底并发；空邮箱存 `NULL`，MySQL 多个 `NULL` 不冲突。

##### 升级注意

**含表结构变更（`sys_user.email` 可空默认 `NULL` + `uniq_user_email` 唯一索引）；项目处于删档内测阶段、无存量库兼容需求：按全新库重新初始化即可，本版本不提供存量迁移脚本**。全新部署由 `init.sql` 自动生效；`init.sql` 会 drop 重建，勿在需要保留数据时重跑。

#### v1.14.3

**发布日期**：2026-12-09　**Git 标签**：`v1.14.3`

Redis 敏感凭证与访问鉴权加固（patch 版）：密码重置令牌与邮箱验证码在 Redis 中只存 SHA-256，原始值仅出现在邮件与用户输入侧；Redis 启用 `requirepass`，compose 的 redis 与 server 共用必填的 `REDIS_PASSWORD`，缺失或空值拒绝启动。

##### 安全

- **一次性凭证不落明文**：密码重置令牌的 Redis 键后缀与撤销索引成员改为 `SHA-256(token)`，verify/reset 接口仍收原始令牌、服务端哈希后查询；邮箱验证码只存 `SHA-256(code)` 并按哈希比对。TTL、`GETDEL` 单次消费、按 userId 撤销索引与 dummy 防时序探测保持不变。
- **Redis 访问鉴权**：compose 的 redis 加 `--requirepass` 并带密码 healthcheck；server 通过 `REDIS_PASSWORD` 连接并在启动时 Joi 校验非空；该变量在 compose 中为必填，缺失或为空直接报错，避免生产静默回落到开发默认值。
- **其它明文排查**：登录会话 key 为随机 uuid（非 JWT 明文）、图形验证码用于反自动化、`sys_config` 缓存与 bcrypt 哈希为功能必需，评估后保持现状。

##### 变更

- `.env.example`、server 各环境 yml 示例、Docker 部署文档与 e2e 冒烟脚本同步 Redis 密码配置；本地默认 `redis123` 仅供开箱即用，生产必须替换。

##### 升级注意

**Redis 启用 `requirepass` 属于部署变更**：服务器 `.env` 必须新增 `REDIS_PASSWORD`（建议 `openssl rand -hex 32`），缺失或空值 `docker compose up` 直接报错；随后重建 redis 与 server 容器。Redis 中已签发的旧明文重置令牌（≤30 分钟）会失效，需重新申请。无数据库/种子变更。

#### v1.14.4

**发布日期**：2026-12-09　**Git 标签**：`v1.14.4`

项目文档菜单地址修复（patch 版）：种子不再写死 `http://localhost:8888/manual/`，改为相对路径 `/manual/`，由服务端按 `CLIENT_BASE_URL` 补全为站点对外地址；全新库初始化并重建容器后，「系统工具 → 项目文档」直接打开正式文档站，不再出现 localhost 死链或空白页。

##### 修复

- **外链菜单地址**：`init.sql` 中菜单 2014 的 `path` 改为 `/manual/`；服务端构建路由时对外链菜单（`is_frame=0`）的相对路径按 `app.clientBaseUrl`（环境变量 `CLIENT_BASE_URL`）补全，前端仍以新窗口打开。
- **部署配置**：`.env.example`、Docker 部署文档与上线检查清单补充 `CLIENT_BASE_URL` 说明——同时用于密码重置邮件链接与「项目文档」菜单地址，生产必填。

##### 升级注意

**无表结构变更**。全新库执行 `init.sql` 即为相对路径 `/manual/`；部署时在 `.env` 配置 `CLIENT_BASE_URL`（如 `https://你的域名`）并重建 server 容器，「项目文档」即指向 `CLIENT_BASE_URL/manual/`，未配置时该菜单不可用。

#### v1.14.5

**发布日期**：2026-12-09　**Git 标签**：`v1.14.5`

部署脚本自动初始化 Redis 密码（patch 版）：`deploy/update.sh` 在拉镜像前检查服务器 `.env` 的 `REDIS_PASSWORD`，缺失或为空时用 `openssl rand -hex 32` 生成并写入（已有非空值不覆盖，重复执行幂等，日志不打印密码），解决 v1.14.3 起 compose 必填该变量、旧部署 `.env` 未配置导致升级失败的问题；compose 与 server 的 fail-fast 校验保持不变。

##### 修复

- **部署自动生成 REDIS_PASSWORD**：`update.sh` 覆盖 `.env` 不存在、为空、`REDIS_PASSWORD=` 空值、引号空值与纯空白等情况；存在非空值时原样保留；写入后 `chmod 600 .env`，日志仅提示「已生成 REDIS_PASSWORD」。
- **文档同步**：Docker 部署页、上线检查清单与 `.env.example` 说明首次部署自动生成、可预先自定义；`CLIENT_BASE_URL` 仍需按站点域名配置（密码重置链接用）。

##### 升级注意

**无数据库/种子变更**。已有服务器直接推 release 即可，更新脚本会自动补 `REDIS_PASSWORD` 并重建 redis/server；如需自定义密码，可预先在 `.env` 配置（已有非空值不会被覆盖）。Redis 重建保留数据卷。

#### v1.14.6

**发布日期**：2026-12-09　**Git 标签**：`v1.14.6`

账号邮箱闭环修复（patch 版）：删除用户时释放邮箱唯一索引、图形验证码注册补存邮箱、移除公开的账号存在性接口；同时把 v1.14.5 文档写了但 tag 里实际没有的旧项目卷迁移脚本随本版正式发布（v1.14.5 已发布记录不再回写）。无数据库/种子变更。

##### 修复

- **删除用户释放邮箱**：软删除时同步把 `email` 置 `NULL`，不再永久占用 `uniq_user_email`。此前删号后该邮箱无法再注册/找回，管理员新建与 Excel 导入也会报「邮箱已被使用」。
- **验证码注册补存邮箱**：图形验证码模式下前台注册同样提交 `email`；服务端对省略 email、且 username 为邮箱格式的注册补存归一化邮箱，避免这批账号在邮箱冻结 + 改密只走邮箱之后没有自助找回通道。
- **移除账号存在性接口**：删除 `GET /api/register/check`。前台早已不调用，而前台账号就是邮箱，该接口可被一次 GET 用来判断邮箱是否已注册，使 v1.14.1 的防枚举失效。
- **旧项目卷迁移随版发布**：`deploy/update.sh` 正式带上 `nest-acticle → nest-article` 迁移——停旧容器保留回滚、复制 MySQL/Redis 数据卷并校验、失败不启新栈、旧卷保留；已迁移过则跳过，幂等。

##### 变更

- 发布记录维护口径修正：迁移条目从 v1.14.5 移回本版，已打 tag 的版本段不再回写，避免文档与 tag 内实际脚本不一致。

##### 升级注意

**无数据库/种子变更，无需任何 SQL**。删除用户后邮箱立即释放；存量「无邮箱」账号（v1.14.6 前图形验证码注册或后台创建未填邮箱）不做自动回填，仍无法自助重置密码，可由管理员在「用户管理 → 重置密码」处理或按需手工补 email。部署侧只有 `deploy/update.sh` 变化：服务器 `git pull` 后即生效，从 v1.12.0 及更早版本升级的服务器首次执行会复制旧项目数据卷（旧卷保留作回滚）。

#### v1.14.7

**发布日期**：2026-12-09　**Git 标签**：`v1.14.7`

部署脚本与账号边角修复（patch 版）：`update.sh` 先拉镜像再迁移、迁移前确保辅助镜像可用、项目名跟 `COMPOSE_PROJECT_NAME` 对齐，并把示例默认 Redis 口令 `redis123` 轮换为随机值；后台创建用户的邮箱补格式校验，前台设置页不再把用户名当邮箱回显。无数据库/种子变更。

##### 修复

- **部署脚本加固**：先 `docker compose pull` 再迁移（拉取失败时旧栈仍在运行）；迁移前显式拉 `redis:7-alpine`（此前缺镜像会被误判成「目标卷非空」）；迁移目标项目名从 `.env` 的 `COMPOSE_PROJECT_NAME` 读取；「目标卷非空」中止时补排查提示。
- **示例 Redis 口令轮换**：`REDIS_PASSWORD` 为空或等于 `redis123` 时生成随机密码写回 `.env`（其它非空值不覆盖），解决照抄 `.env.example` 导致弱口令防护失效。
- **后台创建用户校验邮箱格式**：按与 client / Excel 相同的 `EMAIL_RE` 校验，非法邮箱拒绝且不落库；更新路径不校验，避免存量非法邮箱阻塞编辑。
- **个人设置页邮箱不再回显用户名**：无 email 的账号只显示真实 email，空值显示「未绑定邮箱」占位。

##### 变更

- 文档：Docker 部署页补存量库菜单 2014 的 `UPDATE` SQL 与缓存说明；上线清单与 `.env.example` 的 Redis 口令口径统一。

##### 升级注意

**无数据库/种子变更，无需任何 SQL**。`.env` 的 `REDIS_PASSWORD` 若仍是 `redis123`，本次更新会替换为随机密码并重建 redis/server（Redis 数据与会话保留）；不想轮换请提前改成自定义随机值。迁移能力与 v1.14.6 一致。

#### v1.14.8

**发布日期**：2026-12-09　**Git 标签**：`v1.14.8`

账号身份与注册引导收尾（patch 版）：登录名与邮箱绑定的账号拒绝单独改名；已注册邮箱申请注册验证码改为发「账号已存在」提醒（响应文案不变，仍防枚举）；发布说明补两条存量数据可选 SQL。无数据库/种子变更。

##### 修复

- **登录名与邮箱身份解耦保护**：`user_name === email` 的账号在 `PUT /system/user` 改名会被拒绝，避免「新名字登录、找回邮件仍发旧邮箱」。
- **已注册邮箱申请注册验证码不再静默**：给邮箱主人发「账号已存在，请直接登录或重置密码」提醒；接口文案与未注册完全一致，发信失败仍返回成功并释放冷却；已注销账号历史行不发送。

##### 变更

- 发布说明补两条存量数据可选 SQL（释放已注销账号占用的邮箱、补齐无邮箱账号的 email），已用本地 MySQL 临时行验证补录 / 冲突跳过 / 释放 / 非邮箱用户名不动四种情况。

##### 升级注意

**无表结构与种子变更**。两条数据 SQL 可选、幂等，建议至少执行第 1 条（释放已注销账号邮箱），否则历史被删账号占用的邮箱仍无法注册；第 2 条补齐无邮箱老账号的自助找回通道。新删号与新注册已由 v1.14.6 / 本版代码兜底。

#### v1.14.9

**发布日期**：2026-12-09　**Git 标签**：`v1.14.9`

密码重置与审计日志收尾（patch 版）：重置令牌预校验加 IP 频控；发信重试失败时不再误删新请求的邮箱冷却；操作日志响应体同样脱敏。无数据库/种子变更。

##### 修复

- **重置令牌预校验 IP 频控**：`POST /resetPassword/verify` 按 IP 每小时 120 次限流（超出 429），令牌不可猜，限流为纵深防御。
- **发信重试失败不误删新请求冷却**：先删令牌，只有删除成功（本次令牌仍是最新）才释放邮箱冷却，避免用户已重新申请时把新请求的 60 秒冷却删掉。
- **操作日志响应体脱敏**：`sys_oper_log.json_result` 套 `maskSensitiveData`，与请求参数同口径。

##### 升级注意

**无数据库/种子变更、无接口破坏性变化**，更新 server 镜像即生效。

#### v1.14.10

**发布日期**：2026-12-09　**Git 标签**：`v1.14.10`

部署脚本瘦身（patch 版）：`update.sh` 移除 v1.12 旧项目名的数据卷迁移与 `.env` 旧值更正，只保留「补 Redis 密码 → 拉镜像 → 起栈」；测试阶段数据可重置，从旧版本升级等同全新部署。无数据库/种子变更。

##### 变更

- **update.sh 移除旧项目迁移（约 180 行）**：不再停旧容器、复制数据卷、写迁移标记或回滚旧栈，也不再自动更正 `.env` 的旧 `IMAGE_PREFIX` / `COMPOSE_PROJECT_NAME`。
- **文档**：Docker 部署页与上线清单改为「从 v1.12 及更早版本升级等同全新部署；确需保留数据先手工复制卷并改 `.env`」。

##### 升级注意

**无数据库/种子变更**。从 v1.12.0 及更早版本升级不再迁移旧数据卷；已在 v1.14.x 的服务器升级不受影响。`.env` 若仍有 `nest-acticle` 旧值需手工更正。

#### v1.14.11

**发布日期**：2026-12-09　**Git 标签**：`v1.14.11`

部署与本地工具收尾（patch 版）：博客入口 `Referrer-Policy` 放宽为浏览器默认；`update.sh` 更新后 reload `blog-nginx` 让挂载配置生效；e2e 冒烟从 `.env` 读取 Redis 密码。无数据库/种子变更。

##### 变更

- **Referrer-Policy**：`blog.conf` 改为 `strict-origin-when-cross-origin`，恢复站外来源统计；令牌在 fragment 不进 `Referer`，重置页另有 `replaceState` 清地址栏。文档站镜像的原生 nginx 不再重复下发该头（`/manual/` 由外层 blog-nginx 统一设置，避免两个同名响应头）。
- **update.sh reload nginx**：`blog.conf` 为 bind mount，内容变化不触发 compose 重建；脚本在 `up` 后 `nginx -t` + `nginx -s reload`，校验失败保留旧配置并告警。
- **e2e 冒烟读 .env**：Redis 密码优先环境变量，其次仓库根 `.env`，最后示例值。

##### 升级注意

**无数据库/种子变更**，部署侧只有 `blog.conf` 与 `update.sh` 变化，脚本会自动 reload `blog-nginx`。

#### v1.14.12

**发布日期**：2026-12-12　**Git 标签**：`v1.14.12`

删除账号后同邮箱无法重新注册修复（patch 版）：软删除同时释放 `user_name` 与 `email` 两个唯一索引；此前只清 email，而前台账号就是邮箱，重新注册仍会撞 `uniq_user_name`。发布说明补存量清理 SQL。无表结构/种子变更。

##### 修复

- **删除账号释放登录名**：`remove()` 置 `delFlag='1'`、`email=NULL` 的同时把 `user_name` 改为 `deleted_<时间戳>_<userId>` 墓碑值（22–29 字符，30 列长内）；此前只清 email，客户端注册把邮箱同时当登录名，同邮箱重新注册会命中用户名唯一约束，前台统一显示「该邮箱已注册」。
- **存量已删账号清理 SQL**（见升级注意）：v1.14.12 前的软删除行仍占着原 `user_name`，需执行一次；v1.14.6 前的还占着 email。

##### 升级注意

**无表结构与种子变更**。存量库执行一次清理 SQL（幂等，`UPDATE IGNORE` 跳过极端墓碑名冲突；测试阶段也可重置数据库）：

```sql
UPDATE IGNORE sys_user
SET user_name = CONCAT('deleted_', UNIX_TIMESTAMP(), '_', user_id),
    email = NULL
WHERE del_flag = '1'
  AND (user_name NOT REGEXP '^deleted_[0-9]+_[0-9]+$' OR email IS NOT NULL);
```

新发生的删除由 v1.14.12 代码自动释放，无需再跑 SQL。

#### v1.14.13

**发布日期**：2026-12-12　**Git 标签**：`v1.14.13`

重置页交互打磨（patch 版）：密码规则拆成两行；登录弹窗「忘记密码」把登录框已填邮箱带到重置页并预填，未填或格式不对先就地提示。无数据库/种子变更。

##### 变更

- **密码规则分行**：重置表单的规则提示改为两行（`6-20 位` / `需包含数字、字母、特殊字符中的至少两类`），文案从 `PASSWORD_HINT` 按逗号拆分，与注册弹窗同源。
- **忘记密码携带邮箱**：登录弹窗点「忘记密码」时，邮箱已填且格式正确则通过 Nuxt 共享状态（不进 URL）带到 `/reset-password` 并预填；为空或格式不对则标红字段并提示，不跳转。

##### 升级注意

**无数据库/种子变更、无接口破坏性变化**，更新 client / docs 镜像即生效。

</details>

<details class="release-group">
<summary>

### v1.13.0

</summary>

**发布日期**：2026-12-09　**Git 标签**：`v1.13.0`

邮箱创建后不可修改（中版本）：邮箱作为账号身份标识（登录与找回凭据）创建后即冻结，个人资料、管理端更新与 Excel 导入三条路径全部收口。

#### 变更

- 管理后台用户编辑弹窗：邮箱仅新增用户可填写，编辑已有用户时禁用；个人中心资料页邮箱改为只读展示。
- 博客前台个人设置页：邮箱只读展示，保存资料不再提交邮箱。

#### 修复

- 后端个人资料与用户更新接口此前仍接受 email 字段（仅前端不传），直接调用 API 可绕过限制；现 `PUT /system/user/profile` 与 `PUT /system/user` 会剥离 email，Excel 导入更新已有用户时忽略邮箱列。

#### 升级注意

**无数据库/种子变更、无接口破坏性变化**——全新导入与存量库均无需任何 SQL，更新 server / admin / client 镜像即生效。接口调用方如仍提交 email 将被静默忽略（不会报错）。

</details>

<details class="release-group">
<summary>

### v1.12.x（2026-12-06 → 12-07）

</summary>

#### v1.12.0

**发布日期**：2026-12-06　**Git 标签**：`v1.12.0`

通知模块整体打磨（中版本）。

##### 新增

- 通知中心系统通知按标题搜索：复用管理端既有 `noticeTitle` 模糊过滤，前台防抖 400ms 传参，搜索框置于头部栏左侧与更新通知栏统一。
- 评论点击直达文章评论区并定位到该条评论：guest 评论列表新增 `locateCommentId`（按目标评论所在根线程算页码），文章详情评论区自动展开折叠线程、居中滚动 + 2s 闪烁高亮；通知中心收到的评论行评论内容链接化携带 `commentId` 跳转。
- 回复行展示被回复的原评论：收到的评论行与「我发表的」回复行动作句后内嵌「原评论」摘要（单行省略、悬浮 tooltip 看全文，点击定位到被引用的那条父评论）；服务端收到的评论 / 我的评论两个列表联查父评论内容。
- 公共卡片容器组件 `CommonPanelCard`（壳 + 头部栏 `#head-left` / `#head-right` 插槽 + `#foot` 底部插槽），通知中心五 tab 全量接入；通知行内容溢出「展开」按钮（量测驱动，两子栏共用）。

##### 修复

- 通知中心三列表行骨架统一（更新/评论/赞和收藏 + 我发表）：标题蓝色链接进动作句、时间压行尾、去头像、52px 缩略图、内容引用行单行省略；「我发表的」行对齐同款骨架并以 CommonTag 标签强调动作类型。
- 头部栏统一 49px 常驻并收口进 `CommonPanelCard`，根除系统通知栏 14px `padding-top` 遗留（tab 间距不一致）；分页器迁入 `#foot` 槽位。
- 通知页顶距极致压缩（28px → 8px，高密度工具页定位）。
- 创作者中心搜索框与同行按钮 30px 定高。
- 全局滚动条槽位常驻（`scrollbar-gutter: stable`）：经典滚动条环境切页布局横移（「轻微变形」根因）。

##### 升级提示

**服务端仅列表联查与可选查询参数新增，接口向后兼容，无数据库/种子变更**——全新导入与存量库均无需任何 SQL，更新镜像即生效。

#### v1.12.1

**发布日期**：2026-12-06　**Git 标签**：`v1.12.1`

拼写对齐版本（patch 版）：全仓 `nest-acticle`（少个 h）更名 `nest-article`，与仓库名对齐；无功能变化。

##### 升级提示

**部署命名不兼容，存量部署升级前必须先迁数据卷**——compose 项目名变更使命名卷前缀从 `nest-acticle_*` 变为 `nest-article_*`，直接更新镜像会挂到空卷：停栈后复制 mysql/redis 两个卷再起（完整命令见根 CHANGELOG v1.12.1 升级提示，旧卷保留可回滚）。另需：服务器 `.env` 若显式设过 `IMAGE_PREFIX` 改为新前缀或删除走默认；CI 推送前缀变为 `ghcr.io/crazystudent13/nest-article-*`，四个新 ghcr 包首次推送后重新设为 public，旧 `nest-acticle-*` 包停止更新。

##### 工程化

- **全仓拼写修正（145 个文件）**：npm scope（`@nest-article/shared|utils|markdown|editor|ui|eslint-config`，import/vite/nuxt/eslint 配置/Dockerfile/CI filter 同步）、根包名、镜像前缀与 compose 项目名、README 与文档站（侧栏 GitHub 链接修复为真实仓库地址），`pnpm-lock.yaml` 重算；无运行时代码变化、无接口契约变化、无库表变更。

#### v1.12.2

**发布日期**：2026-12-06　**Git 标签**：`v1.12.2`

阅读计数口径修正 + server 去 axios 化（patch 版）。

##### 新增

- **阅读去重维度改按登录身份**：登录按 uid、游客按 IP（24h 窗口不变），同出口 IP（NAT/公司网）多账号互不吞计；客户端 localStorage 持久去重改为会话内存 Set（旧键跨部署/重建库残留会永久拦住上报），服务端占键后落库异常补偿释放键（防 DB 瞬断把这次阅读锁死 24h）。

##### 工程化

- **server IP 归属地查询迁移原生 fetch 并摘除 axios 依赖**：全仓唯一 axios 使用点收拢，`HttpService.axiosRef` 改 Node 内置 global fetch，对外签名与「失败落未知」契约不变；补 3s `AbortSignal` 超时（axios 默认无超时，第三方挂掉会拖住登录与操作日志两条主链路）、非 2xx 显式抛错；GBK 解码保留（arrayBuffer + iconv-lite）；`package.json` 删 `@nestjs/axios` 与 `axios`；`AxiosService` 更名 `IpLocationService`（目录 `module/common/axios` → `ip-location`）；新增 spec 覆盖 GBK 解码/非 2xx/请求拒绝/非法 JSON 四路径。
- CI server test 计数标签对齐实跑（10 suites/112 tests → 16/189）；gitignore `.workbuddy/` 本地会话目录。

##### 文档

- docs 新增「计数口径约定」：阅读/点赞/收藏/评论/粉丝五计数的存储与防刷口径一篇收拢（冗余列写时增减的共性原则、阅读 uid/IP 双维度去重与静默重复契约、收藏「关系条数」口径、GREATEST 保底与 SQL 原子增减等改动红线），侧栏 Client 端加入口。

##### 升级提示

**无数据库/种子变更、无接口契约变化**——全新导入与存量库均无需任何 SQL，更新镜像即生效。新旧混部仅阅读计数口径暂时偏保守（旧端按 IP 去重更严），不影响正确性。

#### v1.12.3

**发布日期**：2026-12-06　**Git 标签**：`v1.12.3`

admin HTTP 层去 axios 化（patch 版）：管理端请求层迁移 ofetch 与 client 同底层。

##### 工程化

- **admin HTTP 层 axios 迁移 ofetch 并摘除 axios 依赖**：useRequest 拦截器链改写为 ofetch 包装（token 注入/serializeQuery 拼串/防重复提交/信封处理/401 弹窗防重逐一对齐），导出面不变（`request`/`requestEnvelope`/`download`/`isRelogin`），`getInfo` 扁平结构透传保持，22 个调用文件零改动；显式 `retry: 0` 禁用 ofetch 默认失败重试；URL 拼接对齐 axios combineURLs 语义（download 无斜杠 url 场景 mock 手测发现修复）；超时/网络错误文案按 FetchError 形态重映射；`axios` → `ofetch@1.5.1`（与 client Nuxt 树同版本，锁文件净减 8 包）。验证：typecheck / build:prod / 声明零漂移 + mock 手测登录/列表/上传/下载/401/超时全链路（admin 无单测，手测为等价验证）。
- **CI 自动导入声明漂移修复**：v1.12.1 误删 `components.d.ts` 四行声明（ElBreadcrumb/ElBreadcrumbItem/ElMenuItem/ElSubMenu），漂移守卫自首次实跑起即红（run 116-119），补回后复绿。

##### 升级提示

**无数据库/种子变更、无接口契约变化**——全新导入与存量库均无需任何 SQL，更新 admin 镜像即生效。

#### v1.12.4

**发布日期**：2026-12-07　**Git 标签**：`v1.12.4`

双端 HTTP 请求契约统一（patch 版）：`ApiError` 与错误分类下沉 shared 供 client/admin 共用，并修复 v1.12.3 ofetch 迁移遗留的两个线上功能回归。

##### 修复

- **非 GET 请求的 `params` 被静默丢弃（admin）**：v1.12.3 重写 `request()` 时仅在 `method === 'GET' && config.params` 时拼查询串，而 `fetchOpts` 不含 `query`，非 GET 的 `params` 既不进 URL 也不进 body（axios 时代其余方法由 axios 自己拼进 URL，ofetch 无等价行为）。改为不限方法拼串，修复两处已坏功能：`updateAuthRole`（PUT + params，服务端 `@Query()` 只认 query，`query.roleIds.split` 抛 TypeError → 保存授权角色必 500）、`importData`（POST + params，`updateSupport` 恒为 `undefined` → 「更新已存在用户」勾选失效）。
- **防重复提交去重键失效（admin）**：URL 比较写成 `s_url === sessionObj.url` 是自比较（恒真），URL 完全不参与去重键，跨端点请求互相误拦；去重键 url 改为拼好的完整 url（含查询串）；新增 `fingerprintBody()`——`JSON.stringify(FormData)` 恒为 `'{}'` 导致所有上传请求指纹相同而互相误拦，改为按「字段名 + 文件名/大小/类型」取指纹；reject 物由裸 `Error` 改 `ApiError(0, msg)` 对齐双端契约。
- **`classifyHttpError` 主动取消误判为网络错误（shared）**：ofetch `FetchError` 的 `error.name='FetchError'` 为真值导致短路，原始错误名 `AbortError` 在 `cause.name` 里从未被查到；改为 `error.name` 与 `cause.name` 双查且超时优先，真实 ofetch 实测三形态分类全部正确。
- **路由初始化错误形状适配（admin）**：`permission.ts` 的 `ElMessage.error(err)` 直接渲染 `ApiError`（Error 子类）不出文案（401 会话过期场景此前 reject 字符串能显示，统一形状后成为回归点），改取 `err?.message`。
- **发文预览统计口径漂移（client/admin）**：`apiFetch` 恒附 token 会触发 `guest/list` 的「本人视角」把已下架文章计入统计，与详情页 `AuthorCard` 的匿名 `useFetch` 口径不一致；`apiFetch` 新增 `anonymous` 选项、admin 侧两处 `guest/list` 加 `isToken: false`，双端恢复公开口径。

##### 工程化

- **双端统一 HTTP 错误契约，`ApiError` 下沉 shared**：新增 `types/http.ts`（`ApiError` 类本体 + 六场景处理规则表注释），client `api.ts` 本地定义换 re-export（import 路径零改动）；admin `processBizError` 四条 reject 形状统一 `ApiError`，并补 `data` 参数透传信封附带数据；主动取消由原样抛 ofetch `FetchError` 改为抛 `ApiError(0, '请求已取消')` 与 client 对齐（仍不弹提示）。
- **错误分类与超时口径收口 shared**：`classifyHttpError` 四类（http/network/timeout/aborted，code 归一 `data.code ?? status ?? statusCode`）、`DEFAULT_TIMEOUT_MS=10s` 与 `UPLOAD_TIMEOUT_MS=60s`、网络/超时统一文案常量；client `apiFetch` 补 `retry: 0`（登录/评论/点赞非幂等 POST 静默重发有重复副作用风险）与默认超时 10s；admin `RequestConfig` 补 `signal` 透传；`errorCode` 移除 `default` 兜底条目，四条文案链终端兜底统一为「系统接口N异常」。已知限制「ofetch 1.5.1 传外部 `signal` 时内部 timeout 失效」写入契约文档。
- **上传与长任务超时口径统一**：client 头像、admin 通用上传与 admin 头像 api 层 `uploadAvatar` 统一 `UPLOAD_TIMEOUT_MS`；`DownloadConfig` 补 `timeout` 字段，`download()` 与 `importData` 默认走 60s（导出/下载属长任务，此前落 10s 会在传输中被掐）；`download().catch` 对 `ApiError` 不再弹第二次提示，避免「下载文件出现错误」盖掉请求层已提示的超时/网络文案。
- **`classifyHttpError` 四形态自动化测试**：node:test 零新依赖跑构建产物（http 双形态/timeout 双形态/aborted 回归/network/非 Error 兜底共 9 断言），防 ofetch 升级或包装层调整时分类失真；`quality.yml` 接 shared test 步骤并同步 `docker.yml` quality job（只接一处会让 release 分支发布门禁绕过契约测试）。

##### 升级提示

**无数据库/种子变更、无接口契约变化**——全新导入与存量库均无需任何 SQL，更新 client / admin 镜像即生效。

#### v1.12.5

**发布日期**：2026-12-07　**Git 标签**：`v1.12.5`

组合函数目录结构整理（patch 版）：client `composables/` 从 26 个文件平铺改为按领域分五组，admin 自动导入补子目录 glob 与 client 同口径。无功能变化、无接口契约变化。

##### 工程化

- **client `composables/` 按领域分子目录**：原 26 个组合函数全平铺，扫目录需逐个辨认归属。改为 `common/`（10：api / useDict / useToast / useConfirm / useTheme / useUpload / useImageCrop / usePagedList / useInfiniteList / useConfetti，通用基础设施与纯 UI 效果）、`auth/`（2：useUser / useAuthModal）、`content/`（6：useArticleFeed / useArticleManage / useSubject / useSubjectFeed / useDraftBox / usePublish）、`social/`（6：useComment / useNotice / useNotify / useCollect / useReport / useFeedback）、`user/`（2：useFollow / useLike）。命名用 `social` 而非 `interaction`——后者在英文技术语境偏「人机交互/UI 交互」，易与事件、点击混淆；`useFollow`/`useLike` 属用户间关系而非内容互动，单独成组不并入 `social`。文件内容零改动（26 个文件全为 git rename），另改 5 处显式 import 路径与 3 处注释里的路径描述。
- **`nuxt.config.ts` 补 `imports.dirs` 登记子目录**：unimport 的 `FileLookupPatterns` 是 `*.{ts,js}`（单层、无 `**`），Nuxt 也未覆盖它，默认只扫 `composables` 顶层——移动后 26 个文件的导出全部丢失（typecheck 报数百个 `Cannot find name`，清 `.nuxt` 缓存无效，非缓存问题）。补 `dirs: ['composables', 'composables/**']`；注意 Nuxt 对 dirs 走 `resolve(srcDir, resolveAlias(dir))`，`composables/*` 的 `*` 会被当字面路径吃掉（不生效），必须写 `**`。
- **admin auto-import 补子目录 glob**：`vite/plugins/auto-import.ts` 的 `dirs` 原只写 `./src/composables`，子目录文件不进 `auto-imports.d.ts`——现有 `auth/useLogin`、`post/useArticle`、`post/useArticleEditor`、`post/useSubject` 四个文件全靠业务侧显式 import 才能用（已核实 4 处调用点均有 import，当前无 bug）。补 `./src/composables/**` 让子目录与顶层同口径。写法经实测确定：`joinGlobFilePattern` 只在 `basename === '*'` 时取 `dirname`，故 `composables/*` 仍被拼成单层 glob（不递归），必须写 `**`；以 unimport 6.5.0 `scanDirExports` 实跑三种写法，单层与 `*` 均 38 个导出、子目录命中 0，`**` 为 50 个、多出子目录 12 个。`auto-imports.d.ts` 随之重新生成（+24 行纯增量无删除，已核对无重名冲突），提交声明是必须的——`quality.yml` 的声明漂移守卫是 `git diff --exit-code`，不提交会红。admin 目录结构不动（仅 11 顶层 + 4 子目录，`useCrud`/`useRequest` 被大量页面依赖，重组风险高于收益）。

##### 升级提示

**无数据库/种子变更、无接口契约变化、无功能行为变化**——全新导入与存量库均无需任何 SQL，更新 client / admin 镜像即生效。

</details>

<details class="release-group">
<summary>

### v1.11.x（2026-12-04 → 12-06）

</summary>

#### v1.11.0

**发布日期**：2026-12-04　**Git 标签**：`v1.11.0`

通知中心「更新通知」合并升级（minor 版）：原「专栏更新」栏升级为「更新通知」，同时汇聚订阅专栏与关注作者在订阅/关注之后发布的新文章（按文章合并去重，行文案区分来源），支持按文章标题或作者昵称搜索与分页；行内直接展示文章标题、简介与发布时间，一页 10 条不滚动、分页吸在卡片右下角。另收录 v1.10.3 之后的 4 项修复，并将全站搜索框与分页器收口为通用组件。

##### 升级提示

**无数据库/种子变更，但含接口与小范围契约变化，前端须与服务端同批部署**——全新导入与存量库均无需执行任何 SQL。服务端 `GET /post/notify/subject/list` 替换为 `GET /post/notify/update/list`（新增分页与 `keyword`，列表行新增 `authorId`/`viaSubject`/`viaFollow`，`subjectTitle` 可为 `null`），标记已读分类白名单 `subject` 改为 `update`（`POST /post/notify/read` 传旧 `category=subject` 会返回 400）；存量 `post_notify_read` 中 `category='subject'` 的历史行不再参与计数，无需清理。`init.sql` 仅同步 `category` 列注释，无表结构变化。

##### 新增

- **更新通知合并订阅与关注（server/client）**：订阅专栏与关注作者两类来源在订阅/关注之后发布的新文章按文章合并去重（老文章归入专栏或关注前已发布的不算更新），同一文章两类都命中时优先展示专栏文案，关注来源行展示作者当前昵称并可进个人空间；服务端 `GET /post/notify/update/list`（替换 `/subject/list`，分页 + `keyword`），关键字同时模糊匹配文章标题、作者当前昵称与发布时冗余作者名，未读分类 `subject` 改为 `update`（并集同口径，进栏即推平水位）
- **更新通知阅读体验（client）**：首行展示来源短句 + 文章标题（超长省略）+ 发布时间，第二行以左竖线引用块展示文章简介（单行省略，口径同信息流卡片）；行高压缩到约 72px、缩略图 52px，一页 10 条不出现滚动，分页固定在卡片右下角不随列表高度漂移；列表顶部按文章标题/作者昵称 400ms 防抖搜索，空态区分「无匹配」与「还没有更新」

##### 修复

- **专栏管理文章弹窗追加失败跳页（client）**：加载改为请求成功后才回写 `pageNum`（`targetPage` 模式对齐创作者中心专栏页），追加失败不再跳到错误页码并 toast 提示，重试仍拉同一页
- **专栏管理文章弹窗部分保存重复（client）**：加入批次成功即并入已存在集合，移出批次失败重试时摘要与提交不再包含已成功项，避免重复提交
- **离开编辑页补存草稿（client）**：路由离开确认后与 `beforeunload` 时同步补存当前草稿，避免组件卸载取消防抖、丢失最后 ≤800ms 输入
- **改密后踢会话失败误报（server）**：密码已落库后踢除旧会话抛错仅记 warn 并返回成功，不再让用户看到改密失败而实际密码已变更；补单测覆盖 Redis 抖动路径

##### 工程化

- **搜索框与分页器通用化（client）**：`Common/SearchBox` 增加 `sm`/`md`/`lg`/`full` 宽度档位与 ≤640px 统一收窄，`Common/Pagination` 增加 `pin` 吸底属性；创作者中心文章/专栏/关注管理、专栏详情与专栏管理文章弹窗的本地搜索框样式全部删除并接入通用组件，样式聚合一处置

#### v1.11.1

**发布日期**：2026-12-04　**Git 标签**：`v1.11.1`

订阅回显与控件对齐修复（patch 版）：修复订阅专栏后在个人空间「收藏集 → 我订阅的」看不到回显、「专栏」tab 订阅计数点开前恒为 0、看他人订阅列表时卡片误显示「已订阅」，并把站内下拉触发器高度对齐搜索框。

##### 升级提示

**无数据库/种子变更，含一处接口字段口径变化，前端须与服务端同批部署**——全新导入与存量库均无需执行任何 SQL。`GET /post/subject/guest/subscribed` 的 `isSubscribed` 由恒为 `true` 改为按当前登录者真实计算（游客为 `false`），前端按原样消费即可正确显示订阅按钮。

##### 修复

- **订阅专栏在个人空间无回显（client）**：空间页「收藏集 → 我订阅的」此前只查订阅的收藏集，订阅的专栏要去「专栏」tab 才看得到；现在该子栏分两段展示（订阅的专栏在前、订阅的收藏集在后），pill 计数为两者之和，进入 tab 即拉取订阅的专栏，在该栏退订即时移除该行并回写计数，两者都为空时空态文案改为「还没有订阅内容，去专栏或收藏集页订阅吧」
- **专栏 tab 订阅计数点开前恒为 0（client）**：进入「专栏」tab 时即拉取订阅的专栏，「我订阅的」pill 计数不再等点开子栏才更新
- **他人订阅列表误显示已订阅（server）**：`GET /post/subject/guest/subscribed` 的 `isSubscribed` 不再写死 `true`，按当前登录者批量查询回填（游客为 `false`），看别人的「TA 订阅的」列表时卡片按钮恢复真实订阅态
- **下拉与搜索框不等高（client）**：`Common/Select` 触发器纵向内边距 8px → 6px 并固定 `line-height: 15px`（按钮不继承站点字体，中文行盒比输入框高 4px），与 `Common/SearchBox` 并排时等高

#### v1.11.2

**发布日期**：2026-12-05　**Git 标签**：`v1.11.2`

个人空间订阅列表与专栏归属标识补丁（patch 版）：修复访客在他人空间退订专栏时误改空间主人的订阅列表、收藏集/专栏 tab 首屏计数不准与「我创建的」不加载；专栏卡与专栏详情页对当前登录者自己的专栏在作者名后标注「本人」；后台提交审核接口路径对齐服务端路由；并把小标签收口为通用组件 `CommonTag`。

##### 升级提示

**无数据库/种子变更，无接口契约变化**——全新导入与存量库均无需执行任何 SQL；本版服务端无改动，均为前台与后台页面调整，正常更新即可。

##### 修复

- **访客在他人空间退订误改主人的订阅列表（client）**：空间页 `onSubjectChange` 的行移除与计数扣减收口为「本人空间且该行确在订阅列表」；访客在「TA 订阅的」「TA 创建的」与收藏集合并列表里退订只动自己的订阅关系，空间主人的列表与 pill 计数不变（订阅态与订阅人数仍照常回写卡面），本人在「我订阅的」退订仍即时移除该行并同步计数
- **收藏集 tab「我订阅的」计数点开前偏少（client）**：进入收藏集 tab 即拉取订阅的收藏集，pill 计数首屏即为「订阅的专栏 + 订阅的收藏集」之和，不再点开子栏才跳变
- **先进收藏集再进专栏时「我创建的」不加载（client）**：专栏 tab 入口收口为 `enterSubjectTab`（订阅侧按自身标记补拉、「我创建的」首次进入才拉），不再以「订阅未加载」当加载前提；修复收藏集 tab 已把订阅专栏标记为已加载后，首次进专栏 tab「我创建的」被整段跳过、pill 显示 0、列表误报「还没有创建专栏」且再点当前子栏也不触发的问题；空间切换时停在「我订阅的」子栏两侧列表同步拉齐，订阅列表不再重复请求
- **提交审核接口路径漂移（admin）**：`submitAudit` 由 `/post/article/submitAudit/:id` 改为服务端既有路由 `/post/article/submit-audit/:id`（此前一经调用即 404，当前尚无视图调用）

##### 体验优化

- **专栏归属标识「本人」（client）**：专栏卡与专栏详情页头部对当前登录者自己的专栏，在「作者：xxx」后紧跟「本人」标——作者本人本就不显示订阅按钮，此前在他人空间「TA 订阅的」与收藏集合并列表里无从认出自己的专栏被订阅；标签复用文章来源标的同款样式（实底浅色小圆角），标签文字与作者名同基线（中文名与邮箱名下都齐平）；专栏 tab、收藏集 tab、专栏频道列表、专栏详情页同一规则，他人视角与未登录不显示

##### 工程化

- **小标签收口为通用组件（client）**：新增 `Common/Tag`（`tone` 五种配色 + `sm`/`md` 两档，样式取自文章卡来源标），文章卡来源标/已下架标与文章详情页文章类型标三处重复样式收口为一处，来源→配色映射收在 `utils/articleSource`（`getArticleSourceTone`）；文章卡与详情页外观不变

#### v1.11.3

**发布日期**：2026-12-05　**Git 标签**：`v1.11.3`

登录提交反馈补丁（patch 版）：后台登录按钮点击即进入 loading 并保持到登录流程结束，前台登录/注册弹窗提交期间显示「登录中…/注册中…」；登录失败后的立即重试不再被防重复提交拦截；并把两端的提交锁收口为共享 composable `useSubmitLock`。

##### 升级提示

**无数据库/种子变更，无接口契约变化**——全新导入与存量库均无需执行任何 SQL；本版服务端无改动，均为前台与后台页面调整，正常更新即可。

##### 修复

- **登录按钮点击后无加载反馈（admin）**：去掉登录提交上的 500ms 尾沿防抖——防抖要让请求晚 500ms 才发出，这期间按钮没有任何反馈、再点还会重新计时，而本地登录接口稳态约 225ms，loading 几乎一闪而过，看起来就像没转；改为点击即同步上锁（loading 不落在表单校验回调之后，并发时被拦下的那次请求不会把进行中的 loading 清掉，此前同一时刻连点两次可复现按钮闪回普通态），校验不通过时上锁与解锁落在同一个任务内、按钮不闪，loading 持续到登录请求与跳转（`getInfo`、字典、`getRouters`）结束
- **登录失败后立即重试被拦截（admin）**：请求拦截器把 1 秒内同 URL 同数据的 POST 视为重复提交直接拒绝，登录失败后立即用相同账号密码重试时请求发不出去、按钮只闪一下，提示的「数据正在处理，请勿重复提交」与事实不符；登录请求声明 `repeatSubmit: false` 退出该拦截（重复提交已由登录按钮的锁挡住），其余接口不变
- **登录/注册弹窗提交无加载态（client）**：提交期间此前只是禁用变淡、按钮文字不变；现在显示「登录中…/注册中…」并禁用（与站内「保存中…/提交中…」同一口径），持续到请求及其后的用户信息拉取、跳转结束；注册配置还没返回就点提交时，等待期间按钮同样锁住，进行中的重复提交（输入框回车等）直接忽略；校验不通过时上锁与解锁落在同一个任务内，不闪

##### 工程化

- **登录提交锁收口为共享 composable（ui/admin/client）**：`@nest-article/ui` 新增 `useSubmitLock`（`busy` 绑到按钮的 loading / disabled，`run` 在调用的同一时刻同步上锁、任务成功或抛错都解锁、进行中再次调用直接忽略），admin 登录（`useLogin` 的 `loginLoading` 改为锁的 `busy`，登录处理改为 `runLogin(async 任务)`，顺序写「校验 → 登录请求 → 跳转」，不再需要回调式校验的标记交接）与 client 登录/注册弹窗（`handleSubmit = () => runSubmit(doSubmit)`）接入，两端行为不变；其余手写的提交锁未迁移——「先弹确认框、确认后才上锁」的删除类操作本就不该在确认期间锁住
- **登录与验证码请求不携带 token（admin）**：`isToken` 由写在 `headers` 下改为配置顶层（拦截器按顶层读取，此前写法不生效、有 token 时这两个请求仍会带 `Authorization`；服务端对免登录接口自带的 token 校验失败也放行，未造成故障）；`requestEnvelope` 入参类型补上拦截器识别的自定义字段（`EnvelopeRequestConfig`）

#### v1.11.4

**发布日期**：2026-12-06　**Git 标签**：`v1.11.4`

编辑角色落地与监控接口越权修复（patch 版）：种子新增审核机器人账号 `audit-bot`（顶替模板测试账号 `ry`）并绑定 role 3「编辑角色」，角色菜单由 12 条模板残留重排为 26 条（内容管理 + 系统监控只读）；编辑可修改、上下架他人的文章与专栏（删除与举报处置仍仅管理员）；同批补齐监控模块 11 个接口缺失的权限校验。

##### 升级提示

**含安全修复与种子变更**——安全修复只改服务端，更新服务端即生效、不依赖任何 SQL，建议优先部署。种子部分：全新导入跑 `init.sql` 无需处理；存量库勿重跑全量 `init.sql`（drop 重建），按根 CHANGELOG v1.11.4 节的增量 SQL 执行（role 3 菜单重排 + `ry` 账号替换，密码沿用 `ry` 原值，上线库请为 `audit-bot` 单独设置强密码）。权限快照与菜单路由在登录时写入 Redis，已登录的编辑角色用户需重新登录后生效。

##### 安全

- **补齐监控模块 11 个接口缺失的权限校验（server）**：缓存监控全部 7 个端点、服务监控、操作日志的列表/详情/单条删除此前均未声明权限串（全局守卫对未声明权限串的路由只校验登录），任何注册用户登录后都能清空整个 Redis（全员被登出）、按任意键名读缓存值（含会话快照与密码哈希）、读主机名与网卡信息、读操作日志并删除单条记录抹掉审计痕迹；现按菜单已声明的权限串补齐，超管与普通角色行为不变；新增监控模块「每个端点必须声明权限串」的兜底单测。同批发现、本版未改的两处权限串写错：操作日志「清空」校验的是 `monitor:logininfor:remove`、登录日志「导出」校验的是 `system:config:export`（均只影响持部分监控权限的角色）

##### 新增

- **审核机器人账号与编辑角色权限清单（seed）**：`init.sql` 的 `sys_user` id=2 由 `ry` 换成 `audit-bot`（自定义用户，管理员可停用/重置/删除）并绑定「编辑角色」；角色菜单重排为 26 条——可查看、修改、上下架他人的文章与专栏，管理通知公告（不含删除），查看评论，处理用户反馈，只读查看在线用户/定时任务/服务监控；不含任何删除权限与举报处理（举报量上来后再考虑下放处理权限），缓存监控因查看与清理共用同一权限串且可读会话快照刻意不授予
- **编辑角色归属口径（server/admin）**：文章更新/发布/关联专栏与专栏更新改按「内容管理角色」（超管/编辑）放行归属，删除类动作与收藏集仍仅超管放行；管理端定时任务页状态标签对无启停权限的只读角色不可点
- **文档补充机器人账号（docs/README）**：README「默认账号」与上线清单补 `audit-bot` 说明与「上线前改默认密码」检查项

#### v1.11.5

**发布日期**：2026-12-06　**Git 标签**：`v1.11.5`

正文表格自适应宽度（patch 版）：前台与后台共用的 Markdown 渲染栈调整表格版式——列宽由内容决定、不再压缩换行，放得下时表格撑满正文（多出宽度按各列内容比例分配），列宽合计超出正文时保持原列宽、在渲染器新增的 `.table-scroll` 容器内整体横向滚动；表头默认与同列内容左对齐，单元格内图片最宽 700px。

##### 升级提示

纯前端渲染样式调整，无数据库/种子变更——全新导入与存量库均无需任何 SQL，更新镜像即生效。

##### 修复

- **正文表格按内容收缩、列被压缩换行（client/admin）**：GitHub 基础样式的表格为 `display:block + width:max-content`，内容少的表格只占正文一小块、宽表格的列被压进正文宽度挤成竖排；现改为 `display:table + width:max-content + min-width:100%`，并由渲染器给每个表格包一层 `.table-scroll` 横向滚动容器（`display:table` 的表格自身不能滚动）——前台文章页/公告页、编辑器实时预览、发布前整页预览与后台公告/文章预览共用同一渲染栈，一处生效
- **表头与内容对齐（client/admin）**：浏览器默认把 `th` 居中，列撑宽后表头飘在列中间、与左对齐的内容错开；表头默认改为与同列内容左对齐，markdown 的 `:---:`/`---:` 对齐标记落在行内样式，不受影响
- **单元格图片撑表（client/admin）**：列宽不再压缩后，单元格图片会按原始宽度计入列宽，大截图会把表格撑得过宽；单元格内图片封顶 700px（约一个桌面端正文列宽）。不写成 `min(100%, 700px)`——max-width 带百分比时 Chromium 计算表格自然宽度会忽略整个上限、仍按原图宽计列宽

#### v1.11.6

**发布日期**：2026-12-06　**Git 标签**：`v1.11.6`

文档站打磨与发版流程收尾（patch 版，无业务代码改动）：「版本一览」Git 标签列只显示系列最新 tag（不再铺 `vX.Y.0~vX.Y.n` 区间）；「版本详情」列表符号与标题/段落的公共左边线精确对齐；发版流程固化「发版后重建本地栈受改动影响的端」。

##### 升级提示

纯文档站与发版流程改动，无数据库/种子变更，全新导入与存量库均无需任何 SQL；部署侧只有 docs 镜像内容有变化，其余端可不动。

##### 修复

- **版本详情列表符号凸出左边线（docs）**：折叠组内所有内容共用 16px 公共内边距，按权重盖掉 vp-doc 列表默认 1.25rem 悬挂后标记空间不够，Chromium 把符号挤到盒子外面凸在公共左边线左侧；改为组内列表手绘标记（`li::before` 绝对定位，悬挂量恰好抵消），标记左缘与标题/段落文字同一条线，条目文字悬挂 1em
- **发版后本地栈不自动重建（skill）**：release skill 收尾补「重建本地栈受改动影响的端」——按发版内容映射端（client/admin/server/docs），docs 每次发版必重建并在发布记录页核对新版本可见；`up -d` 必带 `--force-recreate`（compose 偶发不识别镜像变化而不重建容器）

##### 变更

- **版本一览 Git 标签列只显系列最新 tag（docs）**：从铺 `vX.Y.0~vX.Y.n` 区间改为单个最新 tag——发版是严格流程，看最新 tag 即知系列改到哪，也省列宽；标签列最小宽 148→96，release-notes 维护清单与 release skill 的描述同步

</details>

<details class="release-group">
<summary>

### v1.10.x（2026-12-02 → 12-03）

</summary>

#### v1.10.0

**发布日期**：2026-12-02　**Git 标签**：`v1.10.0`

专栏订阅与浏览优化（minor 版）：专栏支持非作者订阅，订阅后可在通知中心「专栏更新」栏与铃铛角标看到订阅之后发布的新文章（订阅前已存在的文章归入专栏不算更新）；专栏作者可在专栏侧「管理文章」勾选自己的已发布文章加入/移出；专栏页补齐作者展示、文章搜索与排序，列表拆「最新 / 订阅」双 tab。

##### 升级提示

**含增量 SQL（2 条，均幂等、可重复执行）**——全新导入跑 `init.sql` 无需处理；存量库更新到本版本后执行 `post_subject.subscriber_count` 字段与 `post_subject_sub` 表的增量语句（完整 SQL 见 CHANGELOG v1.10.0 节，勿重跑全量 `init.sql`）。

##### 新增

- **专栏订阅与更新通知（client/server）**：专栏列表卡与详情页新增订阅/已订阅按钮（作者本人不显示，游客点击弹登录框）并展示订阅人数；个人空间专栏栏拆「我创建的 / 我订阅的」；通知中心新增「专栏更新」栏与铃铛 `subject` 分类未读角标，进入即推平水位。服务端新增 `POST/DELETE /post/subject/:id/subscribe`（幂等、禁止订阅自己的专栏、仅已发布专栏可订阅）、`GET /post/subject/guest/subscribed` 与 `GET /post/notify/subject/list`；更新口径为 `article.publish_time > 订阅时间`（老文章归入不算更新）。种子与 `init.sql` 增加 `post_subject.subscriber_count` 与 `post_subject_sub` 表（见上方升级提示）
- **专栏侧管理文章（client/server）**：专栏详情页（作者本人）与创作者中心专栏行新增「管理文章」弹窗——按标题搜索、分页加载我的已发布文章，勾选加入本专栏、取消勾选移出，行内标注归属，保存后刷新专栏文章流与文章数；服务端新增 `PUT /post/article/subject`（`subjectId=0` 表示移出），校验专栏归属与文章全部属于本人，任一文章不存在或越权即整体拒绝，无库表变更
- **专栏浏览优化（client）**：专栏列表卡与详情页展示作者（详情页作者可进个人空间），创建时间只显示日期；详情页文章区新增标题搜索（400ms 防抖）与「最新发布 / 最早发布 / 最多阅读 / 最多点赞」排序，首屏与加载更多共用筛选条件；专栏列表拆「最新 / 订阅」双 tab（订阅栏登录后懒加载、两栏无限滚动，行内退订即移除该行），「管理文章」入口移至专栏信息卡右上角与订阅按钮互斥

#### v1.10.1

**发布日期**：2026-12-02　**Git 标签**：`v1.10.1`

客户端体验补丁（patch 版）：统一全站下拉交互与 6px 圆角视觉，阅读页目录限高并细化滚动条；无接口与库表变更。

##### 升级提示

无数据库/种子变更，无破坏性接口变化——全新导入与存量库均无需执行任何 SQL；仅前端样式与交互调整，正常更新即可。

##### 体验优化

- **客户端下拉交互统一（client）**：新增自绘 `CommonSelect`，替换全站原生 `select` 并接管专栏排序——专栏排序、文章类型、发布专栏、性别、反馈类型不再使用浏览器原生选项弹层，触发框与菜单样式统一；无接口与库表变更
- **视觉与目录打磨（client/ui）**：全站中圆角 token 12px→6px（卡片、弹窗、下拉菜单、目录卡统一），举报/反馈/头像裁剪等局部硬编码圆角回归 token，头部与通知未读角标统一胶囊形；文章阅读页目录限高 420px、滚动条细化到 4px

#### v1.10.2

**发布日期**：2026-12-02　**Git 标签**：`v1.10.2`

专栏创建校验补丁（patch 版）：新建专栏时标题、简介、封面均为必填并显示红色星标，所有校验与保存失败提示统一改为全局 toast；无接口与库表变更。

##### 升级提示

无数据库/种子变更，无接口契约变化——全新导入与存量库均无需执行任何 SQL；仅客户端表单交互调整，正常更新即可。

##### 修复

- **新建专栏必填校验（client）**：创作者中心新建专栏时标题、简介、封面均改为必填，字段标签增加红色 `*` 标识；简介与封面在编辑模式下仍保持补丁式可选，避免存量专栏被强制补齐
- **提示统一 toast（client）**：字段校验、图片类型/大小、封面上传失败与保存失败提示全部改用全局 `showToast`，移除弹窗内联红字提示及其样式

#### v1.10.3

**发布日期**：2026-12-03　**Git 标签**：`v1.10.3`

客户端全量闭环复审修复（patch 版）：修复 v1.10.2 复审产出的 1 项 P0 回归（裁剪取消断链致上传按钮永久卡死）、8 项闭环硬伤与 22 项边界清理，并补齐移动端核心互动；服务端唯一变化是修改密码后踢除该用户全部旧会话。无接口契约变化、无库表变更。

##### 升级提示

无数据库/种子变更——全新导入与存量库均无需执行任何 SQL；服务端唯一变化是 `updatePwd` 成功后追加踢除该用户全部旧会话（安全加固，属预期行为），前端须与服务端同批部署以保证「改密后强制重登」体验闭环。

##### 安全

- **修改密码后失效该用户全部旧会话（server/client）**：`updatePwd` 成功后复用停用用户同款 `kickUserSessions` 踢除全部端旧会话（含被盗设备，旧 token 即刻失效）；客户端改密成功后自动登出、跳回首页并弹出登录框；新增 3 条单测覆盖踢端/错旧密/新旧相同

##### 修复

- **图片裁剪取消断链（client，P0）**：裁剪弹窗迁共享包后「取消 / × / 遮罩关闭」不再兑现 Promise——点一次取消后编辑器插图、专栏封面、发布封面、头像上传按钮永久禁用卡死；已接回 `cancelCrop`（reject `'cancel'` + 释放 objectURL），四处上传点取消后可立即重新选择
- **退出/换号串数据（client）**：退出登录清零通知角标、受保护页面（设置/通知/公告/创作者中心/编辑器/本人空间）退出后跳回首页、设置页按 userId 重灌表单与密码表单、通知中心监听账号切换清空各栏列表（防 A 退出 B 原地登录后把 A 的资料写进 B 账号）
- **关注按钮跨文章串号（client）**：作者卡关注按钮补 `targetUserId`/账号变化 watch 与请求序号守卫，SPA 切文章不再沿用上一位作者的关注态（此前可致对未关注作者误执行取关）
- **专栏管理文章弹窗丢勾选（client）**：勾选意图跨搜索/跨分页保留（此前一搜索就静默清空已勾选项），底部实时显示「待保存：加入 X 篇，移出 Y 篇」，加载补请求序号守卫
- **专栏编辑删不掉封面（client）**：编辑态移除封面/清空简介改为空串直传真实落库（此前空串被吞掉，保存成功但旧封面纹丝不动）
- **首页关注 tab 下搜索不可见（client）**：关注 tab 下顶栏搜索自动切回最新 tab，搜索结果与「清除搜索」入口立即可见
- **编辑器闭环补齐（client）**：有未保存改动时离开拦截（`beforeunload` + 站内路由离开确认，发布成功自动放行）；编辑他人文章前端即时拦截并跳回详情页；发布弹窗专栏列表加载期禁用提交、拉取失败提供原地重试（防在途竞态绕过专栏必选导致未归类落库）
- **登录后回跳原页面（client）**：未登录访问受保护页被拦后登录成功自动回跳原页面（`redirectTo` 仅接受站内相对路径，防开放重定向）
- **P2 边界与 SSR 清理（client/editor，22 项）**：`/creator/follow` 补 `ssr: false`；文章详情未归类文章不再发空 `subjectId` 请求；专栏详情无效/不存在 id 渲染「专栏不存在」错误态、不再透传空 id 拉出全站文章流；专栏列表最新 tab 补加载/错误/重试态；`useArticleFeed`/`useSubjectFeed` 补请求序号守卫与按 id 去重；sitemap 脏日期容错跳过 `lastmod`、`x-forwarded-proto` 取首值；个人空间胶囊文案按 `isSelf` 区分「我/TA」、无效 `?id=` 统一「用户不存在」占位、切换空间重置排序；创作者中心关注页统计卡同步与互关即时过滤、补加载/错误重试态；文章管理加载成功清错、审核拒绝原因内联小字（触屏可见）；专栏管理删空当前页回退页码、追加失败不跳页；通知中心粉丝栏补错误分支、已删文章引用行改纯文本禁点、回复者缺失不渲染无效链接；公告详情标已读 `await` 后再刷角标；铃铛下拉分类改 `NuxtLink`、页面重新可见时低频刷新角标；`markRead` 分类类型剔除 `system`；收藏弹窗串行提交部分失败回写已落地变更；登录图形验证码加载失败保留点击重试占位；窄屏文章页反馈 FAB 与评论区 FAB 上移避让底部互动栏；ArticleToc 正文标题删空后清空目录

##### 体验优化

- **移动端核心互动补齐（client）**：文章详情 ≤1200px 悬浮 ActionBar 转为底部固定互动栏（点赞/收藏/评论/分享/举报/回顶在手机与竖屏平板全可达，含 `safe-area-inset-bottom` 边距）；专栏卡片窄屏恢复订阅/退订按钮（紧凑排布）；顶栏 ≤640px 新增展开式搜索栏（自动聚焦、路由变化收起）、创作者中心入口缩略为「创作」防 375px 溢出

</details>

<details class="release-group">
<summary>

### v1.9.0

</summary>

**发布日期**：2026-12-01　**Git 标签**：`v1.9.0`

创作中心互动管理（minor 版）：新增「关注与粉丝」页，粉丝/关注双 tab 共享一套列表与统计，行内可直接回关/取消关注；服务端两方向共用一条查询，无库表变更。

#### 升级提示

无数据库/种子变更，无破坏性接口变化——全新导入与存量库均无需执行任何 SQL；仅新增 `GET /post/follow/fans` 与 `GET /post/follow/following` 两个只读接口，原有接口契约与前端调用不变，正常更新即可。

#### 新增

- **创作中心-关注与粉丝页（client）**：新增 `/creator/follow` 页（创作中心「互动」菜单），粉丝/关注双 tab 共用——粉丝总数或关注总数 + 互关统计卡片、仅看互关开关、昵称搜索（400ms 防抖）、列表行内回关/取消关注（复用 `FollowUserRow` 三态按钮与 `FollowButton` 动作后回读 status），分页复用 `usePagedList`，空态按 tab/筛选/关键词区分文案
- **我的粉丝/关注列表接口（server）**：`GET /post/follow/fans`、`GET /post/follow/following`（仅 JWT，服务端强制归属当前登录人）返回 `{list,total,totalCount,mutualNum}`；两方向共用一条查询（方向对调），互关筛选走「目标集合 ∩ 反向关注我的人」子查询，互关数走自连接 COUNT；维持读时 COUNT 口径、无冗余计数列、无库表变更

</details>

<details class="release-group">
<summary>

### v1.8.x（2026-11-30 → 11-30）

</summary>


#### v1.8.0

**发布日期**：2026-11-30　**Git 标签**：`v1.8.0`

1.8 对齐版：文档与代码实际状态对齐、死资产与遗留链路清理、站点信息收敛为单一来源；docs 构建纳入 CI 质量门禁。

##### 升级提示

无种子变更（存量库无需任何 SQL 或清理动作；已移除的分片上传/COS 授权接口与定时任务前端无调用、种子无引用，存量部署无需处理）。

##### 文档

- **README 全量重写**：去掉写死的旧版本号（改指向 CHANGELOG），补齐 docs 应用与共享包清单、7 个 compose 服务与端口表、npm 脚本门禁说明，部署方式按「docker 全套 / 本地开发 / 服务器 Actions + ghcr」三条链路重排
- **部署文档合一（apps/docs）**：删除 9 篇描述已废弃链路的文档（PM2/Nginx/MySQL/Redis 单点教程 + 1Panel/RustFS/SSH 同步时代的闭环/密钥/排查/速查），合并为「Docker 部署（Actions + ghcr）」一页：发布链路、7 容器表、首次部署、日常更新、常见问题
- **文档站首页与导航重写**：hero 由上游 nest-admin 文案改为本仓定位，features 指向部署/Admin/Client/发布记录；删除上游多人协作指南 partner.md
- **历史文档归档**：CODE-REVIEW-2026-11-20.md 与 INTEGRATION-PLAN.md 移入 docs archive，`srcExclude` 排除，不参与站点构建与死链检查
- **文档漂移修正**：file-storage README 删除已无实现的腾讯云 COS 存储行；quality.yml 与 docker.yml 的测试数量注释校正为 10 suites / 112 tests

##### 精简与死代码清理

- **文件上传移除分片/COS 遗留链路（server）**：删除 `/chunk/uploadId`、`/chunk`、`/chunk/merge`、`/chunk/result`、`/cos/authorization` 五个接口及对应 service 方法与 4 个 DTO；移除 `cos-nodejs-sdk-v5` 依赖与三份 env 模板的 cos 配置段（前端无任何调用）
- **内部死依赖清理（server/shared）**：移除 `@redocly/redoc`（Redoc 页面走 CDN 与 nginx 静态资源）；shared 删除 5724 行 `openapi.d.ts` 与 gen:api 管线（check-openapi-freshness 脚本、openapi-typescript devDep、`./openapi` 导出、根 gen:api 脚本）
- **定时任务清理（server）**：删除仅 console.log 的 BackupService（dailyBackup）与 task.monitorSystem / task.backupDatabase 空实现
- **前端死资产（admin）**：删除无引用的 `assets/401_images` 与 `components/iFrame`（唯一使用方 druid 页已随监控清理删除）
- **server 孤儿文件与无用依赖**：删除未接入的 `winston.config.ts`、`gen.constant.ts`、`apiDataResponse.decorator.ts`；移除 winston/winston-daily-rotate-file/request-ip/fs-extra/express-static-gzip/http-proxy 六个依赖；env 模板移除从未被代码读取的 `log:` 段与 `swagger.path` 键
- **shared 零引用契约**：移除 WARNING_CODE、DICT_TYPE、CommentPayload（admin 字典实际用字符串字面量）
- **恢复 ArticleCard.vue（client）**：零引用扫描只匹配 PascalCase、漏掉 kebab-case `<article-card>` 引用导致误删（列表有 total、无条目），已还原并修正扫描口径

##### 站点信息收敛

- **site.ts 单一来源（client）**：新增 SITE_NAME/SITE_DESC/SITE_KEYWORDS/SITE_EMAIL，替换 14 个代码文件 20 处硬编码站名与页脚邮箱，nuxt.config 的 title/keywords/description 同步引用；用户协议与隐私政策静态页保留原文
- **关于页落地（client）**：/about 由「页面建设中」占位换成真实内容（站点定位、内容板块、免责声明、联系邮箱）；页脚移除无响应的「友情链接」死链接

##### 工程化

- **docs 构建纳入 CI 质量门禁**：`quality.yml` 与 `docker.yml` 的 quality job 增加 `pnpm --filter docs build`（VitePress 自带死链检查），dev/master 推送与 release 构建前置拦截文档坏链与构建错误
- **docs 纳入镜像构建矩阵**：`docker.yml` 由三镜像扩为四镜像（server/client/admin/docs），docs 与三端同一条发布链路；`deploy/update.sh` 同步拉取

#### v1.8.1

**发布日期**：2026-11-30　**Git 标签**：`v1.8.1`

安全与正确性修复包（patch 版）：v1.8.0 总览复审发现的问题——收回普通用户的专栏管理权限、修复管理端存草稿直接发布、恢复窄屏站点信息入口、CI 门禁补建 ui 包，另含归属校验、频控原子化与若干边界修复，无新功能。

##### 升级提示

含安全修复与种子变更：收回 role 4 的专栏列表/详情权限 201/2010（存量库增量 SQL 见 CHANGELOG v1.8.1 节，勿重跑全量 init.sql）。登录态权限快照在登录时写入 Redis，存量已登录的 member 需重新登录后生效；**前端须与服务端同批部署**（前台专栏列表已改走新端点，只升服务端会使普通用户的创作者中心专栏页 403）。

##### 安全

- **专栏新增 `/my/list` 并收回 member 的列表/详情权限（server/种子/client）**：`GET /post/subject/list` 与 `/:id` 此前无归属过滤、`userId` 筛选只由客户端带，任意注册用户不传参即可拉全站专栏（含草稿/待发布/下架与审核字段）；新增 `GET /post/subject/my/list`（登录即可、不挂权限串）服务端强制只查本人，`init.sql` 收回 role 4 的 201/2010（保留改删权限，已有归属校验）
- **工作台标记已读接口补齐权限与存在性校验（server）**：`POST /post/workbench/read` 先按源校验管理权限（无权 403），再校验记录存在性（不存在 404），防止任意登录用户对任意 id 写入垃圾已读行
- **文章关联专栏存在性与归属校验（server）**：文章 `create`/`update` 传入 `subjectId` 时校验专栏存在、未软删且归属作者本人（仅管理员放行），阻断把文章挂入他人专栏
- **专栏 DTO 边界约束与字段防篡改（server）**：补齐 `title`/`desc`/`cover`/`author` 长度约束与 `scheduledPublishTime`/`sort` 的类型和范围校验；`create` 强制 `author` 为当前用户昵称（防冒用），无后台专栏管理权限的用户提交 `auditStatus` 被忽略
- **本地存储落盘扩展名改取 `originalname` 且 `helmet` 前置（server）**：落盘扩展名与上传白名单校验对象保持一致（阻断伪造 `Content-Type` 落地 `.svg`/`.html`）；`helmet` 移到静态服务之前，`/profile/*` 静态响应带上 `nosniff`

##### 修复

- **管理端新建文章「存草稿」不再直接发布（server/admin）**：此前提示「草稿保存成功」文章却已对外可见——请求里的 `publishStatus` 不在新建 DTO 内被静默剥离，服务端无条件写成已发布。新建 DTO 新增布尔标记 `isDraft`，按 `post:article:publish` 门控（member 无此权限，前台发文仍是免审直发）
- **专栏越权读的前台配套（client）**：`useSubject.fetchSubjects` 改走 `/my/list`；发布弹窗的专栏下拉从「不传参拉全站」改为只拉自己的专栏
- **窄屏站点信息入口回归（client）**：v1.7.1 移除全站页脚后，关于/用户协议/隐私政策/举报邮箱只剩首页右侧栏，≤1000px 下被隐藏。新增 `Common/SiteFooterLinks` 挂在 default 布局底部，仅 ≤1000px 显示（桌面端维持去页脚决策）；文章与通知详情页经 `definePageMeta({ hideSiteFooter: true })` 排除
- **sitemap 专栏改循环分页（client）**：此前专栏只取前 100 条，超过会静默漏掉
- **`vue-cropper` 不再打进 `@nest-article/ui` 产物（ui）**：external 改前缀正则，`index.mjs` 55KB→7.7KB
- **字典 `fresh=true` 接入 60 秒限频（server）**：登录态带 `fresh` 不再每次全量重建缓存；游客分支维持忽略
- **反馈与举报 24h 频控改为 Redis 原子计数（server）**：放弃先数后插，改用 `incr` 先占额后写库，阻断并发突破上限
- **工作台已读与反馈/举报细节收口（server）**：已读表实体补唯一索引声明；反馈通知标题摘要按 Unicode 码点截断防劈断 emoji；反馈处理事务内字典解析异常回退默认文案；物理删除反馈/举报时同事务清理孤儿已读行

##### 工程化

- **CI 质量门禁补建 `@nest-article/ui`**：`quality.yml` 与 `docker.yml` 的「构建 workspace 共享包」步骤漏了 ui 包，而其 dist 不入库、`pnpm install` 也不构建它，干净 runner 上 typecheck 与 admin build 会解析失败

#### v1.8.2

**发布日期**：2026-11-30　**Git 标签**：`v1.8.2`

工程化修复包（patch 版）：v1.8.1 发布后的 CI 收尾——修复 quality-gate 在干净 runner 上必红的根因（自动导入声明文件入库）、补构建后漂移守卫、完成鉴权链路 api TS 化，无业务逻辑与库表变更。

##### 升级提示

无数据库/种子变更，无接口契约变化——全新导入与存量库均无需执行任何 SQL；前端改动仅类型层，运行时行为不变。

##### 工程化

- **admin 自动导入声明文件入库**：`auto-imports.d.ts` / `components.d.ts` 原为 gitignore 的 vite 生成文件，干净 runner 上 vue-tsc 缺自动导入声明满屏 `TS2304`，quality-gate 自 admin typecheck 入 CI 起每次 dev/master 推送必红；现随源码入库，自动导入/组件变化时本地构建重新生成并提交
- **自动导入声明漂移守卫（CI）**：`quality.yml` 与 `docker.yml` 的 admin `build:prod` 之后增加 `git diff --exit-code` 校验——diff 非空即说明改了组件/自动导入配置却漏提交生成文件；`.gitattributes` 将两个声明标记 `linguist-generated=true`，GitHub 上按生成物折叠 diff
- **admin 鉴权链路 api TS 化（admin）**：`login.js` / `menu.js` 转 TS 并标注返回契约——`/login`、`/captchaImage`、`/getRouters` 走 `requestEnvelope<T>`，`/getInfo`（RuoYi 扁平结构）单独建模，补上 user/permission store 与 `useLogin` 的隐式 any 断点；system/monitor 其余 api 与 JS 视图维持现状随重写再 TS 化

#### v1.8.3

**发布日期**：2026-11-30　**Git 标签**：`v1.8.3`

工程化修复包（patch 版）：server 上传目录由命名卷改为宿主目录直挂，统一本地原生与容器的上传存储；无业务代码与库表变更。

##### 升级提示

含部署存储迁移：存量部署更新到本版本后，上传文件仍在旧命名卷、新挂载点是宿主 `apps/server/upload`，须先迁移否则已有图片全部 404（迁移命令见 CHANGELOG v1.8.3 节）；确认迁完后再自行删除旧卷。

##### 工程化

- **server 上传目录改 bind mount**：`server_upload` 命名卷改直挂 `./apps/server/upload`，本地原生 server 与容器共用同一份上传文件（此前两边各存一份，原生端上传的文件在容器里 404）

</details>

<details class="release-group">
<summary>

### v1.7.x（2026-11-29 → 11-30）

</summary>


#### v1.7.0

**发布日期**：2026-11-29　**Git 标签**：`v1.7.0`

管理端新增「项目文档」外链菜单，API 文档链路修复，docs 发布记录页改版（折叠表格 + 折叠详情）。

##### 修复

- API 文档链路三处断点：setupApiDocs 挂载补前导斜杠（`app.prefix='api'` 无斜杠致 swagger-ui/docs 永不匹配）、规格统一挂 `/api/openapi.json`（nginx 根路径 404 兜底保留）、nginx 静态文档页与 Apifox 导入卡片改读新路径；banner/CORS/白名单对齐 `/api` 前缀

##### 新增

- 管理端菜单 2014「项目文档」：外链挂「系统工具」与「系统接口」平级，点击新窗口打开文档站 `/manual/`；role 2 授权、超管免配
- `swagger.enable` 支持 `SWAGGER_ENABLE` 环境变量覆盖（镜像固定 NODE_ENV=production 的唯一打开通道，compose 贯通、缺省 false 不泄露）

##### 种子

- `sys_menu` 2014「项目文档」+ `sys_role_menu` role 2 授权（增量 SQL 见 CHANGELOG v1.7.0 节；menu_id 占用请顺延，path 按部署环境改文档站地址）

##### 工程化

- docs 发布记录页改版：「版本一览」组件化为 Element 风格折叠表格（小版本作中版本折叠行、点版本号直达详情分组、标签区间自动生成）；版本详情 7 组改 details 折叠（锚点跳转自动展开）；操作清单迁至开发分区「发布记录维护」页；文档内容加宽（content-container 688→1080、版心 1680、releases 页去空 aside）

#### v1.7.1

**发布日期**：2026-11-29　**Git 标签**：`v1.7.1`

客户端页脚移除与反馈链路打磨（patch 版）：反馈管理列表/详情抽屉改版、字典缓存陈旧自愈、全站底部页脚移除、反馈处理通知改分段格式。

##### 升级提示

无种子变更（存量库无需任何 SQL 或清理动作；通知新模板仅对新处理的反馈生效，历史通知不追溯）。

##### 变更

- **反馈管理列表/详情抽屉改版（admin）**：提交人列去头像改纯昵称文本（`attachUserInfo` 回填的 avatar 不再展示）；详情抽屉 480px→640px，压缩为「标题行（类型+提交人+提交时间一行）→ 反馈内容分隔段（正文+截图）→ 处理结果/处理表单分隔段」分段结构
- **字典全量缓存陈旧自愈（server）**：`findOneDataType` 缓存命中但查无目标类型时限频（60s）重建自愈——字典在管理端 CRUD 之外变更（删卷重建 MySQL 未清 Redis）后登录态查询命中旧缓存永远返回空的根因；游客白名单未放行且全量缓存也查无此类型时同样自愈后复判
- **client 移除全站底部页脚**：站点信息（关于/协议/举报邮箱/版权）由首页右侧栏 `CommonFooterInfo` 统一展示，删除 AppFooter 渲染、`noFooterPaths` 按路径开关逻辑与组件文件（页脚曾因 `<FooterInfo />` 未按 Nuxt 路径前缀注册名解析失败渲染成无字白条）
- **反馈处理通知格式改版（server）**：`sys_notice` 定向通知（type=4）正文改分段模板——首行「尊敬的论坛用户，您提交的【{类型标签}】已受理/已处理」（类型标签按字典解析），次段「管理员回复：/管理员说明：」+原文；标题改带反馈内容摘要（多条反馈可区分是哪条的处理结果）

#### v1.7.2

**发布日期**：2026-11-29　**Git 标签**：`v1.7.2`

图片上传链路收敛与两端对齐（patch 版）：裁剪弹窗下沉共享包 `@nest-article/ui`、压缩编码下沉 `@nest-article/utils`、admin 裁剪实现收敛与头像流程同序、client 裁剪内核换 vue-cropper、全场景自动压缩；含无头像账号裁剪器空白等修复。

##### 升级提示

无种子变更（存量库无需任何 SQL 或清理动作）。

##### 变更

- **图片上传链路收敛与两端对齐（admin/utils/client）**：admin 两套重复 VueCropper 裁剪实现（封面 `ImageUploadCover` 内嵌 808 行 + 头像 `userAvatar` 256 行）与 client 裁剪弹窗收敛为共享 UI 包 `@nest-article/ui`（vite lib mode 构建对齐 editor 先例）——`ImageCropDialog` 组件 UI/交互与 client `Common/ImageCropModal` 逐一对齐（单栏舞台 + 旋转缩放重置工具行 + 取消/确认裁剪，VueCropper 全站唯一挂载点），纯 emit 契约不含宿主 UI 反馈（error 事件透出裁剪失败、confirm 携 fallback 标记编码回落，无 element-plus 依赖不污染 client），样式跟随宿主 `--color-*` 语义 token（client 暗色模式自动跟随、admin 落内置浅色兜底）；压缩编码下沉 `@nest-article/utils/image.ts` 纯函数 `compressImage`（WebP q0.9 + 1600px 尺寸上限 + high 平滑——取 client 原裁剪导出口径，替换 admin 原 0.85 无尺寸上限，大图不再只转格式不降尺寸）；client 裁剪内核 cropperjs 换 vue-cropper 1.0.3（异步 chunk 不进 SSR/首屏 bundle；包 types 声明链拖入未带 d.ts 的原始 TS 源，直引编译产物子路径 + 环境声明接管），两端弹窗各留薄壳；`useUpload` 加统一压缩（非 WebP 原图自动编码、裁剪产物按类型跳过防二次有损、失败回落原图）——反馈截图等无裁剪直传链路补上压缩，头像上传首次接入压缩（原 PNG 直传）
- **admin 头像流程与 client 同序**：头像流程改「点头像 → 选文件 → 裁剪选中的图」（原为弹窗先开、以当前头像为裁剪源，弹窗内重选按钮系绕行方案）
- **修复**：无头像账号（如 admin）裁剪器空白——`defAva` 构建资产 URL（/static/webp/...）被再包一层 `getImageUrl` 错拼成 `/api/static/...` 指向后端 404（存量 bug），`isLocalImagePath` 纳入 /static/ 使 `getImageUrl` 幂等；admin 编辑器正文插图接入统一压缩（原为原图直传）；`utils/image.ts` 清理零消费的列表工具（RuoYi 上游遗留）

#### v1.7.3

**发布日期**：2026-11-29　**Git 标签**：`v1.7.3`

校验工具收敛与死代码清理（patch 版）：isValidBlob 迁入共享校验包、useValidator shim 删除、utils/image 零消费列表工具清理。

##### 变更

- **校验工具收敛至共享包（admin/utils）**：`isValidBlob`（Blob 类型守卫——文件下载场景判断响应是文件流还是 JSON 错误信封）迁入 `@nest-article/utils/src/validate.ts`；admin `useValidator.ts` 收敛为纯 re-export shim 后整体删除，`isExternal/isHttp` auto-import 注入路径随目录扫描自动收敛、6 个显式导入消费方与 useRequest 全部改直连共享包
- **utils/image.ts 死代码清理（admin）**：移除零消费的 `getImageUrlList`/`parseImageUrlList`/`stringifyImageUrlList`（RuoYi 上游遗留）；`isLocalImagePath`/`isExternalUrl` 收回为文件内私有

#### v1.7.4

**发布日期**：2026-11-30　**Git 标签**：`v1.7.4`

权限修复与 admin 类型清欠（patch 版）：member 专栏自助权限与归属校验、admin 全量类型清欠后 vue-tsc 入 CI 门禁。

##### 升级提示

含种子变更：role 4 补授专栏权限 201/2010~2013（存量库增量 SQL 见 CHANGELOG v1.7.4 节，勿重跑全量 init.sql；登录态权限快照在登录时写入 Redis，存量已登录的 member 需重新登录后生效）。

##### 修复

- **member 角色补专栏自助权限 + 专栏改删归属校验（server/种子）**：创作者中心专栏页此前对 member 角色 403——`GET /post/subject/list` 要求 `post:subject:list`，而 role 4 只授了文章自助权限；现补授 201（列表）/2010（详情）/2011（新建）/2012（编辑）/2013（删除）并同步 `init.sql` 种子，同时给 `PUT /post/subject`、`DELETE /post/subject/:ids` 补 `assertOwnership` 服务层归属校验（管理员放行，非本人改/删返回 403）

##### 工程化

- **admin 全量类型清欠 + typecheck 挂 CI（admin/shared）**：`api/post/*` 10 个接口契约类型化（沿用 `import type` 复用 shared 镜像）；引入 `vue-tsc` 后清掉全量类型错误——SFC 相对导入补 `.vue` 后缀修 TS2307 13 处、TagsView/Sidebar/权限路由链路对齐 `AppRouteRecordRaw`/`TagView`、Crontab `dayRuleSup` 三态收敛、零散组件 props 类型化；根 `typecheck` 合并为 `client && admin`，`quality.yml` 与 `docker.yml` 门禁步骤同步

</details>

<details class="release-group">
<summary>

### v1.6.x（2026-11-28 → 11-29）

</summary>


#### v1.6.0

**发布日期**：2026-11-28　**Git 标签**：`v1.6.0`

管理端首页改「工作区」（统一待办收件箱，新功能 minor 版）：政府 OA 式全宽双 tab 待办队列 + 逐条已读/未读，待办聚合接口按权限逐源过滤，取代原「首页」欢迎页。

##### 升级提示

**含数据库变更（30 号表）**——全新导入跑 init.sql 无需处理；存量库勿重跑全量 init.sql（drop 重建），按增量 SQL 建表：

```sql
create table if not exists post_workbench_read (
  id int not null auto_increment comment '自增 id',
  user_id int not null comment '标记人用户ID',
  source varchar(20) not null comment '待办源（report 举报 / feedback 反馈）',
  source_id int not null comment '源记录 id（post_report.id / post_feedback.id）',
  read_time datetime(3) default current_timestamp(3) comment '标记时间（毫秒粒度，同 post_feedback 口径）',
  primary key (id),
  unique key uk_user_source_record (user_id, source, source_id)
) engine = innodb comment = '工作台待办逐条已读库';
```

##### 新增

- **统一待办队列**（`GET /api/post/workbench/todos`）：待办/已办双 tab（徽标计数随响应捎回，已办=全部已处理记录的团队视角）+ 来源筛选（与权限取交集）+ 时间范围 + 固定提交时间倒序 DB 侧分页（5 条/页）；有权源 UNION ALL 归一化（来源/摘要/发起者/时间），举报摘要快照优先、无快照用举报理由内容兜底；已办 tab 时间列切显示办结时间；行点击跳对应管理页处理（待办行带 `status=0` 深链预置筛选）
- **已读/未读**：未读行红点+摘要加粗、已读无（红点/加粗），已读口径=工作区行点击而非「处理过」，两 tab 统一；`POST /api/post/workbench/read` 行点击时标记（唯一索引 INSERT IGNORE 幂等），列表行 isRead 按当前用户批查回填；视觉原语抽全局样式（`.unread-dot`/`.is-unread`，供后续管理列表复用）
- **权限纪律**：聚合接口均仅登录、服务层 `hasPermission`（通配感知）逐源过滤，无权限源连 UNION 分支都不拼；不建通用 todo 内容表（待处理/已处理口径归各业务服务自管 countPending/countDone）
- **形态**：路由/菜单/tab 名「工作区」（原首页）；左侧待办卡（无卡头标题、工具条整行底线、表格区定高≈5 行、分页 0 条常显）+ 右侧问候小卡；`GET /api/post/workbench/summary` 保留给二期侧栏菜单待办角标复用；文章审核待办源上线时源定义加一条 + 业务服务补计数即可

#### v1.6.1

**发布日期**：2026-11-29　**Git 标签**：`v1.6.1`

管理页未读接入小修复（patch 版）：举报/反馈管理列表接入与工作区互通的逐条已读链路。

##### 升级提示

无种子变更（30 号已读表已随 v1.6.0 建表，存量库无需处理）。

##### 变更

- **举报/反馈管理列表接入未读效果**：`findAdminList` 响应行新增当前用户 `isRead`（复用 30 号 `post_workbench_read` 逐条已读，共享回填 helper `attachWorkbenchReadState` 收进实体文件供工作台/举报/反馈三处消费）；管理页未读行红点+内容加粗（复用全局 `.unread-dot`/`.is-unread` 原语），打开处理弹窗（举报）/详情抽屉（反馈）即标记已读（乐观置位，失败静默，标记复用 `POST /post/workbench/read`）——工作区与两管理页口径互通（任一处看过即已读）


</details>

<details class="release-group">
<summary>

### v1.5.0

</summary>


**发布日期**：2026-11-28　**Git 标签**：`v1.5.0`

用户反馈模块 v1 全链路（新功能 minor 版）：登录用户提交类型化反馈（支持截图附件），管理端查看/处理合一详情抽屉，处理结果走 sys_notice 定向通知闭环到前台「系统通知」栏。

#### 新增

- **提交侧**：全站右下角悬浮入口（评论 FAB 让位堆叠），未登录点击弹登录框且登录成功自动打开（登录意图 pattern）；类型下拉走字典 `post_feedback_type`（登录态专用不公开），textarea 500 字上限；24h 窗口 10 条用户维度频控，不做 pending 去重、无 contact 字段
- **截图附件**：至多 3 张，复用 /common/upload 通道 `path=feedback` 归档；内容框直接**粘贴截图**（剪贴板有文字时优先文字）；服务端校验张数与 /profile/ 前缀防外链，库内 JSON 单列
- **管理端**：交互管理/反馈管理（菜单 215/216/217），查看与处理合一详情抽屉（全文 + 附件大图预览，待处理记录抽屉内直接回复/关闭），终态按 `status='0'` 条件更新乐观锁不可重复处理，批量物理删除
- **通知闭环**：`sys_notice_type` 字典新增 `'4' 反馈回复`，处理结果定向通知发给提交人，前台绿色「反馈回复」徽标承接，逐条已读模型照旧，不新增通知 tab/水位分类

#### 修复

- 粘贴文字被误拦成截图（剪贴板文字与位图并存时旧处理强制传图并吃掉文字）——改为有文字优先放行原生粘贴
- 中文附件地址被误拒（上传落盘白名单含中文而反馈 URL 白名单只收 ASCII）——补中文段对齐，外链拦截闸不松

#### 种子

- init.sql 新增 29 号表 `post_feedback`（datetime(3) 毫秒粒度、attachments JSON 单列、idx_user_id/idx_status）、字典类型 22/23（dict_data 69-74）、`sys_notice_type` 字典 '4'（dict_code 75）、菜单 215/216/217 与 role 2 授权。**存量库勿重跑全量 init.sql**，完整增量 SQL（建表/字典/菜单/授权，执行后删 Redis `sys_dict:all`）见仓库根 CHANGELOG.md v1.5.0 升级提示

#### 工程化

- server Dockerfile 补 `@nest-article/utils`（server 依赖 utils 后镜像构建仍只拷 shared，`pnpm -r build` 报 TS2307 的部署阻塞修复）


</details>

<details class="release-group">
<summary>

### v1.4.x（2026-11-27 → 11-28）

</summary>


#### v1.4.0

**发布日期**：2026-11-27　**Git 标签**：`v1.4.0`

用户举报模块全链路（文章/用户举报）及其 P1 加固：停用原因与登录拦截、被举报内容快照、下架幂等。

##### 变更

- **举报模块**：`post_report` 联合表（待处理唯一索引去重 + `INSERT IGNORE` 并发兜底）、24h 频控、字典校验、多人举报达阈值自动下架并通知作者；管理端举报管理页（菜单 212~214）与处理流（成立/驳回，下架文章/停用用户）；客户端举报入口（自查/重复举报置灰）与通知中心反馈承接
- **停用登录拦截**：`sys_user` 增停用原因/时间（启用清空），停用即踢会话；登录密码校验通过后返回 `603`（HTTP 403）并在登录弹窗内常驻展示停用时间、原因与申诉指引；管理端停用用户需填写原因
- **举报快照**：举报时落文章标题+简介 / 用户昵称，目标编辑或删除后管理端仍可还原被举报内容；下架改为条件更新并幂等（未实际下架不通知作者）
- 修复 `init.sql` 中 `sys_user` 种子位置插入在新增列后列数不匹配的问题（改显式列名）

> **升级提示**：含数据库增量——新增 `post_report` 表（28 号表，含 `target_snapshot`）、`sys_user` 增 `stop_reason`/`stop_time` 两列、字典类型 18~20 与字典数据 54~63、`sys_menu` 212~214 举报管理菜单种子。完整 SQL 见根目录 `CHANGELOG.md` v1.4.0 节；字典种子执行后需清理 Redis `sys_dict:all` 缓存并 touch 字典行推进版本号。容器内灌中文 SQL 需先 `SET NAMES utf8mb4`。

#### v1.4.1

**发布日期**：2026-11-28　**Git 标签**：`v1.4.1`

一次以打磨为主的小版本：关注 feed、文章预览共享化、Markdown 拖入导入、文章类型自选与展示、字典公开与模块化、管理端字典页重构与分页统一沉底。

##### 变更

- **关注 feed**：首页「关注」tab 加载已关注作者的已发布文章（固定按发布时间倒序），未登录引导登录且登录成功自动切入；关注流缓存随登录态失效
- **文章预览共享化**：`@nest-article/editor` 新增 `ArticlePreview`，client 写作预览/文章详情页与 admin 列表行/修改抽屉/编辑器顶栏共用
- **Markdown 拖入导入**：编辑器拖入 .md 自动剥离 front matter 后按光标插入正文，回填空标题；markdown 包新增 front matter 解析与剥离
- **文章类型**：`ArticleSourceEnum` 对齐字典，client 写作页与 admin 编辑器可选（编辑按原值回填），客户端列表卡片与详情页展示类型标
- **字典公开与模块化**：`sys_dict_type` 增 `is_public`（游客仅可读公开字典，非公开 403）与 `dict_module`（管理端树分组）；新增 `sys_dict_public` 字典
- **admin 字典页重构**：左侧树改三层（全部字典项/所属模块/字典类型）+ 公开范围筛选 + 双表分页，公开列改 dict-tag，详情与表单交互修复
- **分页统一沉底**：分页统一贴卡片右下角，移除绝对定位/固定高度/白底，各列表页位置一致
- 修复 admin 编辑器发布丢标题与发布后 404、文章类型下拉无数据、顶栏用户区 SSR TDZ、`DictTag` 残留旧标签等

> **升级提示**：含数据库增量——`sys_dict_type` 增 `is_public` / `dict_module` 两列，新增字典类型 `sys_dict_public`（21）与字典数据 67/68，`post_article_source` / `sys_user_sex` / `sys_normal_disable` 标记公开。完整 SQL 见根目录 `CHANGELOG.md` v1.4.1 节；执行后需清理 Redis `sys_dict:all` 缓存并 touch 字典行推进版本号；`dict_module` 回填语句见 `apps/server/db/init.sql` 字典区末尾（不执行则管理端归入「未分类」）。

#### v1.4.2

**发布日期**：2026-11-28　**Git 标签**：`v1.4.2`

2026-11-28 总览复审修复包，以安全与正确性修复为主，无新功能。

##### 安全

- 通知定向可见性服务端闸门：member 等仅持 `system:notice:list` 的角色此前不带 scope 可读全部用户定向通知（举报反馈/文章标题/停用告知），现非管理侧强制「全员公告 + 发给我」

##### 修复

- 管理端编辑器发布按钮状态值错位（编辑已发布文章点发布会被打成待发布）与存草稿降级已发布文章；审核状态 radio 改只读展示
- 关注目标过滤软删用户、四处关注列表排序补 id 兜底；举报自动下架补软删过滤；作者自恢复改条件更新防竞态；游客字典查询剥离 fresh 参数；停用用户会话快照兜底（不再存活至 24h TTL）；useDict 失败后可重试

##### 种子

- role 2（普通角色）补举报管理菜单 212/213/214 授权。**存量库增量**（勿重跑全量 init.sql）：
  ```sql
  INSERT INTO sys_role_menu (role_id, menu_id) VALUES (2, 212), (2, 213), (2, 214);
  ```

##### 工程化

- openapi 契约收口 + `gen:api` 前置新鲜度检查；E2E 冒烟固化入仓（`scripts/e2e-smoke.mjs`）；校验口径（EMAIL_RE/密码强度）收口 `@nest-article/utils`

#### v1.4.3

**发布日期**：2026-11-28　**Git 标签**：`v1.4.3`

发版流程沉淀为项目级 skill 的工程化小版本，无业务代码变更。

##### 工程化

- `.agents/skills/release/` 随仓库提交：版本号决策基准、8 包对齐、CHANGELOG/docs 同步惯例、--no-ff 合并与 tag 锚点、推送重试、本地种子幂等补齐——此后发版说一句「发版」即按约定执行


</details>

<details class="release-group">
<summary>

### v1.3.0

</summary>


**发布日期**：2026-11-25　**Git 标签**：`v1.3.0`

关注模块全链路（用户互关）的中版本，附文档站容器化与通知水位修复。

#### 变更

- **关注模块**：`post_follow` 明细表 + 粉丝数读时 COUNT（无冗余计数列）；前台空间页关注/粉丝栏（访客公开）、文章页作者卡与资料卡三态关注按钮（关注/已关注/互相关注）、通知中心「新增粉丝」栏与铃铛 follow 未读数；admin 关注管理页（菜单 210/211）与用户列表「粉丝量」列
- 文档站进容器栈（`/manual/`，robots 屏蔽搜索引擎）；全站侧栏六分组重构，新增 Client 端开发约定页与关注模块约定页
- 修复通知已读水位秒级漏标：水位与互动列升毫秒 `datetime(3)`

> **升级提示**：含数据库增量——互动列升 `datetime(3)` 的 4 条 ALTER、新增 `post_follow` 表（27 号表）、`sys_menu` 210/211 关注管理菜单种子。完整 SQL 见根目录 `CHANGELOG.md` v1.3.0 节；容器内灌中文 SQL 需先 `SET NAMES utf8mb4`（否则客户端按 latin1 重读产生双重编码乱码）。


</details>

<details class="release-group">
<summary>

### v1.2.x（2026-11-17 → 11-23）

</summary>


#### v1.2.0

**发布日期**：2026-11-17　**Git 标签**：`v1.2.0`

文件管理功能、上传与安全加固、CI 质检门禁的一次集中更新。

##### 新增

- 内容管理新增文件管理页：图片预览、排序、扩展名筛选与时间范围搜索，支持批量删除；后端配套列表/扩展名枚举/删除接口
- 部署流水线新增 `quality-gate` 质检门禁（frozen-lockfile 安装 + `tsc --noEmit` + 单元测试），部署 job 通过 `needs` 强制先过门禁；CI actions 全部钉版本（checkout v5、ssh-action v1.2.4）
- config 启动校验（joi）：`JWT_SECRETKEY` 全环境必填非空，缺失直接拒绝启动；`NODE_ENV=test` 配置映射补齐
- 上传链路加固：Multer `limits.fileSize` 10MB（单传/分片/头像三处）、扩展名白名单（可在 yml 配置 `allowedExts` 覆盖）、静态资源对非位图文件强制 `Content-Disposition: attachment`
- 参数缓存统一 10 分钟 TTL；软删参数读取过滤、参数删除/重命名时同步失效缓存

##### 变更

- 样式清理：删除 `btn.scss`、`element-ui.scss`，解散 `ruoyi.scss`，清除 vue-element-admin 遗留演示样式与死类
- 手动事件监听四处统一改为 `useEventListener`（TagsView / SearchModal / TopNav / ScrollPane），分页回顶改为原生 `scrollTo` smooth
- 分片合并的对象 key 由硬编码 `test` 前缀改为 `serveRoot` 配置

##### 修复

- 文件页批量删除按钮误传 MouseEvent 导致确认后报错；顺带补列表竞态守卫与扩展名请求兜底
- 密码哈希泄漏补齐收口：`/system/user/profile`、用户详情、角色分配/取消分配列表四处响应层剥离 `password`（会话快照与修改密码校验不受影响）
- 用户状态切换/详情/会话信息空结果统一返回 400「用户不存在」，软删用户持有效凭证登录不再报错
- 登录日志、操作日志写入失败不再产生未处理 Promise 异常，仅告警不影响主流程

##### 升级注意

- **上传行为变化**：`.svg`、`.html` 等白名单外扩展名被拒绝（防存储型 XSS），如需放开在 yml 配置 `allowedExts`
- 非位图静态资源响应带 `Content-Disposition: attachment`，浏览器不再内联预览
- 本地 `dist/main.js` 直启必须提供 `JWT_SECRETKEY` 环境变量或设置 `NODE_ENV=development`，否则拒绝启动（fail fast，属设计）
- 用户相关接口响应不再包含 `password` 字段

#### v1.2.1

**发布日期**：2026-11-23　**Git 标签**：`v1.2.1`

收藏集标签枚举接入数据字典，管理端新增「自建」类型标签的小版本。

##### 变更

- 收藏集可见性与类型接入数据字典：管理端标签改 dict-tag 渲染，字典可在管理端维护（新增「自建」类型）
- 版本号全仓对齐（8 包 1.2.0→1.2.1）

> **升级提示**：本版本含字典种子数据——`sys_dict_type` 增 16 收藏集可见性（`sys_collection_visibility`）/ 17 收藏集类型（`sys_collection_type`），`sys_dict_data` 增 50~53 四项（详见 `apps/server/db/init.sql` 字典区末尾）。存量环境手工执行 INSERT 后需清理 Redis `sys_dict:all` 缓存，并 touch 字典行（`update sys_dict_data set update_time = now()`）推进版本号，前端才会重新拉取。


</details>

<details class="release-group">
<summary>

### v1.1.0

</summary>


**发布日期**：2026-11-15　**Git 标签**：`v1.1.0`

注册体系、安全加固与前端工程化的一次集中更新。

#### 新增

- 注册体系：邮箱/图片验证码双模式、账号实时查重、密码强度校验与防刷限流；登录验证码按账号失败次数动态启用
- 文章与专栏支持游客访问
- 部署链路支持可选的邮件 SMTP 配置（`MAIL_*`，未配置时自动关闭）
- 前端引入 `useCrud` 与 `DictTag` 统一列表页，接入 Prettier / ESLint / husky

#### 变更

- 后端认证流程归拢到 `system/auth`，用户服务拆分出 Excel 模块；移除代码生成功能
- Element Plus 改为按需引入；登录逻辑抽为 `useLogin`，「记住密码」降级为「记住用户名」
- 升级 Node 22、`@vueuse/core` 15，Dockerfile 固定 pnpm 版本

#### 修复

- 安全：LIKE 查询全量参数绑定、排序列白名单校验、上传文件名消毒、用户信息脱敏
- 稳定性：bcrypt 异步化、Redis 配置加固、会话即时失效、多表写入事务化、用户名唯一索引
- 部署与前端：修复镜像构建假成功、RustFS 凭据兜底、登录 loading、登出清理、列表重置等

#### 升级注意

- 邮件配置可选；不配置 `MAIL_*` 时注册继续使用图片验证码
- Element Plus 已按需引入，自定义全局图标需显式引入
- `sys_user.user_name` 新增唯一索引，升级前先清理重复账号
- 构建环境需 Node ≥ 22，pnpm 版本与 Dockerfile 保持一致
- 代码生成模块已移除


</details>

<details class="release-group">
<summary>

### v1.0.x（2026-10-25）

</summary>


#### v1.0.0

**发布日期**：2026-10-25　**Git 标签**：`v1.0.0`

首个部署版本，master 与 dev 对齐。

##### 新增

- 数据字典改为前端本地持久化缓存，并通过服务端版本号校验缓存是否过期，减少重复请求
- 新增本地一键启动脚本 `bin/dev.sh`，配套端口释放脚本 `scripts/free-port.mjs`
- 补充部署基建：GitHub Actions 与 `.workflow` 分支流水线
- 补充在线部署、自动部署与协作开发文档

##### 变更

- 后端字典缓存合并为单 key（`sys_dict:all`），减少 Redis key 数量
- 合并字典相关 composable，精简 store 结构
- 统一以 `feature-1.0` 作为上游唯一主线

##### 修复

- 修复字典查询中 LIKE 通配符未转义导致的注入风险
- 验证码改为按字符串比较，修复登录总是失败的问题
- 后端增加断线自愈，避免瞬时连接错误导致进程退出
- 修复静态图片路径被错误拼接 API 前缀
- 修复 404 页面 HTML 标签未闭合
- 为 Redoc 补充 CSP 指令并关闭 telemetry

##### 升级注意

- 字典缓存 key 变为 `sys_dict:all`，升级后建议清空旧的 `sys_dict:*` 缓存
- 前端缓存带 schema 版本号；字典结构有调整时，需要同步递增 `CACHE_SCHEMA_VERSION` 以触发刷新
- 仓库不再跟踪密钥与本地产物，部署时需自行提供 `.env` 等配置

#### v1.0.1

**发布日期**：2026-10-25　**Git 标签**：`v1.0.1`

文档站接入开发环境，部署流水线改为由 `master` 触发。

##### 新增

- 文档站支持中英文标题切换，只切换导航、侧边栏和页面标题，正文保持中文
- 新增「发布记录」页，侧边栏以时间线形式展示历史版本
- 开发环境通过前端 8888 的 `/manual/` 访问文档，首页新增「项目文档」入口
- `bin/dev.sh` 同时启动文档服务，并在启动前释放 5173 端口

##### 变更

- 部署工作流触发分支由 `feature-1.0` 改为 `master`

##### 修复

- 文档服务就绪探测改用 `localhost`，避免 VitePress 仅监听 IPv6 时误报未就绪

##### 升级注意

- 「项目文档」入口仅在开发环境显示；生产环境需先发布文档产物并在 nginx 配置 `/manual` 路由


</details>

## 新增一条发布记录

发布记录的操作步骤与模板已迁至 [开发 → 发布记录维护](/development-tips/release-notes)（发版 skill 第 4 步引用该页）。
