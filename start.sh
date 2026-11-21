#!/usr/bin/env bash
set -euo pipefail

APP_NAME="daily-log"
IMAGE_NAME="daily-log"
PORT=13003
DB_FILE="db.sqlite"
ENV_FILE=".env"
CONTAINER_DB_URL="file:/app/db.sqlite"

if [[ ! -f "$ENV_FILE" ]]; then
  cat > "$ENV_FILE" <<'EOF'
# 请替换所有占位值后再重新运行 start.sh
NEXTAUTH_SECRET=REPLACE_ME
NEXTAUTH_URL=https://your-domain.example.com
DATABASE_URL=file:/app/db.sqlite
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=REPLACE_ME
EOF
  echo "已生成 .env 模板。请先填写 NEXTAUTH_SECRET（openssl rand -base64 32）、NEXTAUTH_URL 与管理员强口令，再重新运行。" >&2
  exit 1
fi

# 启动前校验：弱密钥会讓会话可被伪造，错误的 DATABASE_URL 会让容器重建丢数据。
if ! grep -qE '^NEXTAUTH_SECRET="?[^"[:space:]]{32,}"?$' "$ENV_FILE" \
   || grep -qiE '^NEXTAUTH_SECRET="?(change-me|REPLACE_ME)"?$' "$ENV_FILE"; then
  echo "ERROR: .env 中 NEXTAUTH_SECRET 缺失、过短或仍是占位值。请用 openssl rand -base64 32 生成。" >&2
  exit 1
fi
if ! grep -qE '^DATABASE_URL="?file:/app/db\.sqlite"?$' "$ENV_FILE"; then
  echo "ERROR: .env 中 DATABASE_URL 必须为 ${CONTAINER_DB_URL}（容器内挂载卷路径），否则重建容器会丢失全部日志。" >&2
  exit 1
fi
if ! grep -qE '^NEXTAUTH_URL="?(https://|http://(localhost|127\.0\.0\.1))' "$ENV_FILE"; then
  echo "ERROR: .env 中 NEXTAUTH_URL 必须是实际对外的 https 地址（本地调试可用 localhost）。" >&2
  exit 1
fi

# Ensure database file exists on host, and keep a copy before redeploying
if [[ -f "$DB_FILE" ]]; then
  mkdir -p backup
  cp "$DB_FILE" "backup/db.sqlite.$(date +%Y%m%d%H%M%S).bak"
  echo "已备份现有数据库到 backup/"
else
  touch "$DB_FILE"
fi

# Build image
docker build -t "$IMAGE_NAME" .

# Remove existing container if present
if docker ps -a --format '{{.Names}}' | grep -q "^${APP_NAME}$"; then
  docker rm -f "$APP_NAME" >/dev/null
fi

# Run container with DB + uploads mapped to host.
# 只绑定回环地址，由 nginx 提供 TLS；绝不把 HTTP 端口直接暴露到公网。
mkdir -p uploads
docker run -d --name "$APP_NAME" \
  --restart unless-stopped \
  -p "127.0.0.1:${PORT}:${PORT}" \
  -v "$(pwd)/${DB_FILE}:/app/db.sqlite" \
  -v "$(pwd)/uploads:/app/uploads" \
  --env-file "$ENV_FILE" \
  "$IMAGE_NAME"
