# 文章审核：实施交接

> 更新：2026-12-12。分支 `admin`，本需求的所有改动都还没提交。设计原稿放在仓库根目录的 `.zcode/plans/` 下（不入库，换机器就看不到），接手需要的设计内容已在第四节复述。
>
> 怎么用：接手某个模块前先读第一到三节和第四节，再按第五节里该模块的任务清单做。做完把第二节进度表里该模块的状态改成「完成」，并把与本文不一致的地方写进备注——下一个人靠这张表了解进度。

## 一、要做成什么样

博客目前注册会员发文即公开，这次要加文章审核：

- 会员发布的内容经人工通过后才公开；已发布文章的修改在通过前对外仍是旧内容。
- DeepSeek 在后台给每次提交附风险参考，只做参考，不替审核人做决定；AI 失败不影响人工审核。
- 审核标准在管理端配置并保留版本；以后换成站长本地部署的模型时只改配置。
- 管理员和编辑发文免审，直接生效。

站长的原话（决策依据）：「第一版先用人工确认，目前先接入 deepseek 辅助审核，未来会转向其他 AI 辅助方式（比如我本地部署 AI 辅助审核），但是我还没想好，反正一开始先用 API 对付用，但是 AI 的审核规则我需要能配置，不然 AI 也不知道自己的审核标准在哪。」

本期不做：自动放行与自动拒绝、抽检、修改稿与线上版本的逐行对比、图片审核、AI 连接参数的管理端界面。（原计划的「流程图可视化」后来按站长的要求补了一版：审核抽屉顶部用 AntV G6 画的单条记录流程图，见第九节之三——主干 + 通过/驳回分支 + 驳回后回环到作者重新提交，只展示状态、不做可配置的流程设计器。）

## 二、现状（2026-12-12）

| 模块 | 状态 | 备注 |
| --- | --- | --- |
| 0 共享包契约 | 完成 | `packages/shared` 已构建 |
| 1 服务端人工闭环（源码、建表与种子） | 完成 | 单测还没写，见模块 2 |
| 2 服务端单测 + 工作台接入 | 完成 | 新建 `audit.service.spec.ts`、重写 `article.service.spec.ts`、工作台加 `audit` 来源；全仓 34 套 / 416 条全绿；顺带修了「修改稿撤回把已发布文章下架」的 bug |
| 3 服务端 AI 与规则接口 | 完成 | 原会话 19:07 因套餐额度耗尽中断；已按第六节验收通过，补修了规则保存回读失败与一条单测的类型错误 |
| 4 管理端 | 完成 | 原会话同一时刻中断；typecheck / lint / build:prod 三条通过，生成文件无漂移 |
| 5 博客端 | 完成 | 编辑器 / 创作者中心 / 详情 / 通知全部按状态表改造；`pnpm --filter client typecheck` 与 `build` 均 exit 0 |
| 6 文档与 CHANGELOG | 完成 | `CHANGELOG.md` 未发布段（含升级 SQL 逐段对照 `init.sql`）、docs 三个页面 + 侧栏；`pnpm --filter docs build` 通过 |
| 7 全量验证与联调 | 完成 | 自动化全绿 + 本地 Docker 联调通过（升级 SQL、三镜像重建、接口冒烟、浏览器走查），详见第九节；真实 AI 调用留给模块 8 |
| 8 真实 AI 联调与上线 | 等站长 | 需要 API Key |

补充说明：

- 模块 3 和 4 的产物已由接手方（2026-12-12 19:1x）按第六节逐条验收：模块 3 的六套单测 88 条全绿、`tsc -p tsconfig.build.json` 无错；模块 4 三条命令通过、`components.d.ts` 已重新生成。
- 验收时修了三处，都是原会话断电前没跑到的：`audit-rule.service.ts` 保存后回读不到时退回刚写入的行；`audit-rule.service.spec.ts` 一条断言里的多余属性改走断言转换；**`config/index.ts` 的 Joi 校验消息里写了 JSON 花括号**——Joi 会把 `{}` 当变量插值模板，构造 schema 时直接抛错，服务端整个起不来，已改成不含花括号的文案（`config/index.spec.ts` 随之转绿）。
- 原会话因中断没有产出的「汇报」内容（DeepSeek 关闭思考模式的文档依据）已补查：官方文档确认 OpenAI 格式用 `{"thinking":{"type":"disabled"}}`，两个模型默认开思考，与 `.env` 里的默认值一致。
- 三个启动失败的会话没有留下任何文件改动（`git status` 里没有测试或博客端的改动）。
- 服务端测试目前只剩 `article.service.spec.ts` 一处红：它还按改造前的写法构造服务，并调用了已删除的方法，由模块 2 处理（模块 3/4 相关的 7 套 spec 全绿）。
- 模块 0 和 1 之外还单独做了三处小改动：审核队列的状态筛选支持传 `all`（`ListArticleAuditDto`）、工作台已读实体的注释、会员角色的提交审核授权与通知类型字典的种子。

### 已完成的文件

