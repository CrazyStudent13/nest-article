---
name: release
description: nest-article 项目发版流程——版本号决策与全仓对齐、CHANGELOG 未发布段转正、docs 发布记录同步、推送前本地 Docker 构建、dev 合 master（--no-ff）+ annotated tag + 三线推送。Use whenever the user says 发版 / 发布 / 出个版本 / 推版本号 / 打 tag / 合并到 master 发布 / release，哪怕只是随口一句「发个版本吧」——本仓发版是多步约定流程，必须走本 skill 而不是临时现想。
---

# nest-article 发版流程

按以下顺序执行。**构建验证必须在推送之前完成**；推送后才发现的问题走下一个 patch 修复，不改写已推送的 tag / master。

## 0. 前置核查（任一不满足先停下问用户）

1. 工作树干净（`git status --short` 为空），当前在 `dev` 且与 `origin/dev` 同步。
2. CHANGELOG.md 有非空「未发布（dev 分支，随下版本发布）」段；为空但用户明确要发且改动已知 → 先把改动补进未发布段。
3. 门禁绿：`pnpm --filter server test` + `pnpm lint` + `pnpm typecheck` + `pnpm --filter admin build:prod`。任一红先修再发。

## 1. 版本号

| 变更性质 | 版本 |
|---|---|
| 纯修复 / 安全 / 打磨 / 重构 / 工程化，无新功能 | patch |
| 新功能 / 新模块 | minor |
| 破坏性（目前未发生） | major，先问用户 |

拿不准时列出理由问用户，不自行定级。**版本号全仓对齐恰好 9 处**：根 `package.json`、`apps/admin`、`apps/client`、`apps/server`、`packages/shared`、`packages/utils`、`packages/markdown`、`packages/editor`、`packages/ui`。豁免：`packages/eslint-config`（独立 0.1.0）、`apps/docs`（无 version）；`pnpm-lock.yaml` 不动（workspace 依赖走 `workspace:*`）。

## 2. CHANGELOG 转正

- 段标题改 `## vX.Y.Z（YYYY-MM-DD）`，补一句版本主题概述。
- 有数据库 / 种子变更时写清「升级提示」：存量库增量 SQL + 勿重跑全量 `init.sql`；全新导入无需处理也要写明。
- 发版提交信息（详见 commit skill）：首行 `release: vX.Y.Z（YYYY-MM-DD）`，正文 `- ` 分条列版本号全仓对齐（9 包 A→B）、CHANGELOG 收录主题、docs 发布记录同步。

## 3. docs 发布记录同步

- 动作清单见 `apps/docs/development-tips/release-notes.md` 第 2/3 条。
  - minor：`ReleaseOverview.vue` 的 releases 顶部加一条；`releases.md` 顶部插入 `### vX.Y.Z` 完整段（新组 `<details open>`，上一组摘掉 `open`）；`config.mts` 侧栏加条目。
  - patch：并入所属 minor——`patches` 数组追加 `{version,date,subject,anchor}`；`releases.md` 同一 `<details>` 组末尾加 `#### vX.Y.Z`（小节降为 `#####`）；侧栏挂在所属 minor 的 `items` 下。
- `pnpm --filter docs build` 必须 exit 0（防死链）；死链检查不覆盖 `#hash` 锚点，锚点（`.` → `-`）需人工核对。

## 4. 发版提交 → 本地构建验证（都在推送前）

1. 在 `dev` 提交 release：`release: vX.Y.Z（YYYY-MM-DD）` + 上述分条正文。
2. **构建门禁（必须先过）**：
   - 受影响端：`apps/client` 或共享包（shared/utils/markdown/editor/ui）→ `client`；`apps/admin` 或共享包 → `admin`；`apps/server` 或 shared/utils → `server`；`apps/docs` → `docs`。版本号 bump / CHANGELOG 本身不算依据；**docs 每次必建**。
   - 本地仓库根执行 `docker compose build <svc...>`（只建受影响端，例如 `docker compose build client docs`）。这是本地 Docker 镜像验证，不推 registry；失败先修，**构建未过绝不 merge / tag / push**。
3. 构建通过后进入下一步，**不要重复 build**。

## 5. 合并、tag、推送

```bash
git checkout master
git merge dev --no-ff -m "merge: dev → master 发布 vX.Y.Z" -m "- 版本号全仓对齐（9 包 A→B）
- CHANGELOG 收录：<主题列举>
- docs 发布记录页与侧栏时间线同步"
git tag -a vX.Y.Z -m "vX.Y.Z：<一至两句版本概述>"
git push origin master dev vX.Y.Z   # 偶发超时最多重试 5 次（间隔 8s）
git checkout dev
```

`--no-ff` + tag 打合并提交：master 上的合并提交是版本锚点，回溯版本时 merge commit 与 tag 一一对应。

## 6. 推送后收尾（只重建容器 + 验证）

- 受影响端容器重建（镜像已在第 4 步建好）：`docker compose up -d --no-deps --force-recreate <svc...>`。`--force-recreate` 必带（compose 偶发不认镜像变化）；mysql / redis / nginx 不重建。**不要再 build**。
- 本地如有种子增量，幂等补齐 MySQL（127.0.0.1 root/root123/nest-db，容器 blog-mysql；先 `SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci` 防 ERROR 1267）。
- **每次必核对 docs**：`curl -s http://localhost:8888/manual/releases.html | grep -c "vX.Y.Z"` 非 0（docs 产物烤进镜像）；再核对服务可访问。
- 报告：release / merge / tag 三 hash、推送结果、升级提示要点、重建了哪些端与可访问性核对结果、遗留（CI 镜像构建走 release 分支由用户驱动）。

## 7. 边界

- 全程只在本地与用户已授权的远端仓库操作；不碰 docker.yml 的 release 分支构建流程（部署侧由用户驱动）。
- 推送后发现的问题不改写历史，追加下一个 patch 修复（v1.21.2 → v1.21.3 先例）。
