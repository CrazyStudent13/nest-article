---
outline: deep
---

# 首次上线检查清单（v1.12.0）

> 适用：把 v1.12.0 作为第一版正式使用前的逐项核对。部署命令与命令细节见 [Docker 部署（Actions + ghcr）](/deploy-online/docker)，本文只按顺序给「该做什么、怎么算通过」。
>
> 备份脚本：[`deploy/backup.sh`](https://github.com/CrazyStudent13/nest-article/blob/master/deploy/backup.sh)（MySQL 全库 + 上传目录 + `.env`，默认保留 7 天）。

## A. 发布与镜像

> 自动部署在镜像推完后立即 SSH 连服务器，所以 B 节（服务器准备，含部署公钥与仓库 Secrets）要先于本节「推 release」完成，否则 deploy job 会红（镜像不受影响，补齐后 Re-run failed jobs 即可）。

- [ ] `dev` → `master` 已合并并推送（v1.12.0 已完成）
- [ ] 仓库 Secrets 已配置 `DEPLOY_HOST` / `DEPLOY_USER` / `DEPLOY_KEY`（`DEPLOY_PORT` 选填），见部署页「自动部署」
- [ ] 把 `master` 合入 `release` 分支并推送，触发 `build-images`；或到 Actions 手动 `workflow_dispatch`（须选 release 分支）
- [ ] Actions 全绿：quality 通过、server / client / admin / docs 四个镜像构建成功、deploy 自动部署成功
- [ ] ghcr 上四个包逐个设为 public（包页面 → Package settings → Danger Zone → Change visibility → Public），服务器免登录拉取；私有包则需在服务器 `docker login ghcr.io`（PAT 勾 `read:packages`）

## B. 服务器准备

- [ ] 2G 内存机器已挂 swap：`free -h` 能看到 2G swap（步骤见部署页「准备 swap」）
- [ ] 代码 clone 到固定目录（下文以 `/opt/nest-article` 为例，后续 cron 路径保持一致）
- [ ] `cp .env.example .env` 并逐项确认：

| 变量 | 要求 |
|---|---|
| `JWT_SECRETKEY` | 换成随机长串（32 位以上），缺失会拒绝启动 |
| `REDIS_PASSWORD` | 生产不要保留示例值 `redis123`：留空或填随机强密码；留空/示例值时 `deploy/update.sh` 会生成并替换为随机密码（其它非空值不覆盖） |
| `MYSQL_ROOT_PASSWORD` / `MYSQL_PASSWORD` | 改掉默认 `root123` |
| `IMAGE_PREFIX` | 保持默认 `ghcr.io/crazystudent13/nest-article`（与 CI 推送前缀一致） |
| `NUXT_PUBLIC_API_BASE` | **留空**（同源相对路径，推荐）；只有不走 nginx 反代才填绝对地址 |
| `CLIENT_BASE_URL` | 站点对外地址（如 `https://你的域名`）：密码重置邮件与「项目文档」菜单都依赖它，生产必填 |
| `SWAGGER_ENABLE` | `false`（公网必须关闭接口文档） |
| `MAIL_*` | 需要邮箱验证码/找回密码时启用：`MAIL_ENABLED=true` 且 host/user/pass/from 齐全 |
| `AI_AUDIT_*` | 可选。AI 辅助审核现在**推荐在管理端「审核规则 → AI 接入」里配置**（加密落库、测试连接、保存即生效），环境变量作为部署侧兜底；`AI_AUDIT_API_KEY` 留空且管理端未配置即不启用、审核照常人工；启用后文章正文会外发给所配置的 AI 服务，变量含义与默认值见下方「AI 辅助审核」小节 |

- [ ] `chmod 600 .env`，并确认 `git status` 里不出现 `.env`
- [ ] 上传目录存在：`mkdir -p apps/server/upload`（v1.8.3 起为宿主 bind mount，容器与宿主共用）
- [ ] 部署公钥已按部署页「自动部署」配好（专用密钥对 + `authorized_keys` force-command），对应私钥已进仓库 Secrets
- [ ] 回到 A 节推 `release`，Actions 自动 pull 镜像并 `up -d`；首次启动 MySQL 自动导入 `init.sql`
- [ ] `docker compose ps`：7 个容器 Up，`blog-mysql` 为 healthy

### AI 辅助审核（可选，`AI_AUDIT_*`）

`AI_AUDIT_API_KEY` **留空即不启用**（也可以在管理端「AI 接入」里保存密钥启用，数据库配置优先于环境变量），审核照常走人工；只有配置了密钥才启用。启用后，会员提交的待审文章标题、简介、正文（Markdown 转纯文本，超过送审上限截断）会发送到这个 AI 服务，**正文图片不送审**——上线前请确认你接受文章正文外发给该服务商（默认 DeepSeek）。AI 只给审核人一份风险参考，不自动通过或驳回，AI 失败也不影响人工审核。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `AI_AUDIT_API_KEY` | 空 | 留空即不启用；填了才启用 AI 辅助审核。只放服务器 `.env`，不要入库 |
| `AI_AUDIT_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容接口地址；换本地部署的模型时改这里 |
| `AI_AUDIT_MODEL` | `deepseek-flash` | 模型名 |
| `AI_AUDIT_TIMEOUT_MS` | `60000` | 单次请求超时（毫秒） |
| `AI_AUDIT_EXTRA_BODY` | `{"thinking":{"type":"disabled"}}` | 附加请求体（JSON 对象，合并进请求体）。默认关闭 DeepSeek 思考模式；换模型后不需要附加参数时写 `{}`，留空回落到默认值。`.env` 里外层用单引号包住，必须是合法 JSON 对象，否则服务端拒绝启动 |
| `AI_AUDIT_MAX_INPUT_CHARS` | `20000` | 送审正文上限（字符数），超出截断，审核抽屉会提示「结尾部分没有送审」 |
| `AI_AUDIT_POLL_MS` | `15000` | 后台分析任务的轮询间隔（毫秒） |

- 改完 `.env` 后重建后端：`docker compose up -d --force-recreate server`。
- `AI_AUDIT_EXTRA_BODY` 不是合法 JSON 对象、或三项数值（超时 / 送审上限 / 轮询间隔）写成非数字时，服务端会拒绝启动——重建前先核对。
- 不配置密钥时，审核队列的 AI 风险列显示「未启用」、「审核规则」页顶部显示「未启用」，人工审核流程不受影响。
- 只要正文外发，就属于把用户内容交给第三方模型服务：介意时保持留空，或改成自有 / 本地部署的 OpenAI 兼容服务。

## C. 首次验证（全部通过才算上线就绪）

- [ ] `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8888/api/register/config` 返回 200
- [ ] 博客首页 `http://<IP>:8888` 正常渲染，静态资源无 404
- [ ] 管理后台 `http://<IP>:8081` 可登录（默认 `admin / 123456`）→ **登录后立即修改密码**
- [ ] 文档站 `http://<IP>:8888/manual/` 可访问
- [ ] 管理端「系统工具 → 项目文档」打开的是 `CLIENT_BASE_URL/manual/`（不是 localhost 或空白页）
- [ ] 注册一个普通账号（启用邮件时确认能收到验证码）
- [ ] 上传一张图片：前台可见，且 `apps/server/upload` 下能看到同一文件（验证 bind mount）
- [ ] 会员发文走一遍审核：普通账号写文章点「提交审核」/ 修改已发布文章点「提交修改」→ 管理端工作台出现「审核」待办、审核队列可打开该记录 → 通过后前台可见、作者收到「审核结果」通知；再走一次驳回 → 作者在创作者中心看到原因、改稿重提 → 通过
- [ ] 管理端「内容管理 → 审核规则」可见（默认只有超管；其他角色需另分配菜单 218/2180/2181），保存一次规则生成新版本并生效；试跑一篇文章有结论（未配 `AI_AUDIT_API_KEY` 时显示「未启用」，人工审核照常）
- [ ] 审核队列里的 AI 风险列与抽屉里的 AI 结论卡有内容（仅在已配置 AI 时；未配置时显示「未启用」）
- [ ] 存量库升级后：`post_article_audit` 里 `channel='2'` 的存量迁入记录数与「已发布 + 已下架」文章数一致（服务启动时自动回填，不送 AI）
- [ ] 互动走一遍：评论、回复、点赞、收藏、关注/取关、消息通知
- [ ] 反馈：前台提交 → 后台处理 → 收到「反馈回复」通知
- [ ] 举报流程（文章/用户）可正常提交与处理

## D. 安全

- [ ] `admin` 与审核机器人账号 `audit-bot` 的默认密码已修改，无用测试账号已禁用（`audit-bot` 持编辑角色，能修改、上下架任何文章，弱口令等于把内容审核权交出去）
- [ ] `AI_AUDIT_API_KEY` 只写在服务器 `.env`（`chmod 600`），没有进仓库或镜像；不启用 AI 时保持留空
- [ ] `SWAGGER_ENABLE=false`，`/api/swagger-ui` 不可访问
- [ ] `MYSQL` / `REDIS` 仅绑 `127.0.0.1`（compose 已内置）
- [ ] 云安全组/防火墙只放行 22 / 80 / 443；`8888`、`8081` 通过反代对外，不再直接暴露
- [ ] 域名 + HTTPS：1Panel OpenResty 反代 `127.0.0.1:8888`（博客）与 `127.0.0.1:8081`（后台），启用证书与强制跳转；**后台站点关闭缓存**
- [ ] 注册/登录至少有图形验证码或邮箱验证码一处生效

## E. 备份（上线前必做，含恢复演练）

- [ ] 手动跑一次：`bash deploy/backup.sh`，确认生成 `db-*.sql.gz`、`uploads-*.tar.gz`、`env-*.env` 三类文件
- [ ] 1Panel「计划任务 → Shell 脚本」，用户选 **root**，每天 03:30 执行：

```bash
cd /opt/nest-article && BACKUP_DIR=/opt/backups/nest-article bash deploy/backup.sh >> /var/log/nest-article-backup.log 2>&1
```

- [ ] 备份目录不在仓库内（默认 `./backups` 已被 gitignore；推荐上面指向数据盘绝对路径）
- [ ] 确认磁盘余量：`df -h` 剩余 > 5G；脚本默认保留 7 天（`RETENTION_DAYS` 可调）
- [ ] **恢复演练一次**（可按下面步骤在服务器上验证）：

```bash
# 1) 停后端，避免恢复期间有新写入
docker compose stop server
# 2) 恢复数据库（容器内读取密码，不会出现在宿主命令行）
gunzip -c /opt/backups/nest-article/db-<时间戳>.sql.gz | \
  docker exec -i blog-mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
# 3) 恢复上传目录
tar -xzf /opt/backups/nest-article/uploads-<时间戳>.tar.gz -C apps/server
# 4) 起后端并验证首页/登录
docker compose start server && curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8888/api/register/config
```

- [ ] （建议）把备份目录再同步到对象存储或另一台机器，防止单机故障

## F. 更新与回滚

- [ ] 更新前先留档当前镜像：

```bash
docker compose images   # 查看当前运行的镜像 ID
docker tag ghcr.io/crazystudent13/nest-article-server:latest ghcr.io/crazystudent13/nest-article-server:prev
docker tag ghcr.io/crazystudent13/nest-article-client:latest ghcr.io/crazystudent13/nest-article-client:prev
docker tag ghcr.io/crazystudent13/nest-article-admin:latest  ghcr.io/crazystudent13/nest-article-admin:prev
docker tag ghcr.io/crazystudent13/nest-article-docs:latest   ghcr.io/crazystudent13/nest-article-docs:prev
```

- [ ] 更新：推 release 即自动部署（Actions SSH）；重大更新前先 `bash deploy/backup.sh`，手动兜底 `git pull && bash deploy/update.sh`
- [ ] v1.14.10 起不再自动迁移 v1.12 旧项目卷：从 v1.12.0 及更早版本升级等同全新部署（测试阶段数据可重置）；如确需保留数据，先按 CHANGELOG v1.12.1 手工复制卷并把 `.env` 旧值改成 `nest-article`
- [ ] 回滚：把 `prev` 重新打成 `:latest` 后重建：

```bash
docker tag ghcr.io/crazystudent13/nest-article-server:prev ghcr.io/crazystudent13/nest-article-server:latest
# client / admin / docs 同理，然后：
docker compose up -d --no-build
```

- 镜像目前只推 `latest`，回滚依赖上面的本地留档；这一版先按此执行，后续需要更正式的版本化镜像再调整 CI
- 部署公钥被 force-command 限制为只能触发更新链路，回滚要用你自己的私钥登录服务器执行

## G. 日常运维

- [ ] 每周看一眼：`docker compose ps`、`docker stats --no-stream`、`df -h`
- [ ] 排查入口：`docker compose logs --tail=100 blog-server` / `blog-nginx`
- [ ] 每周抽查一次备份日志与备份文件大小
- [ ] 版本节奏：`dev` 修复 → 发版合 `master` → `master` 合 `release` 推送 → Actions 自动构建并上线（无需登服务器）

## 已知但不阻塞上线的事项

- 粉丝/关注页暂无「移除粉丝」与批量管理；通知里的关注类消息暂无详情跳转
- admin 的 system/monitor 下仍有未 TS 化的 JS 视图（上游 RuoYi 遗产），功能可用，非重点维护区
- 评论区 guest/list 为内存分页、跨文章保留草稿等为刻意取舍，按当前规模够用，不做改动