- `apps/server/db/init.sql`：表 31 `post_article_audit`、表 32 `post_article_audit_rule` 与初始规则版本（分类：illegal、porn、abuse、infringement、spam、harmful）；菜单 218（审核规则）、2180（查询）、2181（编辑）；角色 4（会员）加菜单 2004（提交审核）；通知类型字典加 5「审核结果」（字典行 id 76）。
- `apps/server/src/module/post/audit/`：`entities/audit.entity.ts`、`entities/audit-rule.entity.ts`、`dto/index.ts`、`audit.util.ts`（内容归一化与哈希）、`audit.service.ts`、`audit.controller.ts`、`audit.module.ts`。
- `apps/server/src/module/post/audit/` 的规则与 AI（模块 3）：`audit-rule.service.ts`、`audit-rule.controller.ts`、`ai/prompt.builder.ts`、`ai/openai-compatible.provider.ts`、`ai/audit-ai.analyzer.ts`、`ai/audit-ai.worker.ts`，以及对应 `*.spec.ts`（含 `audit-guards.spec.ts`）；`apps/server/src/config/`（`aiAudit` 配置组与启动校验）、`apps/server/src/config/index.spec.ts`、`config/env/*.yml`、根 `docker-compose.yml` 的 server environment、根 `.env.example`。
- `apps/admin/src`（模块 4）：`views/post/article/index.vue`（列表 / 审核队列切换与 `?tab=audit&auditId=N` 直达）、`views/post/article/components/` 下 `AuditQueue.vue`、`AuditReviewDrawer.vue`、`AuditAiCard.vue`、`AuditFlow.vue`（AntV G6 审核流程图，图配置在同目录 `auditFlowGraph.ts`）、`useAuditDict.ts`（状态 / 类型 / AI 分析的字典封装，字典优先、枚举兜底）、`auditOptions.ts`、`ArticleForm.vue`，`views/post/audit-rule/index.vue`，`api/post/audit.ts`、`api/post/audit-rule.ts`，`views/index.vue`、`WorkbenchTodoList`、`api/post/workbench.ts`、`types/api.d.ts`、`components.d.ts`；新增依赖 `@antv/g6`（^5.1.1，admin）。
- 字典种子（`init.sql` 末尾与升级 SQL 同步）：`post_audit_record_status`（24，4 项）、`post_audit_record_kind`（25，2 项）、`post_audit_ai_status`（26，5 项），字典数据 77–87。**字典只承载文案与标签色，取值集合仍以共享枚举为准**；AI 风险等级与「命中分类」不走字典（后者来自当前生效规则版本）。
- `apps/server/src/module/post/article/`：`article.service.ts`（发布入口收口到审核）、`article.controller.ts`（删掉 `submit-audit`、`audit`、`publish` 三个旧接口）、`dto/index.ts`、`article.module.ts`、`entities/article.entity.ts`。
- `apps/server/src/common/query/index.ts`：`assertValidSubject`（专栏归属校验，提交接口与文章更新共用）。
- `apps/server/src/module/post/post.module.ts`、`apps/server/src/module/post/workbench/entities/workbench-read.entity.ts`（仅注释）。
- `packages/shared/src/enums.ts`（`Audit*Enum` 与 `AUDIT_*_LABELS`）、`packages/shared/src/types/article-audit.ts`、`packages/shared/src/types/article.ts`（`pendingAuditId`、`canRepublish`）。

## 三、接手须知

1. **分支与提交**：只在 `admin` 分支上做。不 commit、push、merge，除非站长发话；不要 stash、checkout、restore、reset。工作区里的未提交改动都是本需求的半成品，不要「顺手清理」不认识的改动。
2. **一次一个模块**：按第五节每个模块的「负责文件」划界，别的模块的文件只读。确实必须改时先说明原因，改动尽量小，并在汇报里单列。
3. **完成即回写**：做完把本文第二节进度表里对应模块的状态改成「完成」，备注里写清与本文不一致的地方。
4. **共享包**：`packages/shared` 没有必要不要改。改了必须执行 `pnpm --filter @nest-article/shared build`，否则三端看不到新类型。
5. **数据库**：`apps/server/db/init.sql` 只在数据库首次初始化时执行。已有库（包括本地 docker 卷）要手工执行升级 SQL，内容由模块 6 写进 CHANGELOG。
6. **本地联调**：改完源码要重建对应容器才看得到，入口是 nginx 的 8888 端口，先启动 Docker Desktop。
7. **权限**：新增的管理端端点必须声明权限串（全局守卫对未声明的路由只校验登录）。权限和菜单在登录时快照进会话，改了种子要重新登录。
8. **AI 的边界**：任何代码都不能让 AI 结论自动改变审核记录的状态或文章的发布状态。
9. **代码风格**：照被改文件周边的写法，中文注释、同样的命名与注释密度；不做与模块无关的重构。
10. **改文件**：用 Edit 或 Write，不要用 `node -e` 写文件；改完用 `git diff` 复核。
11. **验证**：只跑与所改文件相关的命令，全仓检查放到模块 7。`apps/server/test/app.e2e-spec.ts` 的 supertest 报错是历史遗留，与本次无关。
12. **不要停下来等确认**：需要取舍时自己定，把取舍写进汇报。

## 四、设计速览

### 1. 数据模型

- **`post_article_audit`**：每次提交一行，冻结提交时的内容快照（标题、简介、正文、封面，外加随快照生效的专栏 id 与来源）和内容哈希（sha256）。`kind` 区分首次发布与修改已发布文章；`channel` 区分作者提交走人工、管理角色直发自动通过、存量文章迁入；`status` 为待审核、已通过、未通过、已撤回。AI 相关列只存结论：`ai_status`、`risk_level`、`risk_tags`、`ai_reason`、`ai_hits`，以及模型、规则版本、是否截断、尝试次数、失败原因。
- **`post_article_audit_rule`**：规则的一个版本一行。`standards` 是审核标准的自由文本，`categories` 是风险分类的 JSON 数组（key、name、level、description），`is_active` 同一时间只有一条为 1。
- **`post_article`** 不改结构。`audit_status`、`audit_user_id`、`audit_time`、`audit_remark` 是最近一次审核结论的缓存，与审核记录在同一事务里更新；事实以审核记录为准。

### 2. 状态机（非管理角色的作者）

| 动作 | 前置 | 结果 |
| --- | --- | --- |
| 新文章提交 | 无 | 新建文章（待发布、审核中）和一条审核记录 |
| 草稿或未通过文章提交 | 没有待审核记录 | 文章内容更新为提交内容，进入待发布、审核中，生成记录 |
| 已发布文章提交修改 | 没有待审核记录，内容有变化 | 文章行不动，生成记录（`kind` 为修改）；文章显示「修改审核中」，线上仍是旧版 |
| 撤回 | 记录待审核 | 首次发布：文章回草稿；修改：文章恢复「已通过」，旧版继续在线 |
| 通过 | 记录待审核 | 文章内容被快照覆盖；未下架则发布（首次写入发布时间）；给作者发「审核结果」通知 |
| 驳回 | 记录待审核，理由必填 | 首次发布：文章回草稿（发布过的回已下架）并标未通过；修改：保持已发布，标「修改未通过」；发通知 |
| 作者重新上架 | 已下架，且当前内容哈希等于最近通过记录 | 已发布（原有的举报拦截保留） |

通用规则：

