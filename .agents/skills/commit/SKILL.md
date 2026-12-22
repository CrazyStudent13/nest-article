---
name: commit
description: >-
  nest-article 提交信息规范与提交流程。首行 `<type>(<scope>): <主题>` 为干净短句（禁止破折号，release/merge 同样），
  正文空一行后用 `- ` 一条一条分条；含 type/scope 白名单、长度与措辞约束、只暂存本次相关文件、禁止 AI 署名。
  Use whenever the user says 提交 / 提交一下 / 提交代码 / commit / git commit / 帮我提交 / 提交这些改动，哪怕只是随口一句「提交一下」——
  提交前必须按本 skill 组织 message 并通过 `.githooks/commit-msg` 校验，不得临时发挥。
---

# nest-article 提交规范

目标：git 历史只看首行就知道「**什么类型、哪一端、做了什么**」。**所有提交（含 release / merge）首行都是一行干净短句，禁止破折号；详细说明放空行后的正文，用 `- ` 一条一条列出。** 不同 AI / 不同人风格一致。

## 1. 格式（强制）

```
<type>(<scope>): <中文主题>

- 说明一
- 说明二
```

示例：

```
fix(server): 定时发布时间强制携带时区

- 提交审核与过审后改时间的 DTO 要求带 Z 或 ±HH:mm 后缀，避免无时区值。
- 拒绝会被服务器按本地 / UTC 解释、与用户选择相差数小时的时间。
```

### 首行

- `<type>`、`<scope>` 一律小写；半角冒号 + **一个空格**；首行末**不加句号**。
- **type 只能从下表选最贴切的一个**（不要自造 `update` / `change` / `hotfix` 等）：

| type | 用于 |
|---|---|
| `feat` | 新增用户可感知的功能 / 接口 / 能力 |
| `fix` | 修复缺陷（含安全、正确性、兼容性修复） |
| `refactor` | 重构，行为不变 |
| `perf` | 性能优化 |
| `style` | 纯样式 / 代码格式，不改行为 |
| `docs` | 只改文档 / 注释 / CHANGELOG / docs 站 |
| `test` | 只改测试 |
| `chore` | 构建、依赖、脚本、配置、skill 等工程杂项 |
| `revert` | 回滚提交（也可用 git 默认的 `Revert "..."`） |

- **scope 必须是以下清单之一**（应用 / 包 / 子系统级），**必须写**：
  `server` `admin` `client` `docs` `shared` `utils` `markdown` `editor` `ui` `skill` `deploy` `ci` `deps` `repo`
  - 只改一个端选对应端；跨端改动选主要受影响端，纯仓库级选 `repo`，依赖升级用 `deps`，CI/工作流用 `ci`，规范/skill/脚本用 `skill`。
  - **禁止自造或复合 scope**（`client/admin`、`server/admin/seed`、`naming`、`article` 之类都不要再出现；按目录归属改写成对应的端）。
- **主题**：
  - 中文书写；代码标识符 / 技术名词保留原样（如 `v-model:open`、`__dirname`）。
  - 说清「做了什么 + 对象 / 结果」，直接动宾结构；**禁止**只写「优化」「更新」「调整」「修改」「修复问题」「update」「fix bug」「wip」这类空话。
  - **整行 ≤ 72 个字符**（含 type 前缀），推荐 ≤ 60；放不下就把细节移到正文。
  - **禁止破折号**：首行任何位置都不得出现 `—` / `——`（U+2014、U+2015）来追加副标题、解释或枚举；**release / merge 同样禁止**。也不要写 `+`、`/` 把多个不相关改动串成清单，不要写文件列表。
  - 一个提交只讲一个主改动。
  - 禁止 emoji、禁止句末标点（`。` `，` `；` `!` `?` 等）、禁止 `WIP` / `tmp`。

### 正文

- 与首行之间**必须空一行**。
- 需要写说明时，**正文用 Markdown 无序列表，一条一行、每条只说一件事**（每行以 `- ` 开头；也允许 `1. ` 编号列表）；续行缩进两个空格。**不要把全部说明挤成一大段**。
- 每条写清一个点即可：为什么改 / 关键做法 / 行为或升级影响；有数据库变更、破坏性影响、升级注意时必须写。
- 纯机械小改动（错别字、纯格式、单行配置）可省略正文；其余都应带正文。
- 不要把 CHANGELOG 整段搬进正文；不写「本次由 AI 生成 / 协助」之类过程话。
- **禁止** `Co-Authored-By:`、`Generated with ...`、🤖 等 AI 署名 / 工具署名（用户明确要求除外）；也不要加 `Signed-off-by` 之类 trailer。

