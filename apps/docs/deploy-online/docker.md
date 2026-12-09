---
outline: deep
---

# Docker 部署（Actions 构建 + ghcr 拉取）

本项目采用「CI 构建镜像、服务器只拉取运行」的部署方式：**应用镜像全部在 GitHub Actions 上构建并推送到 ghcr.io，服务器上不执行任何前端/后端构建**。目标机器是 2核/2G 的小内存服务器，Nuxt 构建峰值 1G+ 内存，在机构建会 OOM。

当前仓库已移除 PM2、1Panel、SSH 自动同步等历史方案，整条链路只有三样东西：GitHub Actions、ghcr 镜像仓库、服务器上的 docker compose。

首次正式上线建议按 [首次上线检查清单](/deploy-online/launch-checklist) 逐项核对（含备份脚本与恢复演练步骤）。

## 架构与容器

```
开发汇总 dev/master（推送只跑质量门禁，不构建镜像）
        │ 合并发布
        ▼
push release 分支 → docker.yml（先过质量门禁）
        │
        ├─ 构建 server / client / admin / docs 四个镜像 → ghcr.io/<owner>/nest-article-<app>:latest
        ▼
Actions SSH 触发服务器：git pull --ff-only && bash deploy/update.sh（pull 镜像 → 重建容器 → 清理旧镜像）
```

`docker-compose.yml` 共 7 个容器：

| 服务 | 镜像来源 | 对外端口 | mem_limit | 说明 |
|---|---|---|---|---|
| `mysql` | `mysql:8.0` | `127.0.0.1:3306` | 640m | 首次启动自动导入 `apps/server/db/init.sql` |
| `redis` | `redis:7-alpine` | `127.0.0.1:6379` | 128m | 缓存/限流/在线用户（`requirepass` 鉴权） |
| `server` | `${IMAGE_PREFIX}-server:latest` | 无（容器内 8080） | 500m | 只经 blog-nginx / admin nginx 的 `/api` 可达 |
| `client` | `${IMAGE_PREFIX}-client:latest` | 无（容器内 3000） | 350m | Nuxt SSR 博客前台 |
| `blog-nginx` | `nginx:alpine` | `${BLOG_PORT:-8888}:80` | 64m | 博客入口：`/` → client，`/api` `/profile` `/uploads` → server，`/manual/` → docs |
| `admin` | `${IMAGE_PREFIX}-admin:latest` | `${ADMIN_PORT:-8081}:80` | 64m | 管理端入口：静态资源 + `/api` 反代 |
| `docs` | `${IMAGE_PREFIX}-docs:latest` | 无（容器内 80） | 32m | VitePress 文档站，挂在博客入口 `/manual/` |

实测空闲态全套约 320MB 内存，2G 机器加 swap 非常充裕；`mem_limit` 是防失控的兜底上限。

## 首次部署

### 1. 准备 swap（2G 机器必做）

```bash
sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### 2. 拉代码、配环境变量

```bash
git clone https://github.com/<owner>/<repo>.git && cd <repo>
cp .env.example .env
```

编辑 `.env`，至少改这几项：

| 变量 | 说明 |
|---|---|
| `JWT_SECRETKEY` | 生产必填，joi 非空校验，缺失拒绝启动；换成复杂随机值 |
| `REDIS_PASSWORD` | Redis 访问密码（compose 的 `redis` 与 `server` 共用），compose 必填、缺失或为空直接报错；示例值 `redis123` 仅本地开箱即用，**生产首次部署执行 `deploy/update.sh` 会自动替换为随机密码**（其它非空值不覆盖），也可预先改成 `openssl rand -hex 32` 的随机值；server 侧 joi 同样非空校验 |
| `MYSQL_ROOT_PASSWORD` / `MYSQL_PASSWORD` | 改掉默认 `root123` |
| `NUXT_PUBLIC_API_BASE` | **留空**（同源相对路径，推荐）；只有不走 nginx 反代的特殊部署才填 `http://<服务器IP或域名>:8888` |
| `CLIENT_BASE_URL` | 站点对外地址（如 `https://你的域名`），密码重置邮件链接与「项目文档」菜单的相对路径都按它补全；生产必须配置，否则重置接口拒绝发信、项目文档菜单不可用 |
| `IMAGE_PREFIX` | 保持默认 `ghcr.io/crazystudent13/nest-article`（与 CI 推送前缀一致） |
| `SWAGGER_ENABLE` | 公网部署保持 `false`；内网调试可临时开 |