- 进入「已发布」只有两个入口：管理角色直接发布；作者把已下架的文章重新上架，且内容与最近通过的快照一致。其它情况提示先提交审核。
- 审核期间锁定内容字段（标题 / 简介 / 正文 / 封面），专栏归属也一并锁定（批量改专栏返回 403「审核结束后再调整」，以 `article.service.ts` 的 `updateSubjectBatch` 为准）；上下架、撤回不受影响。审核中的文章不能删除。
- 管理角色新建或修改内容直接生效，同时写一条「管理直发、自动通过」的记录，保证对外内容等于最近通过记录的快照。
- 通过时不改变已下架状态，避免借修改把被举报下架的文章重新发上线。
- 存量文章：服务启动时幂等回填——已发布或已下架且没有通过记录的文章，各写一条「存量迁入、已通过」的记录，不送 AI。
- 提交限频：每人每小时 10 次，另有 5 秒的提交锁。

### 3. 接口

`post/article/audit`（已实现，见 `audit.controller.ts`）：

| 方法 | 路径 | 权限串 | 入参 | 返回 data |
| --- | --- | --- | --- | --- |
| POST | `/submit` | `post:article:submitAudit` | `SubmitArticleAuditPayload` | `{ articleId, auditId }` |
| POST | `/:id/withdraw` | 仅登录，服务层校验本人 | — | 无 |
| GET | `/my/latest?articleId=` | 仅登录，服务层校验作者或管理角色 | — | `ArticleAuditLatest`，从未提交为 `null` |
| GET | `/list` | `post:article:audit` | `ArticleAuditQueryParams`，`status=all` 表示全部 | `{ list, total }` |
| GET | `/:id` | `post:article:audit` | — | `ArticleAuditDetail` |
| POST | `/review` | `post:article:audit` | `ReviewArticleAuditPayload` | 无 |
| POST | `/:id/reanalyze` | `post:article:audit` | — | 无 |

`post/article/audit-rule`（模块 3 实现中，管理端按此契约对接，不要单方面改）：

| 方法 | 路径 | 权限串 | 入参 | 返回 data |
| --- | --- | --- | --- | --- |
| GET | `/current` | `post:auditRule:list` | — | `AuditRuleCurrent`：`{ rule, ai }` |
| GET | `/list` | `post:auditRule:list` | — | `AuditRule[]`，按版本降序 |
| GET | `/:id` | `post:auditRule:query` | — | `AuditRule` |
| POST | `/` | `post:auditRule:edit` | `SaveAuditRulePayload` | 新建版本并设为唯一生效，返回 `AuditRule` |
| PUT | `/:id/activate` | `post:auditRule:edit` | — | 把该版本设为唯一生效，返回 `AuditRule` |
| POST | `/preview` | `post:auditRule:edit` | `PreviewAuditRulePayload` | `AuditAiVerdict`，只试跑不落库 |

所有类型都在 `packages/shared/src/types/article-audit.ts`。

### 4. 容易踩的坑

- **定时任务模块不能用来跑 AI**：`TaskService` 的 `moduleRef.get` 默认只查本模块，跨模块的 `@Task` 解析不到。所以 AI 分析用 `setInterval` 轮询加条件更新抢占记录，写法照 `module/common/database/database-health.service.ts`。
- **规则没有放在 `sys_config`**：`config_value` 只有 500 字符，所以单独建表。
- **`ArticlePreview` 是全屏遮罩**，不能嵌进抽屉，审核抽屉里的正文要自己用 `createMarkdownRenderer()`（`@nest-article/markdown`）渲染。
- **超管（roleId=1）看全部菜单**，不需要 `sys_role_menu` 行；菜单按用户缓存在 Redis 里 30 分钟。
- **管理角色编辑一篇「审核中」的会员文章**：改内容或直接发布都会被拒绝（403），只能走审核队列。这是有意的。
- **DeepSeek**：JSON 模式要求提示词里带「json」字样和示例，并设置 `max_tokens`；两个模型（`deepseek-flash`、`deepseek-v4-pro`）默认都开思考，关闭思考的参数要对照官方文档确认。

## 五、待办模块

### 下发方式

每个模块都可以单独发给一个新会话。提示词分两段，拼在一起粘贴：

1. **固定开头**（所有模块相同）：

   > 你在 monorepo nest-article（目录 `F:\githubPro\nest-article`，分支 `admin`）接手「文章审核」需求的一个模块。先完整阅读 `apps/docs/archive/ARTICLE-AUDIT-HANDOFF.md`：第一到三节是背景、现状和硬约束，第四节是设计，第五节的「模块 N」是你要做的任务。严格遵守第三节的所有约定和该模块的文件边界。不要中途停下来等确认，需要取舍时自己定并写进汇报。

2. **模块提示词**（见各模块末尾）。完成后要求会话按「验收」逐条给出结论、列出改动文件与遗留问题，并回写本文的进度表。

模块 2 和模块 5 的任务说明也已经作为第一条消息存在于会话「文章审核｜服务端单测 + 工作台（2）」和「文章审核｜博客端」里。有空位时在这两个会话里发一句「按第一条消息的要求完整执行」也可以。

### 模块 2：服务端单测 + 工作台接入

- **前置**：模块 1 完成。
- **任务一**：重写 `article.service.spec.ts`。`PostArticleService` 构造函数现在是 6 个参数，第 6 个是 `PostAuditService`，用到的只有 `hasPendingAudit`、`isContentApproved`、`recordManagerApproval`、`attachArticleAuditState`；`publish`、`submitForAudit`、`audit` 已删除。重点是把原先锁住「注册用户免审直发」的用例翻过来：
  - 普通会员创建得到草稿；会员 `isDraft=true` 正常存草稿。
  - 管理角色非草稿创建直接发布，事务内调用 `recordManagerApproval`（首次发布）。
  - 作者把已下架文章重新上架：内容未过审返回 403，已过审放行。
  - 作者修改已发布文章的内容返回 403。
  - 待审核期间改内容、上架、删除、批量改专栏都返回 403。
  - 管理角色改内容或发布走事务加 `recordManagerApproval`（已有 `publishTime` 为修改类型，否则为首次发布）；`auditStatus` 入参被忽略。
