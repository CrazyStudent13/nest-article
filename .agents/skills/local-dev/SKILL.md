---
name: local-dev
description: nest-article 本地开发环境拉起——启动 Docker Desktop、只保留 MySQL/Redis 容器、后台运行根 `pnpm dev` 并验证固定端口 8080/8888/3000/6173（含 WinNAT 3000 陷阱、已知噪声与踩坑）。Use whenever the user says 拉起项目 / 启动项目 / 起项目 / 起服务 / 启动本地 / 本地开发 / 全量拉起 / 重启服务 / 跑起来 / start project，哪怕只是「把项目起一下」——直接按本 skill 执行，不要临时手工拼命令。
---

# nest-article 本地开发 · 拉起流程

> 适用于 Windows 本机的本地热更新开发。**不是 docker 全量栈**（那是 `docker compose up -d --build`，博客 :8888、管理端 :8081，会与开发端口冲突，不要混用）。
> 用户偏好（2026-12-22 确认）：**端口被占用就终结占用进程，用固定端口启动，绝不允许自动换端口/回退**。前端固定 3000。

## 1. 环境准备（约 10–30 秒）

在仓库根目录 `F:\githubPro\nest-article` 操作。

1. **Docker Desktop**：`docker info` 不通时启动 `C:\Program Files\Docker\Docker\Docker Desktop.exe`，每 3s 轮询 `docker info --format '{{.ServerVersion}}'` 直到成功（最多 180s）。
2. **只起数据服务**：`docker compose up -d mysql redis`，用 `docker inspect --format '{{.State.Health.Status}}' blog-mysql` / `blog-redis` 等到两块都 `healthy`。
3. **停掉 compose 应用容器**（Docker Desktop 启动后它们会因 `restart: unless-stopped` 自动恢复，其中 `blog-nginx` 抢 8888 会顶掉 admin 开发服）：

   ```powershell
   docker compose stop server client blog-nginx admin docs
   ```

## 2. 启动（必须 run_in_background）

```powershell
pnpm dev
```

根 `pnpm dev` 先 build shared，再用 concurrently 起 5 路。**不要再手工拼 `pnpm --filter ...` 命令**，细节已收口到各 app 的 `dev`：

| 端 | `dev` 实际执行 | 固定端口 |
|---|---|---|
| shared | `tsup --watch` | — |
| server | `start:dev:clean`（先 free-port 8080 再 nest watch） | 8080 |
| admin | `dev:clean`（先 free-port 8888 再 `vite --strictPort`） | 8888 |
| client | `dev:clean`（先 free-port 3000 再 `nuxt dev --port 3000 --strictPort`） | 3000 |
| docs | `dev:clean`（先 free-port 6173 再 `vitepress dev --port 6173`） | 6173 |

- 首次约 20–30 秒就绪；慢的话看 `job_output` 里 `[server]` 编译错误或 `[client]` / `[admin]` 报错。
- **重跑**：先 `job_kill` 旧 job（会结束整棵子进程树），确认四端口释放，再 `pnpm dev`；四路 `dev:clean` 也会自行杀占用。
- **停止**：`job_kill <job id>` 或终端 Ctrl+C。停止后复核四端口已释放、`winnat` 为 Running。
- 用户要求过「占用就杀、固定端口」——`scripts/free-port.mjs` 会 taskkill 端口上的 LISTENING 进程，这是预期行为。

## 3. 启动后的验收（必做）

1. 四个端口都在 LISTEN：

   ```powershell
   Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 3000,8080,8888,6173 | Sort-Object LocalPort
   ```

2. HTTP 冒烟（应全部 200）：

   | URL | 期望 |
   |---|---|
   | http://localhost:8080/api/swagger-ui/ | 200 |
   | http://localhost:8080/api/captchaImage | 200（JSON） |
   | http://localhost:8888/ | 200 |
   | http://localhost:3000/ | 200 |
   | http://localhost:3000/api/post/article/guest/list?pageNum=1&pageSize=1 | 200，JSON `code=200` |
   | http://localhost:6173/manual/ | 200 |

3. `docker ps` 只应有 `blog-mysql`、`blog-redis`（healthy），5 个 compose 应用容器保持 stopped。
4. 向用户报告端口表：前台 3000、管理端 8888、API 8080、文档 6173；默认账号 admin / 123456。

## 4. 环境坑与处理

- **根 `.env` 加载**：`apps/server/src/app.module.ts` 的 `ConfigModule.forRoot` 在 `NODE_ENV=development` 时设 `envFilePath: resolve(__dirname, '../../../.env')`（从 `apps/server/dist` 上三级即仓库根），所以 `pnpm dev` 不再需要外部加载环境变量；缺根 `.env` 先 `Copy-Item .env.example .env`。生产/测试不读它。
- **3000 被 WinNAT 保留（不是进程占用）**：表现为端口无进程监听但 bind 报 `EACCES`，`netsh interface ipv4 show excludedportrange protocol=tcp` 的某个范围盖住 3000。杀进程无用；处理：管理员 PowerShell `Stop-Service winnat` → 立刻重跑 `pnpm dev` → 等 3000 LISTEN → `Start-Service winnat`。
  本机 2026-12-22 已把动态端口段从 1024–15000 改回 Windows 默认的 **49152–65535**，WinNAT 新保留段不会再落到 3000；若未来又出现按上面处理（或 `Get-Service winnat` 看状态）。
- **Nuxt 端口参数写法**：只能是 `nuxt dev --port 3000 --strictPort`（已写在 client 的 `dev:clean`）；不要写 `pnpm --filter client dev -- --port 3000`（pnpm 会把字面量 `--` 传给 nuxt），也不要只靠 `NUXT_PORT` 而不加 strictPort。
- **server 脚本名**：没有 `dev:clean`，只有 `start:dev:clean`（现在 `server dev` 已指向它）。

## 5. 已知无害噪声（看到不要当失败、也不要修）

- Nuxt `WARN [NUXT_B5026] css entry /assets/style/tokens.less could not be found.`（`base.less` 同）：文件实际存在 `apps/client/assets/style/`，HTML 有链接、Vite 能返回含 `--color-primary` 的样式模块。
- server `❌ MinIO 文件存储初始化失败: Valid and authorized credentials required` / RustFS 初始化日志：`dev.yml` 里 `storageType: local`，真正生效的是 `📦 使用本地文件存储`，不要去动远端对象存储凭据。
- admin `http proxy error: /api/... ECONNREFUSED`：server 编译完成前的预热噪声，等 8080 起来就消失。
- Vite/Nuxt 的 `Re-optimizing dependencies` / `optimized dependencies changed. reloading` 正常。

## 6. 相关文件

- 根 `package.json` 的 `dev`（以及 `dev:server` / `dev:admin` / `dev:client` / `dev:docs`）
- 各端 `apps/{server,admin,client,docs}/package.json` 的 `dev` / `dev:clean`
- `apps/server/src/app.module.ts` 的 `envFilePath`
- `scripts/free-port.mjs`
- 发版 / 重建 docker 容器用 `.agents/skills/release/SKILL.md`，不要走本流程
