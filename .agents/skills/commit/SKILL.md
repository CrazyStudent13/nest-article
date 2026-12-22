---
name: commit
description: nest-article 提交信息规范与提交流程——Conventional Commits 中文格式 `<type>(<scope>): <主题>` + 空行中文正文、type/scope 白名单、首行长度与措辞约束、只暂存本次相关文件、禁止 AI 署名；`release:`/`merge:` 走专用格式。Use whenever the user says 提交 / 提交一下 / 提交代码 / commit / git commit / 帮我提交 / 提交这些改动，哪怕只是随口一句「提交一下」——提交前必须按本 skill 组织 message 并通过 `.githooks/commit-msg` 校验，不得临时发挥。
---

# nest-article 提交规范

目标：git 历史只看首行就知道「**什么类型、哪一端、做了什么**」，不同 AI / 不同人提交出来的风格一致。发版与合并是例外，见第 4 节。

## 1. 格式（强制）

```
<type>(<scope>): <中文主题>

<中文说明正文>
```

真实示例（既有历史提交）：

```
fix(server): 定时发布时间强制携带时区

提交审核与过审后改时间的 DTO 在 ISO 日期校验之外要求 Z 或 ±HH:mm 后缀，拒绝会被服务器按本地 / UTC 解释、与用户选择相差数小时的无时区值。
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
  - **一个提交只讲一个主改动**；不要用 `+`、`/`、`——` 把多个不相关改动漫游式串成清单，也不要写文件列表。
  - 禁止 emoji、禁止句末标点（`。` `，` `；` `!` `?` 等）、禁止 `WIP` / `tmp`。

### 正文

- 与首行之间**必须空一行**；多段之间也空一行。
- 除纯机械小改动（错别字、纯格式、单行配置）外**都应写正文**：1–3 句中文，说明「为什么改 / 关键做法 / 行为或升级影响」。
- 有数据库变更、破坏性影响、升级注意时必须写在正文里（发版时再汇总进 CHANGELOG）。
- 不要把 CHANGELOG 整段搬进正文；不写「本次由 AI 生成 / 协助」之类过程话。
- **禁止** `Co-Authored-By:`、`Generated with ...`、🤖 等 AI 署名 / 工具署名（用户明确要求除外）；也不要加 `Signed-off-by` 之类 trailer。

## 2. 提交流程（每次照做）

1. **先看状态**：`git status --short` 与 `git diff --cached --name-only`；确认暂存区里没有别人的改动或无关文件（AI 并行会话尤其注意）。只 `git add` 本次相关路径，**不要 `git add -A` / `git add .` 扫入未确认文件**。
2. **核对不提交的东西**：`.env`、`apps/server/src/config/env/dev.yml` 等真实凭据、`logs/`、`dist/`、`.nuxt/`、上传文件等一律不提交（已在 .gitignore 的别强行 add）。
3. **一个提交一件事**：多个独立目的拆成多个提交；每个提交前跑过相关检查（或如实告知未跑）。
4. **用 `-m` 写两段**（首行一个 `-m`，正文一个 `-m`，Git 自动空行分隔）：

   ```powershell
   git commit -m "fix(server): 定时发布时间强制携带时区" -m "提交审核与过审后改时间的 DTO 要求带时区……"
   ```

   不要用 `git commit -am` 一把梭（会扫入未确认的已跟踪改动），不要把 message 留给编辑器临时想。
5. **hook 校验**：仓库已配 `.githooks/commit-msg`，会调用 `scripts/check-commit-msg.mjs` 自动检查；不合规会被拒绝并给出原因，按提示改 message 重新提交即可。新 clone 如没生效：执行 `git config core.hooksPath .githooks`（根 `pnpm install` 的 `prepare` 也会自动设置）。
6. **不越权**：用户只说「提交」就不 push、不打 tag、不改已有提交历史（amend/rebase 仅用户要求时做）；推送需另行确认，发版推送按 release skill。

## 3. 快速对照

好：

- `fix(server): 定时发布时间强制携带时区`
- `feat(client): 定时发布时间改用站内日历选择器`
- `refactor(admin): 收口定时审核通过阶段判断`
- `chore(repo): 收口本地开发入口并新增 local-dev skill`
- `chore(skill): 新增 commit skill 统一提交信息规范`

差：

- `update code` / `修改一下` / `fix bug` / `修复了一些问题。`（笼统、无 scope、带句号）
- `feat(client/admin/server): 一堆改动`（复合 scope + 多改动）
- `fix(client): 🎉 修复定时发布弹窗打不开的问题。`（emoji + 句末标点 + 口语）
- 带 `Co-Authored-By: Claude ...` 或「Generated with ...」的 AI 署名

## 4. 特殊提交（不受普通 `type(scope)` 规则约束）

- **发版提交**：`release: vX.Y.Z（YYYY-MM-DD）——<一句话主题>`，只在 release skill 的发版流程里用，不受 72 字符限制；细节见 `.agents/skills/release/SKILL.md`。
- **合并提交**：`merge: <source> → <target>（<一句话说明>）`；git 默认生成的 `Merge branch ...` 也放行。
- **默认 revert**：`Revert "..."` / `Reapply "..."` 放行。
- 除上述外，普通提交一律走第 1 节的 `<type>(<scope>): <主题>` 规则；校验脚本对应实现见 `scripts/check-commit-msg.mjs`。