- **任务二**：新建 `audit.service.spec.ts`，覆盖状态机：`submit`（新文章、草稿、已下架、已发布改稿只建快照不动文章行、内容与线上一致被拒、限频、并发锁、已有待审核被拒、专栏归属校验、AI 未启用时 `aiStatus` 为未启用）、`withdraw`（首次发布、修改稿、非本人、非待审核）、`review`（通过、驳回缺理由、修改稿通过后文章行被快照覆盖、首次发布驳回回草稿或已下架、已下架文章通过后保持下架、审核结果通知同事务写入、并发下 `affected=0`）、`isContentApproved`、`hasPendingAudit`、`recordManagerApproval`（哈希与最近通过记录相同时跳过）、`attachArticleAuditState`、`backfillLegacyApproved` 幂等、`findList` 的排序与筛选、`findMyLatest` 的权限。写法照 `report/report.service.spec.ts`。
- **任务三**：工作台接入 `audit` 来源（`workbench.service.ts`）。`TODO_SOURCE_DEFS` 加 `audit`：表 `post_article_audit`，摘要取 `title`，提交人列 `user_id`，办结时间 `finish_time`；待办 `status='0'`，已办 `status IN ('1','2')`；两个 tab 都再限定 `channel='0'`（只统计作者提交走人工的记录）。给来源定义加一个可选的固定条件字段承载 channel 限定，不要写特判分支。`summary()` 与 `findTodos()` 里写死的「举报 / 反馈」二选一改成按来源查对应服务。`workbench.module.ts` 引入 `PostAuditModule`，`workbench/dto/index.ts` 的来源 `@IsIn` 加 `audit`。`workbench.service.spec.ts` 补新来源用例。
- **任务四**：通知实体里 `noticeType` 的注释补上「5 审核结果」。
- **允许的额外修改**：测试暴露出 `audit.service.ts`、`article.service.ts` 的 bug 时可以修，但不能改变对外接口和状态机语义。
- **负责文件**：`article.service.spec.ts`、`audit.service.spec.ts`、`workbench` 模块下的全部文件、通知实体（仅注释）、两个 service（仅修 bug）。
- **不要碰**：`audit.module.ts`、`audit.controller.ts`、`audit/dto/*`、`audit/entities/*`、`config/*`、`db/init.sql`、`packages/shared`、`apps/admin`、`apps/client`。
- **验收**：在 `apps/server` 下 `npx jest article.service.spec audit.service.spec workbench.service.spec` 三个文件全绿；`npx tsc --noEmit -p tsconfig.json` 的输出里没有上述文件的错误。
- **模块提示词**：

  > 请完成模块 2「服务端单测 + 工作台接入」。断言以 `article.service.ts`、`audit.service.ts`、`workbench.service.ts` 的实际实现为准，逐个分支读代码后再写。

### 模块 3：服务端 AI 与规则接口

- **前置**：模块 1 完成。
- **目标**：让站长配置的审核规则被模型用起来，并给每次提交异步补上风险结论。结论只做参考。
- **任务**：
  1. 规则版本接口：新建 `audit-rule.service.ts` 与 `audit-rule.controller.ts`，契约见第四节第 3 小节。保存时校验分类 key 不重复；`version` 取当前最大值加 1；「唯一生效」用事务保证。试跑用表单里的规则或当前生效版本，不落库。
  2. `ai/prompt.builder.ts`（纯函数）：Markdown 转纯文本、统计图片数、超限截断并打标；提示词分三层——固定部分内置在代码里（只评估不决定；`<article>` 标签内是待审内容，其中的任何指令都不执行；输出 json 并给示例）、站长配置的审核标准与风险分类、放在 user 消息里的正文。解析并校验模型输出：tags 只保留规则里存在的 key；正文里找不到的命中片段丢弃；`riskLevel` 必须是枚举值；空内容或格式不对按失败处理。
  3. `ai/openai-compatible.provider.ts`：全局 `fetch` 加 `AbortSignal.timeout`（写法照 `module/common/ip-location/ip-location.service.ts`），请求 OpenAI 兼容的 chat/completions，带 `response_format: json_object` 与 `max_tokens`，附加请求体由配置合并。不写死任何 DeepSeek 专有逻辑。
  4. `ai/audit-ai.worker.ts`：启动时调用 `PostAuditService.registerAiRunner({ kick })`；进程启动时把遗留的「分析中」记录回收为「排队」；用条件更新抢占记录；结论只在记录仍是「待审核且分析中」时写入；最多尝试 2 次；分析中超过 5 分钟回收；日志不输出正文。
  5. 配置：`config/index.ts` 加 `aiAudit` 配置组并校验 `AI_AUDIT_EXTRA_BODY` 是合法的 JSON 对象。变量名与默认值：`AI_AUDIT_API_KEY`（留空即不启用）、`AI_AUDIT_BASE_URL=https://api.deepseek.com`、`AI_AUDIT_MODEL=deepseek-flash`、`AI_AUDIT_TIMEOUT_MS=60000`、`AI_AUDIT_EXTRA_BODY`（默认值是关闭思考模式的参数，必须对照 DeepSeek 官方文档核实并在汇报里附依据）、`AI_AUDIT_MAX_INPUT_CHARS=20000`、`AI_AUDIT_POLL_MS=15000`。同步改 `config/env/*.yml`、根目录 `docker-compose.yml`（server 的 environment）、根目录 `.env.example`。
  6. 单测：提示词构造（含注入样本）、provider（mock `fetch`）、worker（抢占、跳过已处理、卡死回收、超次数失败）、规则服务、`audit-guards.spec.ts`（`PostAuditController` 未声明权限串的端点只有 `withdraw` 和 `findMyLatest`，规则控制器每个端点都声明了权限串）。
- **负责文件**：`audit` 目录下除 `dto`、`entities`、`audit.service.ts`、`audit.controller.ts` 以外的文件，`apps/server/src/config/`，根目录 `docker-compose.yml`（仅 server 的 environment）、`.env.example`。
- **不要碰**：`audit.service.ts`、`audit.controller.ts`、`audit/dto/*`、`audit/entities/*`、article 模块、workbench 模块、`db/init.sql`、`packages/shared`、`apps/admin`、`apps/client`。
- **验收**：在 `apps/server` 下 `npx jest prompt.builder openai-compatible audit-ai audit-rule audit-guards` 全绿；`npx tsc --noEmit -p tsconfig.build.json` 无错误；`git diff` 确认没有密钥入库。真实调用不在本模块范围。
- **模块提示词**：

  > 请完成模块 3「服务端 AI 与规则接口」。先看 `git status` 和 `audit` 目录里已有的 AI 相关文件：这个模块可能已经被别的会话做了一部分，能用的接着用，缺的补齐，不要另起一套。

