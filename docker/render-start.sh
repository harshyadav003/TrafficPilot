
#!/bin/sh

set -eu

echo "Starting TrafficPilot Cloud..."

# Validate required environment variables
: "${API_KEY:?API_KEY is required}"
: "${ADMIN_API_KEY:?ADMIN_API_KEY is required}"
: "${SESSION_SECRET:?SESSION_SECRET is required}"
: "${ADMIN_PASSWORD_HASH:?ADMIN_PASSWORD_HASH is required}"
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${REDIS_URL:?REDIS_URL is required}"

export PORT="${PORT:-10000}"

mkdir -p /run/nginx
mkdir -p /etc/nginx/http.d

# Generate cloud-compatible Nginx configuration
sed \
  -e 's/listen 80;/listen ${PORT};/' \
  -e 's/gateway:4000/127.0.0.1:4000/g' \
  -e 's/X-Forwarded-Proto $scheme;/X-Forwarded-Proto https;/' \
  /app/nginx.conf.template \
  | envsubst '${PORT} ${API_KEY} ${ADMIN_API_KEY}' \
  > /etc/nginx/http.d/default.conf

# Validate Nginx configuration
nginx -t

echo "Nginx configuration validated."
echo "Starting TrafficPilot services..."

exec supervisord -c /app/render-supervisord.conf
