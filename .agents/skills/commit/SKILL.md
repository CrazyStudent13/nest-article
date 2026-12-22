---
name: commit
description: >-
  nest-article 提交信息规范。首行 `<type>(<scope>): <主题>` 为干净短句（禁止破折号，release/merge 同样），
  空一行后正文用 `- ` 一条一条分条；含 type/scope 白名单、长度与措辞约束、暂存与提交边界。
  Use whenever the user says 提交 / 提交一下 / 提交代码 / commit / git commit / 帮我提交 / 提交这些改动。
---

# nest-article 提交规范

目标：首行一眼看清「什么类型、哪一端、做了什么」；说明分条放正文。`.githooks/commit-msg` 会调用 `scripts/check-commit-msg.mjs` 自动校验。

## 格式（强制）

```
<type>(<scope>): <主题>

- 说明一
- 说明二
```

示例：

```
fix(server): 定时发布时间强制携带时区

- 提交审核与过审后改时间的 DTO 要求带 Z 或 ±HH:mm 后缀。
- 拒绝会被按本地 / UTC 解释的无时区值。
```

- 首行小写 type / scope，半角冒号 + 一个空格；**≤72 字符**（含前缀），无句末标点、无 emoji、无破折号 `—` / `——`（U+2014 / U+2015，release / merge 同）。
- **type**：`feat` 新功能 / `fix` 修复 / `refactor` 重构（行为不变）/ `perf` 性能 / `style` 纯样式 / `docs` 文档 / `test` 测试 / `chore` 工程杂项 / `revert` 回滚；不要自造。
- **scope 必填**，只能是：`server` `admin` `client` `docs` `shared` `utils` `markdown` `editor` `ui` `skill` `deploy` `ci` `deps` `repo`。跨端选主要端或 `repo`，依赖 `deps`，规范/skill `skill`，CI `ci`；禁止复合或自造 scope。
- 主题用中文动宾结构，说清对象 / 结果；禁止「优化」「更新」「修复问题」「update」等空话；一个提交只讲一个主改动，不用 `+` / `/` 串事项，不贴文件列表。
- 正文与首行**空一行**；说明用 `- `（或 `1. `）逐条一行、每条只说一件事，续行缩进两个空格，**不要挤成一大段**。纯机械小改动可省正文；有数据库 / 破坏性 / 升级影响必须写。
- 禁止 `Co-Authored-By:`、`Generated with ...`、`Signed-off-by:`、🤖 等 AI 或工具署名。

## 提交流程

1. `git status --short` + `git diff --cached --name-only` 核对，只 `git add` 本次相关路径；不要 `git add -A` / `git add .`。
2. 不提交 `.env`、`apps/server/src/config/env/dev.yml` 等凭据、`logs/`、`dist/`、`.nuxt/`、上传文件。
3. 独立目的拆成多个提交；每个提交前跑过相关检查（或如实说明未跑）。
4. `git commit -m "subject" -m "- 说明一`n- 说明二"`（PowerShell 用 `` `n `` 换行，或 `git commit -F <message-file>`）；不要 `git commit -am`。
5. hook 校验失败按提示改 message；新 clone 未生效时执行 `git config core.hooksPath .githooks`（根 `pnpm install` 的 `prepare` 会自动设置）。
6. 用户只说「提交」就不 push、不打 tag、不改已有历史；推送需另行确认。

## 特例

- **发版**：首行只写 `release: vX.Y.Z（YYYY-MM-DD）`；正文分条列版本号全仓对齐（9 包 A→B）、CHANGELOG 收录主题、docs 发布记录同步。仅在 release skill 流程里用。
- **合并**：`merge: <source> → <target>`（可带 `发布 vX.Y.Z`），≤72 字符、禁破折号；详细说明分条放正文。git 默认 `Merge branch ...` 放行。
- git 默认 `Revert "..."` / `Reapply "..."` 放行；旧历史里的破折号长格式不追溯改写。