## 2. 提交流程（每次照做）

1. **先看状态**：`git status --short` 与 `git diff --cached --name-only`；确认暂存区里没有别人的改动或无关文件（AI 并行会话尤其注意）。只 `git add` 本次相关路径，**不要 `git add -A` / `git add .` 扫入未确认文件**。
2. **核对不提交的东西**：`.env`、`apps/server/src/config/env/dev.yml` 等真实凭据、`logs/`、`dist/`、`.nuxt/`、上传文件等一律不提交（已在 .gitignore 的别强行 add）。
3. **一个提交一件事**：多个独立目的拆成多个提交；每个提交前跑过相关检查（或如实告知未跑）。
4. **用 `-m` 写两段**（首行一个 `-m`，正文一个 `-m`，Git 自动空行分隔）；正文多条用换行分隔（PowerShell 双引号内用 `` `n ``，或改用 `git commit -F <message-file>`）：

   ```powershell
   git commit -m "fix(server): 定时发布时间强制携带时区" -m "- 提交审核与过审后改时间的 DTO 要求带 Z 或 ±HH:mm 后缀。`n- 拒绝会被按本地 / UTC 解释的无时区值。"
   ```

   不要用 `git commit -am` 一把梭（会扫入未确认的已跟踪改动），不要把 message 留给编辑器临时想。
5. **hook 校验**：仓库已配 `.githooks/commit-msg`，会调用 `scripts/check-commit-msg.mjs` 自动检查（包括破折号、首行长度、正文分条）；不合规会被拒绝并给出原因，按提示改 message 重新提交即可。新 clone 如没生效：执行 `git config core.hooksPath .githooks`（根 `pnpm install` 的 `prepare` 也会自动设置）。
6. **不越权**：用户只说「提交」就不 push、不打 tag、不改已有提交历史（amend/rebase 仅用户要求时做）；推送需另行确认，发版推送按 release skill。

## 3. 快速对照

好（首行干净短句，说明分条放正文）：

- `fix(server): 定时发布时间强制携带时区`
- `feat(client): 定时发布时间改用站内日历选择器`
- `refactor(admin): 收口定时审核通过阶段判断`
- `chore(repo): 收口本地开发入口并新增 local-dev skill`
- `chore(skill): 新增 commit skill 统一提交信息规范`

差：

- `update code` / `修改一下` / `fix bug` / `修复了一些问题。`（笼统、无 scope、带句号）
- `feat(article): 文章定时发布（先审后时）——首发文章提交审核可选 8 小时后至 7 天内定时`（自造 scope + 破折号追加解释 + 超长；应改成短主题如 `feat(server): 支持文章定时发布`，细节分条放正文）
- `feat(client/admin/server): 一堆改动`（复合 scope + 多改动）
- `fix(client): 🎉 修复定时发布弹窗打不开的问题。`（emoji + 句末标点 + 口语）
- 正文写成一大段密集长文（应拆成 `- ` 一条一条）
- 带 `Co-Authored-By: Claude ...` 或「Generated with ...」的 AI 署名

## 4. 特殊提交（同样短首行、同样禁破折号）

- **发版提交**：首行只写 `release: vX.Y.Z（YYYY-MM-DD）`（不加说明、不加破折号、≤ 72 字符）。正文用 `- ` 分条列出：版本号全仓对齐（9 包 A→B）、CHANGELOG 收录主题、docs 发布记录页与侧栏时间线同步等。只在 release skill 的发版流程里用，细节见 `.agents/skills/release/SKILL.md`。
- **合并提交**：首行 `merge: <source> → <target>`（可带极短版本标识，如 `merge: dev → master 发布 vX.Y.Z`），不得带破折号、≤ 72 字符；详细说明同样分条写正文。git 默认生成的 `Merge branch ...` 放行。
- **默认 revert**：`Revert "..."` / `Reapply "..."` 放行。
- 旧历史提交里的破折号长格式不再使用，也**不追溯改写历史**。校验脚本对应实现见 `scripts/check-commit-msg.mjs`。
