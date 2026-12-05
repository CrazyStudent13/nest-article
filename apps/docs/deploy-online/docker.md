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
        ├─ 构建 server / client / admin / docs 四个镜像 → ghcr.io/<owner>/<repo>-<app>:latest
        ▼
服务器：git pull && bash deploy/update.sh（pull 镜像 → 重建容器 → 清理旧镜像）
```

`docker-compose.yml` 共 7 个容器：

| 服务 | 镜像来源 | 对外端口 | mem_limit | 说明 |
|---|---|---|---|---|
| `mysql` | `mysql:8.0` | `127.0.0.1:3306` | 640m | 首次启动自动导入 `apps/server/db/init.sql` |
| `redis` | `redis:7-alpine` | `127.0.0.1:6379` | 128m | 缓存/限流/在线用户 |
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
| `MYSQL_ROOT_PASSWORD` / `MYSQL_PASSWORD` | 改掉默认 `root123` |
| `NUXT_PUBLIC_API_BASE` | **留空**（同源相对路径，推荐）；只有不走 nginx 反代的特殊部署才填 `http://<服务器IP或域名>:8888` |
| `IMAGE_PREFIX` | 与 GitHub 仓库 `<owner>/<repo>` 一致（全小写），compose 据此拼镜像名 |
| `SWAGGER_ENABLE` | 公网部署保持 `false`；内网调试可临时开 |

### 3. 登录 ghcr 并启动

ghcr 的包默认私有，服务器拉取需要登录。在 GitHub → Settings → Developer settings 生成 **classic PAT**，只勾 `read:packages`：

```bash
docker login ghcr.io -u <GitHub用户名>   # 密码填 PAT
```

也可以在 GitHub 网页把四个包改为 public，之后免登录拉取（也规避免费额度问题，见「常见问题」）。

```bash
docker compose up -d --no-build
```

首次启动 MySQL 会自动导入 `init.sql`（27 张表 + 种子数据，默认账号 admin / 123456、audit-bot / 123456）。上传文件持久化在宿主 `apps/server/upload`（v1.8.3 起为 bind mount，容器与宿主共用同一份），`docker compose down` 不丢数据；**旧版本（命名卷 `server_upload`）升级**需先把旧卷数据迁到该目录，命令见根 CHANGELOG v1.8.3，全新部署无需处理。

### 4. 验证

```bash
docker compose ps                                              # 7 个容器 Up
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8888/api/register/config
```

浏览器打开 `http://<服务器IP>:8888`（博客）、`:8081`（管理端）、`/manual/`（文档站）。

## 日常更新

```bash
git pull && bash deploy/update.sh
```

`deploy/update.sh` 依次执行 `docker compose pull server client admin docs` → `up -d --no-build` → `docker image prune -f`。先 `git pull` 是为了同步 nginx 配置、compose 与 init.sql 的改动。

- 文档站与三端走同一条链路：docs 改动随 release 分支由 Actions 构建镜像，`update.sh` 一并拉取
- 首次出现新容器/新配置：`docker compose up -d --no-build` 即可让 compose 应用变更

发布节奏：日常在 dev 汇总 → 合并 master 发版（只跑质量门禁）→ 需要上线时把 master 合到 release 并推送，Actions 构建后服务器执行上面的更新命令。

## 常见问题

**入口 502 / 博客打不开**
先看 `docker compose logs --tail=100 blog-nginx`。nginx 用 Docker 内置 DNS 按请求解析上游（容器重建会换 IP），若仍 502，确认 server/client 容器是否 Up、镜像是否真的拉下来了。

**拉镜像报 `denied` / `unauthorized`**
ghcr 未登录或 PAT 缺 `read:packages`；或把对应包改为 public。

**构建/更新时进程被杀（OOM）**
确认 swap 已挂载（`free -h`）。镜像全部由 Actions 构建，服务器上不要执行 `docker compose build`。

**ghcr 免费额度不够**
私有包免费存储 500MB，三端镜像压缩后可能逼近上限（docs 体积很小）。docker.yml 会自动删除 untagged 旧版本（GITHUB_TOKEN 权限不足时跳过，不影响发布）；最省事的做法是在网页端把包设为 public（公开包不限量）。

**接口文档打不开**
`/swagger-ui/` 页面能打开但为空，通常是服务端文档关闭：`SWAGGER_ENABLE=false` 时规格 404。内网调试临时设 `true` 并重启 server 容器。

**邮箱验证码不生效**
`MAIL_ENABLED=true` 且 `MAIL_HOST`/`MAIL_USER`/`MAIL_PASS` 全部非空才启用，缺任意一项回落图形验证码。`MAIL_PASS` 填服务商提供的 SMTP 授权码，不是登录密码；465 端口对应 `MAIL_SECURE=true`，用 587 需改为 `false`。