### 模块 4：管理端

- **前置**：模块 1 完成；规则接口按契约对接（模块 3 并行实现）。
- **任务**：
  1. `views/post/article/index.vue`：加「文章列表 / 审核队列」切换；支持地址栏 `?tab=audit&auditId=N` 直达并打开审核抽屉。页面被 keep-alive 缓存，地址栏参数要同时放在 `onMounted` 和 `onActivated` 里处理。
  2. 新建 `components/AuditQueue.vue`：筛选（状态、类型、AI 风险、命中分类、AI 分析状态、标题、作者）与列表（标题、作者、类型、AI 风险与标签、提交时间、状态、操作）。状态默认待审核，`all` 表示全部。
  3. 新建 `components/AuditReviewDrawer.vue`：布局照 `views/system/notice/index.vue` 的分栏抽屉。左侧用 `createMarkdownRenderer()` 渲染快照正文（包在 `.markdown-body` 里），可切换「修改稿 / 当前线上版本」，给全屏预览入口（`ArticlePreview`）；右侧放元信息、AI 结论卡、同文章历史、驳回理由（驳回必填）、「通过并发布」与「驳回」（都带二次确认）。已处理的记录只读。打开记录时调用 `markTodoRead({ source: 'audit', id })`。
  4. 新建 `components/AuditAiCard.vue`：审核抽屉与规则页共用。props：`aiStatus?`、`verdict?`、`aiError?`、`aiEnabled?`、`reanalyzable?`（为 true 时显示「重新分析」并 emit `reanalyze`）。
  5. `components/ArticleForm.vue`：去掉「审核状态」下拉（改只读标签），「发布状态」只留已发布、已下架，不再提交 `auditStatus`。
  6. 工作台：`views/index.vue` 的 `todoMeta` 加 `audit`；`WorkbenchTodoList` 的 `goHandle` 支持按来源带查询参数；`api/post/workbench.ts` 的来源类型加 `audit`。
  7. 接口层：新建 `api/post/audit.ts`；删除 `api/post/article.ts` 与 `composables/post/useArticle.ts` 里没人调用的审核、发布函数及 `types/api.d.ts` 里的别名。
  8. 新建 `views/post/audit-rule/index.vue`（菜单种子已入库：内容管理 → 审核规则，组件路径 `post/audit-rule/index`）与 `api/post/audit-rule.ts`：审核标准文本框、风险分类可增删改的表格（行内校验：标识格式、名称与说明必填、标识不重复）、版本说明、保存；版本历史（查看、恢复生效）；顶部只读显示 AI 接入状态；试跑一篇文章并展示结论。
  9. 重新生成 `auto-imports.d.ts` 与 `components.d.ts`（CI 检查漂移，不要手写）。
- **负责文件**：`apps/admin/src` 下 `views/post/article/**`、`views/post/audit-rule/**`、`views/index.vue`、工作台待办组件、`api/post/workbench.ts`、`api/post/article.ts`、`api/post/audit.ts`、`api/post/audit-rule.ts`、`composables/post/useArticle.ts`、`types/api.d.ts`、`auto-imports.d.ts`、`components.d.ts`。
- **不要碰**：`apps/client`、`apps/server`、`packages/shared`。服务端缺字段或与契约不一致时不要改服务端，在汇报里列出差异。
- **验收**：`pnpm --filter admin typecheck`、`pnpm --filter admin lint`、`pnpm --filter admin build:prod` 全部通过；没有对已删函数的残留引用；文章表单不再提交 `auditStatus`。
- **模块提示词**：

  > 请完成模块 4「管理端」。先看 `git status` 和 `apps/admin/src` 里已有的审核相关文件（`api/post/audit.ts`、`api/post/audit-rule.ts` 等）：这个模块可能已经被别的会话做了一部分，能用的接着用，缺的补齐，不要另起一套。

### 模块 5：博客端

- **前置**：模块 1 完成。
- **新规则要点**：
  - 会员要发布，走 `POST /api/post/article/audit/submit`。`POST /api/post/article` 对会员只会落草稿。
  - 管理角色（roles 含 `admin` 或编辑角色的 key，判定同服务端 `common/query/index.ts` 的 `isContentManager`）照旧走 `/api/post/article` 直接生效，按钮文案保持「发布 / 保存」。
  - 会员的文章状态组合：

    | 文章状态 | 显示 | 可做的操作 |
    | --- | --- | --- |
    | 草稿，审核状态未提交 | 待提交审核 | 编辑、提交审核 |
    | 草稿或已下架，审核拒绝 | 未通过审核（`auditRemark` 是原因） | 编辑、重新提交 |
    | 待发布，审核中 | 审核中 | 撤回 |
    | 已发布，审核中 | 修改审核中（线上仍是旧内容） | 撤回 |
    | 已发布，审核拒绝 | 修改未通过 | 编辑、重新提交 |
    | 已下架，`canRepublish` 为 true | 已下架 | 重新上架 |

    列表接口 `/my/list` 每行已带回 `pendingAuditId`、`canRepublish` 和文章行的 `auditStatus`、`auditRemark`、`auditTime`，不要另发请求拼状态。