### 3. 镜像包设为 public 并启动

ghcr 的包默认私有。首次镜像构建完成后，在 GitHub 网页把四个包（`nest-article-server` / `-client` / `-admin` / `-docs`）逐个设为 public：包页面 → Package settings → Danger Zone → Change visibility → Public，之后服务器免登录拉取（公开包也不占私有免费额度，见「常见问题」）。

若坚持私有，则用 classic PAT（只勾 `read:packages`）登录：

```bash
docker login ghcr.io -u <GitHub用户名>   # 密码填 PAT
```

```bash
docker compose up -d --no-build
```

> 若 `.env` 的 `REDIS_PASSWORD` 仍是示例值 `redis123`，首次启动建议改用 `bash deploy/update.sh`：它会替换为随机密码、拉镜像并启动（与 Actions 自动部署同一链路）。直接 `docker compose up` 则请先把该行改成随机值。

首次启动 MySQL 会自动导入 `init.sql`（27 张表 + 种子数据，默认账号 admin / 123456、audit-bot / 123456）。上传文件持久化在宿主 `apps/server/upload`（v1.8.3 起为 bind mount，容器与宿主共用同一份），`docker compose down` 不丢数据；**旧版本（命名卷 `server_upload`）升级**需先把旧卷数据迁到该目录，命令见根 CHANGELOG v1.8.3，全新部署无需处理。

### 4. 验证

```bash
docker compose ps                                              # 7 个容器 Up
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8888/api/register/config
```

浏览器打开 `http://<服务器IP>:8888`（博客）、`:8081`（管理端）、`/manual/`（文档站）。

## 日常更新

推 `release` 分支后 Actions 会在镜像推送成功后自动 SSH 到服务器执行更新，无需登录服务器（配置见下节「自动部署」）。手动兜底（部署密钥失效、想盯着执行过程时）：

```bash
git pull && bash deploy/update.sh
```

`deploy/update.sh` 先检查 `.env`（缺失或为空的 `REDIS_PASSWORD` 用 `openssl rand -hex 32` 生成写入，示例值 `redis123` 也会被轮换，其它非空值不覆盖、日志不打印密码）→ `docker compose pull server client admin docs` → `up -d --no-build` → `docker image prune -f`。先 `git pull` 是为了同步 nginx 配置、compose 与 init.sql 的改动。

- **v1.12 及更早版本升级**：v1.14.10 起 `update.sh` 不再做旧项目名（`nest-acticle`）的数据卷迁移，也不再自动更正 `.env` 里的旧 `IMAGE_PREFIX` / `COMPOSE_PROJECT_NAME`。从这些版本升级等同全新部署（测试阶段数据可重置）；如确需保留数据，先按 CHANGELOG v1.12.1 的命令手工复制卷，并把 `.env` 旧值改成 `nest-article` 或重新从 `.env.example` 生成。
- 文档站与三端走同一条链路：docs 改动随 release 分支由 Actions 构建镜像，`update.sh` 一并拉取
- **nginx 配置生效**：`deploy/nginx/blog.conf` 是 bind mount，`git pull` 后内容变化不会触发 compose 重建；`update.sh` 会在 `up` 之后执行 `nginx -t` 校验并 `nginx -s reload`，校验失败则保留旧配置运行并在日志告警
- 首次出现新容器/新配置：`docker compose up -d --no-build` 即可让 compose 应用变更

发布节奏：日常在 dev 汇总 → 合并 master 发版（只跑质量门禁）→ 需要上线时把 master 合到 release 并推送，Actions 构建镜像并自动部署上线。

