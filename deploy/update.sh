#!/usr/bin/env bash
# 服务器更新入口：只拉镜像不构建（2G 内存机器禁止在机构建），在仓库根目录执行
set -euo pipefail

cd "$(dirname "$0")/.."

# 首次部署或旧 .env 未配置时自动初始化 Redis 密码：compose 对该变量 fail-fast，缺失/空值会拒绝启动。
# 另把仓库示例值 redis123 一并替换——服务器常照抄 .env.example，示例值不轮换会让「避免弱口令」对首次部署失效。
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
    [ -s "$ENV_FILE" ] && printf '\n' >> "$ENV_FILE"
    printf 'REDIS_PASSWORD=%s\n' "$REDIS_PASSWORD" >> "$ENV_FILE"
  fi
  if [ "$CURRENT_REDIS_PASSWORD" = "redis123" ]; then
    echo "[update] REDIS_PASSWORD 仍为示例默认值 redis123，已替换为随机密码"
  else
    echo "[update] 已生成 REDIS_PASSWORD 并写入 .env"
  fi
fi
chmod 600 "$ENV_FILE"

# v1.12.0 及更早版本使用旧拼写 nest-acticle（镜像前缀与 compose 项目名）；CI 只推新前缀镜像，
# 项目名也要切到 nest-article。这里先把 .env 残留值原位更正，重复执行幂等。
if grep -q '^IMAGE_PREFIX=.*nest-acticle' "$ENV_FILE"; then
  sed -i '/^IMAGE_PREFIX=/s/nest-acticle/nest-article/' "$ENV_FILE"
  echo "[update] 已更正旧镜像前缀 nest-acticle → nest-article"
fi
if grep -q '^COMPOSE_PROJECT_NAME=.*nest-acticle' "$ENV_FILE"; then
  sed -i '/^COMPOSE_PROJECT_NAME=/s/nest-acticle/nest-article/' "$ENV_FILE"
  echo "[update] 已更正旧 compose 项目名 nest-acticle → nest-article"
fi

LEGACY_PROJECT="nest-acticle"
# compose 项目名以 .env 的 COMPOSE_PROJECT_NAME 为准（优先级高于 compose 文件的 name:），
# 迁移写入的目标卷必须跟它一致；未配置时回落到仓库默认值。compose 会把项目名小写化，这里同样处理。
PROJECT_NAME="$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$ENV_FILE" | tail -n 1)"
PROJECT_NAME="${PROJECT_NAME%$'\r'}"
PROJECT_NAME="${PROJECT_NAME#\"}"
PROJECT_NAME="${PROJECT_NAME%\"}"
PROJECT_NAME="${PROJECT_NAME#\'}"
PROJECT_NAME="${PROJECT_NAME%\'}"
if [ -z "${PROJECT_NAME//[[:space:]]/}" ]; then
  PROJECT_NAME="nest-article"
else
  PROJECT_NAME="$(printf '%s' "$PROJECT_NAME" | tr '[:upper:]' '[:lower:]')"
fi
LEGACY_MYSQL_VOLUME="${LEGACY_PROJECT}_mysql_data"
LEGACY_REDIS_VOLUME="${LEGACY_PROJECT}_redis_data"
MYSQL_VOLUME="${PROJECT_NAME}_mysql_data"
REDIS_VOLUME="${PROJECT_NAME}_redis_data"
MIGRATION_MARKER=".migrated-from-nest-acticle"
MIGRATION_IMAGE="redis:7-alpine"

project_containers() {
  docker ps -aq --filter "label=com.docker.compose.project=$1" 2>/dev/null || true
}

volume_exists() {
  docker volume inspect "$1" >/dev/null 2>&1
}

volume_is_empty() {
  local first_entry
  if ! first_entry="$(docker run --rm -v "$1:/vol:ro" "$MIGRATION_IMAGE" sh -c 'find /vol -mindepth 1 -maxdepth 1 -print -quit' 2>/dev/null)"; then
    return 1
  fi
  [ -z "$first_entry" ]
}

volume_has_marker() {
  docker run --rm -v "$1:/vol:ro" "$MIGRATION_IMAGE" sh -c 'test -f "/vol/$MIGRATION_MARKER"' >/dev/null 2>&1
}

# 迁移辅助镜像可能从未在本机拉过；缺镜像时 volume_is_empty 会失败并伪装成「目标卷非空」，
# 所以在停旧栈之前显式拉取，失败就按 set -e 直接中止（此时旧栈还活着）。
ensure_migration_image() {
  if docker image inspect "$MIGRATION_IMAGE" >/dev/null 2>&1; then
    return 0
  fi
  echo "[update] 拉取迁移辅助镜像 ${MIGRATION_IMAGE}"
  docker pull "$MIGRATION_IMAGE"
}

mysql_volume_ready() {
  docker run --rm -v "$1:/vol:ro" "$MIGRATION_IMAGE" sh -c 'test -d /vol/mysql' >/dev/null 2>&1
}

copy_volume() {
  local src="$1"
  local dst="$2"
  docker run --rm \
    -e "MIGRATION_MARKER=$MIGRATION_MARKER" \
    -v "$src:/from:ro" \
    -v "$dst:/to" \
    "$MIGRATION_IMAGE" sh -c 'cp -a /from/. /to/ && touch "/to/$MIGRATION_MARKER"'
}