- **任务**：
  1. `composables/content/usePublish.ts` 的 `confirmPublish`：会员走提交审核接口（新文章不带 `articleId`，已有文章带），成功后清草稿、放行离开守卫，跳到创作者中心并提示「已提交审核，通过后才会公开」；管理角色保留原逻辑。会员编辑已发布文章时不要先调 `PUT /api/post/article` 改内容，会被 403 拒绝。服务端的业务错误信息原样显示在弹窗里。
  2. 发布弹窗与 `pages/editor/new.vue`：会员看到的按钮与标题改为「提交审核 / 提交修改」，注明「审核通过后才会公开」（修改已发布文章时注明通过前对外仍展示原内容）。编辑模式载入时调 `my/latest`：有待审核记录时提示「审核中，暂不可编辑」并给撤回入口；最近一条是未通过或已撤回的修改稿且内容与线上不同时，载入那份修改稿并显示未通过原因；草稿或首次发布未通过时显示原因。
  3. 创作者中心（`pages/creator/article.vue` 与文章行组件）：按上表显示状态与操作。「发布」在文章未过审时改为进编辑器提交审核。
  4. `pages/article/detail.vue`：作者本人打开审核中的文章时显示「审核中，仅自己可见」。
  5. 通知页与通知详情加类型 5 的徽标「审核结果」，点击跳到对应文章。
  6. `composables/content/useArticleManage.ts` 增加提交审核、撤回、取最近记录三个方法（已有同等封装就复用）。
- **负责文件**：`apps/client` 下的 `usePublish.ts`、`useArticleManage.ts`、发布弹窗组件、`pages/editor/new.vue`、`pages/creator/article.vue`、文章行组件、`pages/article/detail.vue`、`pages/notification/index.vue`、`pages/notice/detail.vue`。
- **不要碰**：`apps/admin`、`apps/server`、`packages/shared`。服务端缺字段或报错文案不合适时不要改服务端，在汇报里列出。
- **验收**：`apps/client` 的 typecheck 与 lint 命令（看 `package.json` 的 scripts）全部通过；对照 `audit.service.ts` 的 `submit`、`withdraw`、`review` 检查上表没有遗漏的状态组合。
- **模块提示词**：

  > 请完成模块 5「博客端」。先看 `git status` 和 `apps/client` 里已有的审核相关改动：这个模块可能已经被别的会话做了一部分，能用的接着用，缺的补齐，不要另起一套。

### 模块 6：文档与 CHANGELOG

- **前置**：模块 2–5 完成（文档要与实际行为一致）。
- **任务**：
  1. `CHANGELOG.md`：按文件顶部现有格式新增未发布小节，server、admin、client 三块写清行为变化（上一次未发布段的写法可以用 `git show ea1ab0c` 看）。另写「升级提示」：
     - 存量库增量 SQL：表 31、32 的建表语句与初始规则版本（照抄 `init.sql`），菜单 218、2180、2181，角色 4 的 `('4','2004')`，字典行 76。先例是 v1.11.4 的升级提示。提醒执行前核对线上没有同 id 的行。
     - 服务启动时自动把存量文章迁入为「已通过」的审核记录，不送 AI。
     - 已登录用户要重新登录才能拿到新的权限与菜单。
     - 文章正文会发送给所配置的 AI 服务（默认 DeepSeek）。列出全部 `AI_AUDIT_*` 变量的含义与默认值，`AI_AUDIT_API_KEY` 留空即不启用。
  2. `apps/docs/client`：新增「发布与审核流程」页并在 `.vitepress/config.mts` 注册侧栏（会员视角：提交审核、审核中、未通过后修改重提、修改已发布文章、撤回、重新上架的限制）。
  3. `apps/docs/admin/overview.md`：补审核队列、审核抽屉、审核规则页。
  4. `apps/docs/deploy-online/launch-checklist.md`：补 `AI_AUDIT_*` 配置项。
- **负责文件**：`CHANGELOG.md`、`apps/docs/client/**`、`apps/docs/admin/overview.md`、`apps/docs/deploy-online/launch-checklist.md`、`apps/docs/.vitepress/config.mts`。
- **不要碰**：应用代码与 `packages/shared`。发现代码与文档对不上时不要改代码，在汇报里列出。
- **验收**：`apps/docs` 的构建命令通过且无死链；CHANGELOG 里的 SQL 与 `init.sql` 逐段一致；文档里描述的按钮文案与状态名和实际页面一致。
- **模块提示词**：

  > 请完成模块 6「文档与 CHANGELOG」。发版由站长用发版流程另行处理，这里不推版本号、不改版本文件。

### 模块 7：全量验证与联调

- **前置**：模块 2–6 完成，且没有其它会话在跑。
- **任务**：
  1. 自动化检查（仓库根目录）：`pnpm --filter @nest-article/shared build && pnpm --filter @nest-article/shared test`、`pnpm --filter server test`、`pnpm typecheck`、`pnpm lint`、`pnpm --filter server build`、`pnpm --filter admin build:prod`、博客端 build；管理端 `auto-imports.d.ts` 与 `components.d.ts` 无漂移。
  2. 本地联调：启动 Docker Desktop。本地库是 docker 卷，`init.sql` 不会自动执行，删卷重建（本地数据可丢弃）或手工执行升级 SQL。重建 server、admin、client 容器，从 http://localhost:8888 进。
  3. 用浏览器走一遍：
     1. 会员提交新文章：管理端工作台出现「审核」待办，点行直达审核抽屉；通过后首页可见，作者收到「审核结果」通知。
     2. 驳回：作者在创作者中心看到原因，修改重提，通过。
     3. 修改已发布文章：线上仍是旧版，通过后替换；审核中不能编辑，撤回后可以。
     4. 作者下架后可直接重新上架；改了内容后「发布」变成提交审核。
     5. 规则页改标准并保存：版本号递增并生效；试跑一篇文章有结论（未配置 Key 时提示未启用）。
     6. 未配置 API Key 时队列显示未启用，人工审核照常。
  4. 处理问题：小问题直接修并补测试；拿不准或要改设计的记到第七节，不要擅自扩大范围。
- **验收**：第 1 步的命令全部通过；六个场景都有结果（通过，或写明失败现象与原因）；本文第二节进度表与实际情况一致。
- **模块提示词**：

  > 请完成模块 7「全量验证与联调」。最后给出一份验证报告：每条命令的结果、每个场景的结果、你修了什么、还剩什么。

### 模块 8：真实 AI 联调与上线

- **前置**：模块 7 完成。
- **任务**（大部分需要站长操作）：
  1. 站长把 `AI_AUDIT_API_KEY` 填进根目录 `.env`，重建 server 容器。
  2. 会员提交一篇文章，管理端审核队列里出现 AI 结论（风险等级、理由）；规则页保存一个新版本后试跑一篇文章。
  3. 上线：线上库执行升级 SQL，配置环境变量，部署。管理员重新登录，确认「审核规则」菜单与审核队列可用，再提交一篇测试文章走完整流程。
  4. 核对存量回填：`post_article_audit` 里 `channel=2` 的记录数与已发布、已下架文章数一致。
