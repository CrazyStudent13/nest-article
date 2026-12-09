#!/usr/bin/env bash
# 服务器更新入口：只拉镜像不构建（2G 内存机器禁止在机构建），在仓库根目录执行
set -euo pipefail

cd "$(dirname "$0")/.."

# Redis 密码初始化：compose 对该变量 fail-fast，缺失/空值会拒绝启动；
# 仓库示例值 redis123 一并轮换，避免服务器照抄 .env.example 后保留弱口令。
# 已有其它非空值不覆盖，重复执行幂等；日志不输出密码本身。
ENV_FILE=".env"
if [ ! -f "$ENV_FILE" ]; then
  : > "$ENV_FILE"
  echo "[update] 未找到 .env，已创建（其余必填项仍需自行配置）"
fi

CURRENT_REDIS_PASSWORD="$(sed -n 's/^REDIS_PASSWORD=//p' "$ENV_FILE" | tail -n 1)"
CURRENT_REDIS_PASSWORD="${CURRENT_REDIS_PASSWORD%$'\r'}"
CURRENT_REDIS_PASSWORD="${CURRENT_REDIS_PASSWORD#\"}"
CURRENT_REDIS_PASSWORD="${CURRENT_REDIS_PASSWORD%\"}"
CURRENT_REDIS_PASSWORD="${CURRENT_REDIS_PASSWORD#\'}"
CURRENT_REDIS_PASSWORD="${CURRENT_REDIS_PASSWORD%\'}"

if [ -z "${CURRENT_REDIS_PASSWORD//[[:space:]]/}" ] || [ "$CURRENT_REDIS_PASSWORD" = "redis123" ]; then
  REDIS_PASSWORD="$(openssl rand -hex 32)"
  if grep -q '^REDIS_PASSWORD=' "$ENV_FILE"; then
    sed -i "s/^REDIS_PASSWORD=.*/REDIS_PASSWORD=${REDIS_PASSWORD}/" "$ENV_FILE"
  else
    if [ -s "$ENV_FILE" ]; then
      printf '\n' >> "$ENV_FILE"
    fi
    printf 'REDIS_PASSWORD=%s\n' "$REDIS_PASSWORD" >> "$ENV_FILE"
  fi
  if [ "$CURRENT_REDIS_PASSWORD" = "redis123" ]; then
    echo "[update] REDIS_PASSWORD 仍为示例默认值 redis123，已替换为随机密码"
  else
    echo "[update] 已生成 REDIS_PASSWORD 并写入 .env"
  fi
fi
chmod 600 "$ENV_FILE"

# 先拉镜像再重建：拉取失败时旧容器仍在跑，站点不会停在新旧之间
docker compose pull server client admin docs
docker compose up -d --no-build

# blog.conf 是 bind mount，git pull 后内容变化不会触发 compose 重建；显式校验并 reload 才能生效
# （v1.14.1 的访问日志脱敏、v1.14.11 的 Referrer-Policy 都依赖这一步）
if docker compose exec -T blog-nginx true >/dev/null 2>&1; then
  if docker compose exec -T blog-nginx nginx -t >/dev/null 2>&1; then
    if docker compose exec -T blog-nginx nginx -s reload >/dev/null 2>&1; then
      echo "[update] 已 reload blog-nginx（应用挂载的 nginx 配置）"
    else
      echo "[update] blog-nginx reload 失败，请检查容器状态" >&2
    fi
  else
    echo "[update] blog-nginx 配置校验失败，继续以旧配置运行；请修复后手动 reload" >&2
  fi
fi

docker image prune -f
