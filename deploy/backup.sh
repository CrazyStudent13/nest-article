#!/usr/bin/env bash
# 备份：MySQL 全库 + 上传目录 + .env（含密钥，权限 600）
# 在仓库根目录执行（脚本内已 cd 到根目录）；建议由 1Panel 计划任务每天调用
# 环境变量：
#   BACKUP_DIR       备份目录（默认 ./backups，建议放数据盘如 /opt/backups/nest-article）
#   RETENTION_DAYS   保留天数（默认 7）
# 恢复方法见 apps/docs/deploy-online/launch-checklist.md
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# 数据库：容器内读取 MYSQL_ROOT_PASSWORD / MYSQL_DATABASE，密码不出现在宿主命令行
echo "[backup] 导出 MySQL 全库..."
TMP_DB="$BACKUP_DIR/db-$STAMP.sql.gz.tmp"
docker exec blog-mysql sh -c \
  'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --set-gtid-purged=OFF "$MYSQL_DATABASE"' \
  | gzip > "$TMP_DB"
mv "$TMP_DB" "$BACKUP_DIR/db-$STAMP.sql.gz"

# 上传目录：bind mount 在宿主 apps/server/upload
echo "[backup] 打包上传目录..."
TMP_UP="$BACKUP_DIR/uploads-$STAMP.tar.gz.tmp"
tar -czf "$TMP_UP" -C apps/server upload
mv "$TMP_UP" "$BACKUP_DIR/uploads-$STAMP.tar.gz"

# .env：恢复环境所需的全部配置，含密钥，权限收紧
echo "[backup] 备份 .env（含密钥，600）..."
install -m 600 .env "$BACKUP_DIR/env-$STAMP.env"

echo "[backup] 清理 ${RETENTION_DAYS} 天前的备份..."
find "$BACKUP_DIR" -type f -mtime +"$RETENTION_DAYS" -delete

echo "[backup] 当前备份："
ls -lh "$BACKUP_DIR" | tail -n 5
echo "[backup] 完成：$BACKUP_DIR"