rollback_legacy_stack() {
  if [ -n "$(project_containers "$LEGACY_PROJECT")" ]; then
    echo "[update] 尝试恢复旧项目 ${LEGACY_PROJECT} 容器（旧数据卷未改动）" >&2
    if ! docker compose -p "$LEGACY_PROJECT" start; then
      echo "[update] 旧项目自动恢复失败，请登录服务器用 docker compose -p ${LEGACY_PROJECT} up -d 回滚" >&2
    fi
  fi
}

abort_migration() {
  echo "[update] $1，未启动新栈；旧卷未改动" >&2
  docker volume rm "$MYSQL_VOLUME" "$REDIS_VOLUME" >/dev/null 2>&1 || true
  rollback_legacy_stack
  exit 1
}

migrate_legacy_project() {
  if ! volume_exists "$LEGACY_MYSQL_VOLUME"; then
    # 无旧数据卷：若仍有旧项目容器，先下线，避免固定 container_name 冲突
    if [ -n "$(project_containers "$LEGACY_PROJECT")" ] && [ -z "$(project_containers "$PROJECT_NAME")" ]; then
      echo "[update] 检测到旧项目 ${LEGACY_PROJECT} 容器，先行下线"
      docker compose -p "$LEGACY_PROJECT" down --remove-orphans
    fi
    return 0
  fi

  # 新项目已在运行：视为已迁移，不重复复制，避免覆盖上线后的新数据
  if [ -n "$(project_containers "$PROJECT_NAME")" ]; then
    return 0
  fi

  # 后面的卷探测（是否有迁移标记 / 是否为空）都依赖该镜像，先确保可用
  ensure_migration_image

  # 新卷已有迁移标记：复制完成但上次启动未成功，先清掉旧容器再继续
  if volume_exists "$MYSQL_VOLUME" && volume_has_marker "$MYSQL_VOLUME"; then
    if [ -n "$(project_containers "$LEGACY_PROJECT")" ]; then
      docker compose -p "$LEGACY_PROJECT" down --remove-orphans
    fi
    return 0
  fi

  echo "[update] 检测到旧版项目 ${LEGACY_PROJECT} 数据卷，迁移到 ${PROJECT_NAME}（旧卷保留作回滚）"

  # 清理上次失败残留的空新卷；非空且无迁移标记说明来源不明，停止迁移以免覆盖
  for vol in "$MYSQL_VOLUME" "$REDIS_VOLUME"; do
    if volume_exists "$vol"; then
      if [ -z "$(docker ps -aq --filter "volume=$vol" 2>/dev/null)" ] && volume_is_empty "$vol"; then
        docker volume rm "$vol" >/dev/null
        echo "[update] 已清理失败残留的空卷 $vol"
      else
        echo "[update] 目标卷 $vol 已存在且非空（无迁移标记），停止迁移以免覆盖数据" >&2
        echo "[update] 若该卷其实是当前 nest-article 栈的数据（旧项目卷只是回滚备份），请人工确认后删除旧项目卷再重试；脚本不会自动覆盖" >&2
        exit 1
      fi
    fi
  done

  # 先 stop 不删容器：复制失败时可直接 start 回滚，旧栈与旧卷保持原样
  if [ -n "$(project_containers "$LEGACY_PROJECT")" ]; then
    echo "[update] 停止旧项目容器（保留数据卷）"
    docker compose -p "$LEGACY_PROJECT" stop
  fi

  docker volume create "$MYSQL_VOLUME" >/dev/null
  docker volume create "$REDIS_VOLUME" >/dev/null

  if ! copy_volume "$LEGACY_MYSQL_VOLUME" "$MYSQL_VOLUME"; then
    abort_migration "MySQL 数据卷复制失败"
  fi
  if ! mysql_volume_ready "$MYSQL_VOLUME"; then
    abort_migration "MySQL 数据卷复制后校验失败（缺少数据目录）"
  fi
  echo "[update] MySQL 数据卷复制完成"

  if volume_exists "$LEGACY_REDIS_VOLUME"; then
    if ! copy_volume "$LEGACY_REDIS_VOLUME" "$REDIS_VOLUME"; then
      abort_migration "Redis 数据卷复制失败"
    fi
  else
    docker run --rm -e "MIGRATION_MARKER=$MIGRATION_MARKER" -v "$REDIS_VOLUME:/to" "$MIGRATION_IMAGE" \
      sh -c 'touch "/to/$MIGRATION_MARKER"'
  fi
  echo "[update] Redis 数据卷复制完成"

  # 数据已安全写入新卷，再移除旧容器（旧卷保留，可回滚）
  if [ -n "$(project_containers "$LEGACY_PROJECT")" ]; then
    if ! docker compose -p "$LEGACY_PROJECT" down --remove-orphans; then
      echo "[update] 旧项目容器下线失败，未启动新栈；旧卷与新卷均保留" >&2
      rollback_legacy_stack
      exit 1
    fi
  fi
  echo "[update] 旧项目容器已下线，开始以 ${PROJECT_NAME} 启动新栈"
}

# 先拉镜像再迁移：迁移会停旧栈并复制数据卷，若拉取失败（网络/ghcr）站点会一直不可用。
docker compose pull server client admin docs

migrate_legacy_project

docker compose up -d --no-build
docker image prune -f