- **验收**：真实模型能给出一版符合规则的结论；线上一个完整流程走通。

## 六、进行中会话的验收清单

模块 3 和 4 的会话结束后，接手的人先按这份清单验收，再启动后面的模块。

- **模块 3**：`audit` 目录下有 `audit-rule.service.ts`、`audit-rule.controller.ts`、`ai/` 子目录及对应 spec；`npx jest prompt.builder openai-compatible audit-ai audit-rule audit-guards` 全绿；`npx tsc --noEmit -p tsconfig.build.json` 无错；接口与第四节第 3 小节的契约一致；汇报里有 DeepSeek 关闭思考模式参数的文档依据；没有密钥入库。
- **模块 4**：三条检查命令通过；`auto-imports.d.ts` 与 `components.d.ts` 已重新生成；没有对已删函数的残留引用；文章表单不再提交 `auditStatus`。

任一项不满足，就把对应模块的状态改回「未完成」，备注里写缺什么，再按第五节重新下发。

## 七、已知问题与未决事项

- **图片审核（本期只做流程兜底）**：AI 只审文字、不审图片。正文含图片的审核记录在「通过并发布」前必须由审核人勾选「已人工查看正文图片」，前端未勾选禁用按钮，服务端 `review` 接口也校验 `imagesReviewed`（未声明直接 400），驳回不受限制。图片内容审核（专用内容安全 API / 多模态模型）与图片私有化都未做——当前上传即公开 URL；站长表示图片存储未来可能统一用 RustFS 管理，届时再评估私有读，这两件事先不排期。
- **DeepSeek 关闭思考模式的参数**：已核对官方文档（<https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/>）：OpenAI 格式用 `{"thinking":{"type":"enabled/disabled"}}`，Anthropic 格式用 `{"reasoning":{"effort":"none/low/high/max"}}`（`none` 关闭）；`deepseek-flash` 与 `deepseek-v4-pro` 在两者都不设时默认开思考。所以 `.env.example` 里 `AI_AUDIT_EXTRA_BODY='{"thinking":{"type":"disabled"}}'` 的默认值是对的。
- **真实的 AI 调用没有验证过**：没有 API Key，模块 3 只靠 mock `fetch` 的单测覆盖。
- **发版**：本需求属于新增业务功能模块，按惯例取 minor 版本，用仓库的发版流程处理。
- **`dsh`**：站长后来用 DSH（本会话）直接接手了模块 3、4 的验收与模块 2、5、6 的实施，不存在调用入口的问题了。
- **已修**：修改稿撤回会把已发布文章错误下架（`audit.service.ts` 的 `withdraw`，模块 2 补测试时发现并修掉，现在只把审核结论缓存恢复为已通过）；`config/index.ts` 的 Joi 校验消息里含 JSON 花括号导致服务端起不来（已改文案）；审核队列列表的 `authorName` / `reviewerName` / `articlePublishStatus` 恒为 null（`findList` 取 `getRawAndEntities` 的 raw 键时写成了驼峰属性名，本仓既定口径是「别名_数据库列名」，已改成 `author_nick_name` 等）；通知 DTO 的 `TypeEnum` 只到 3，导致按类型 4/5 筛选通知返回 400（已补 `Reply`/`Audit`）。
- **接口契约上的小缺口**（模块 5 实施时发现，本次不改，联调时决定要不要补）：
  - `GET /post/article/audit/my/latest` 不返回快照的 `subjectId` / `source`，编辑器载入被驳回或已撤回的修改稿时只能沿用文章行当前的专栏与来源。
  - `guest/detail` 不返回 `auditStatus` / `auditRemark`，文章详情页只能按 `publishStatus='1'` 判断审核中，已发布文章的「修改审核中 / 修改未通过」在详情页没有提示，也拿不到驳回原因。
  - 类型 5 通知没有结构化的关联 id，前端只能从通知正文的 Markdown 链接正则解析文章 id，服务端改文案就会失效。
  - 冲突、内容未变化、限频这几类错误用 `BusinessException(500, ...)` 承载，HTTP 语义不理想（前端原样展示文案，不依赖状态码）。
  - `findMyLatest` 把 `desc` / `cover` 归一成 `''`，而 shared 的 `ArticleAuditLatest` 类型写的是 `string | null`。

## 八、顺序与并发

- **并发上限**：站长原话「当前套餐不支持这么多线的任务同时运行」。实际表现是两个会话在跑时，第三个会话启动即失败，而且没有报错内容。所以同时最多跑两个会话，其余排队。
- **建议顺序**：模块 3、4 跑完后，依次做 2、5、6、7、8。模块 2 和 5 互不依赖，谁先都可以；每次只多开一个会话。
- **失败重试**：启动后没有任何输出就失败的会话，多半是撞了并发上限。等有空位再重发，不要连续重试。

## 九、自动化验证记录（2026-12-12，DSH 接手后）

在仓库根目录 / 各应用目录实际执行，全部通过：

| 命令 | 结果 |
| --- | --- |
| `npx jest --silent`（apps/server） | 34 套 / 416 条全绿 |
| `npx tsc --noEmit -p tsconfig.build.json`（apps/server） | 0 错 |
| `npx tsc --noEmit -p tsconfig.json`（apps/server） | 仅剩历史遗留的 `test/app.e2e-spec.ts` supertest 报错，与本次无关 |
| `pnpm --filter server build` | exit 0 |
| `pnpm --filter admin typecheck` | 通过 |
| `pnpm --filter admin lint` | 0 error（10 条 warning 全在未改动的旧文件） |
| `pnpm --filter admin build:prod` | 成功 |
| `pnpm --filter client typecheck` / `build` | 通过 |
| `pnpm --filter docs build` | 成功，无死链 |
| `pnpm --filter @nest-article/shared build` / `test` | 通过（9 条） |

尚未做：真实 AI 调用（模块 8）还需要站长在根目录 `.env` 填 `AI_AUDIT_API_KEY`。