## 自动部署（Actions SSH）

`docker.yml` 末尾的 `deploy` job 在四镜像推送成功后 SSH 登录服务器触发更新。SSH 进去跑什么不写在 CI 里——服务器 `authorized_keys` 对部署公钥加了 `force-command`，连上来就只能执行那一条更新链路，私钥即使从 GitHub 泄露也开不了 shell、干不了别的。

配置步骤：

1. 服务器上生成专用密钥对（不复用个人密钥）：

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/nest-article-deploy -N '' -C nest-article-deploy
   ```

2. 公钥追加到同用户 `~/.ssh/authorized_keys`，整行改为（路径按实际仓库目录调整）：

   ```
   command="cd /opt/nest-article && git pull --ff-only && bash deploy/update.sh",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA... nest-article-deploy
   ```

3. 私钥配置到仓库 Settings → Secrets and variables → Actions：

   | Secret | 必填 | 说明 |
   |---|---|---|
   | `DEPLOY_HOST` | 是 | 服务器地址 |
   | `DEPLOY_USER` | 是 | 上述公钥所属用户（通常 `root`） |
   | `DEPLOY_KEY` | 是 | 私钥全文（`-----BEGIN...` 到 `-----END...`） |
   | `DEPLOY_PORT` | 否 | SSH 端口，默认 22 |

之后每次推 release：质量门禁 → 构建四镜像 → 自动部署，全绿即上线完成。Secrets 未配置时部署 job 会红并在日志里提示（镜像不受影响），补齐后在 run 页面 Re-run failed jobs 即可只补跑部署。

## 常见问题

**入口 502 / 博客打不开**
先看 `docker compose logs --tail=100 blog-nginx`。nginx 用 Docker 内置 DNS 按请求解析上游（容器重建会换 IP），若仍 502，确认 server/client 容器是否 Up、镜像是否真的拉下来了。

**拉镜像报 `denied` / `unauthorized`**
ghcr 未登录或 PAT 缺 `read:packages`；或把对应包改为 public。

**构建/更新时进程被杀（OOM）**
确认 swap 已挂载（`free -h`）。镜像全部由 Actions 构建，服务器上不要执行 `docker compose build`。

**ghcr 免费额度不够**
私有包免费存储 500MB，三端镜像压缩后可能逼近上限（docs 体积很小）。最省事的做法是在网页端把包设为 public（公开包不限量）；**不要**用「删除 untagged 版本」的 API 清理省额度——ghcr 会把多架构/attestation 的子 manifest 记作无 tag 版本，误删后镜像只剩空壳索引，docker pull 报 manifest unknown。

**接口文档打不开**
`/swagger-ui/` 页面能打开但为空，通常是服务端文档关闭：`SWAGGER_ENABLE=false` 时规格 404。内网调试临时设 `true` 并重启 server 容器。

**管理端「项目文档」打开空白或指向 localhost**
菜单 2014 的 `path` 是相对值 `/manual/`，由 server 按 `CLIENT_BASE_URL` 补全为 `https://你的域名/manual/`。确认 `.env` 配了 `CLIENT_BASE_URL` 并重建 server 容器；「菜单管理」里该行的 `path` 也应保持 `/manual/`，保存后菜单缓存会自动清除。

存量库若在 v1.14.4 之前初始化且没有重跑 `init.sql`，该行仍是旧值（`init.sql` 只在空数据目录首次启动时执行）；执行下面 SQL 后重新登录或等 `sys_menu:*` 缓存过期（30 分钟）：

```sql
UPDATE sys_menu SET path = '/manual/' WHERE menu_id = 2014 AND path LIKE '%localhost%';
```

**邮箱验证码不生效**
`MAIL_ENABLED=true` 且 `MAIL_HOST`/`MAIL_USER`/`MAIL_PASS` 全部非空才启用，缺任意一项回落图形验证码。`MAIL_PASS` 填服务商提供的 SMTP 授权码，不是登录密码；465 端口对应 `MAIL_SECURE=true`，用 587 需改为 `false`。