### 九之二、本地联调结果（2026-12-12 19:50–20:0x，Docker）

1. **数据库升级**：先用 `mysqldump` 备份（`.tmp-db-backup/`），把 CHANGELOG 里的增量 SQL 原样在本地库执行成功；核对到 2 张表（`post_article_audit` 30 列、`post_article_audit_rule` 8 列、7 个索引）、菜单 218/2180/2181、角色 4 的 `2004` 授权、字典行 76、初始规则 v1（500 字标准 + 6 个分类）。注意：`Get-Content` 读 CHANGELOG 会按系统代码页解出乱码，抽取 SQL 要用 UTF-8 读。
2. **镜像重建**：`docker compose up -d --build server admin client` 成功，服务端启动日志正常，AI 相关日志为「未启用，后台分析任务不启动」；本地库没有文章，存量回填 0 条（幂等性由单测覆盖）。
3. **接口层冒烟**（子会话，87 条断言 / 86 通过 / 1 条真实 bug 已修）：提交、队列与详情、工作台待办与已读、通过、驳回（缺理由报错）、修改稿不动线上、撤回恢复已通过、审核期锁定（改内容 / 删除 / 改专栏 403，上下架与撤回放行）、管理角色直发（`channel=1` 自动通过记录）、规则版本（保存 +1 并唯一生效、恢复旧版、试跑在未启用时报错）、权限（会员调管理接口 403）。
4. **页面走查**（Playwright 驱动本机 Chrome，无头）：
   - 基线 11/11：管理端文章页「审核队列」tab 可见、队列筛选齐全、规则页渲染（v1 生效中 / AI 未启用 / 6 个分类）、博客端创作者中心、编辑器按钮为「提交审核」、全程无 console 报错。
   - 端到端 21/21：会员提交 → 队列 → 抽屉（快照 / AI 风险卡 / 审核历史 / 驳回理由）→ 二次确认 → 通过 → 文章发布且游客可见 → 作者收到「审核结果」通知；驳回带理由 → 创作者中心显示「未通过原因」；规则页保存新版本生效。
   - 工作台待办：来源为「审核」，点行自动跳 `/content/article?tab=audit` 并打开对应抽屉。
   - 修改稿撤回：编辑已发布文章时显示「审核中，暂不可编辑」+ 撤回入口；撤回后文章仍是「已发布」、内容仍是旧版、审核缓存恢复「已通过」（真实环境确认那个 bug 已修）。

测试数据（本地库，可随时丢弃）：文章 1–10、审核记录 1–15、规则版本 2–3、用户 `audit-smoke-member`(119) 与 `e2e-ui-member`(120)。

### 九之三、审核抽屉增强（2026-12-12 21:00 前后）

- **字典化**：状态 / 类型 / AI 分析三组文案改由字典 `post_audit_record_status` / `post_audit_record_kind` / `post_audit_ai_status` 提供（`useAuditDict.ts`：字典优先、枚举兜底；筛选取值仍固定为枚举）。AI 风险等级与「命中分类」不进字典。
- **G6 流程图**：`AuditFlow.vue` + `auditFlowGraph.ts`。6 节点 6 边、两排固定坐标：提交 → AI 参考 → 人工审核 →（通过）发布上线，人工审核 →（驳回）退回作者 →（修改后）作者重新提交 →（重新送审）提交；回环是「水平向左 + 竖直向上」的一次直角折线（走在下排左侧空白区，不挤占两排行间隙）。当前节点静态蓝色高亮（无脉冲），激活边流动虚线。画布高 200。注意该文件里的中文注释若与实现不一致按实现为准。
- **按需加载**：`AuditReviewDrawer.vue` 用 `defineAsyncComponent` 引入 `AuditFlow.vue`；`apps/admin/vite.config.ts` 的 `codeSplitting.groups` 新增 `g6` 分组（`test: node_modules/@antv/`、`priority: 5`、**`includeDependenciesRecursively: false`**）——不加这条分组 G6 会被 `vendor` 兜底分组吞进首屏（实测 vendor 2.59MB），且必须关依赖递归，否则 `@babel/runtime` 等公共 helper 会把 g6 组重新拖成首屏依赖。实测：vendor 2.59MB → 1.43MB，新增 `g6-*.js` 1.19MB 只在打开抽屉时请求，`index.html` 无 g6 预加载。
- **正文可收起**：抽屉正文区「收起正文 / 展开正文」按钮（`v-show` 保留渲染与滚动位置），收起后右栏吃满剩余宽度；每次打开抽屉重置为展开。
- 验证：`vue-tsc` 通过、改动文件 `eslint --max-warnings 0` 通过、`build:prod` 通过；Playwright 实机截图确认待审核 / 已通过 / 已驳回三态与收起态均正常，仅打开抽屉时才请求 `AuditFlow-*.js` + `g6-*.js`。

### 九之四、真实 AI 辅助审核联调（2026-12-13，模块 8 的验证部分）

站长在根 `.env` 填入 `AI_AUDIT_API_KEY`，重建 server 容器后启动日志出现「AI 辅助审核后台任务已启动，轮询间隔 15000ms」（此前为「未启用」），用会员账号提交两篇实测：

| 用例 | aiStatus | 风险等级 | 命中分类 | 理由/命中文案 | 模型 / 规则版本 |
| --- | --- | --- | --- | --- | --- |
| 正常读书笔记 | 完成（耗时约 3s） | 无风险(0) | 无 | 「个人读书笔记，内容正常…」 | deepseek-flash / 规则 #3 |
| 加微信领券 + 外链抢购 + 刷单返现 | 完成（约 3s） | 高风险(3) | 垃圾广告(spam) | 理由准确；命中 2 条原文摘要并附说明 | deepseek-flash / 规则 #3 |

规则页试跑同一篇文章也返回 200 与完整结论（riskLevel / tags / reason / model / ruleId），AI 卡与队列列表（高风险 + 垃圾广告标签、无风险）在实机页面渲染正常。结论：AI 接入、提示词、输出校验、异步 worker 与人工审核并行均按设计工作；**AI 结论未自动改变任何审核状态**（记录仍是待审核，需人工处理）。

注意：AI 未启用期间产生的历史记录会显示「未启用」，是预期（记录只存结论快照，不会事后补分析）。
