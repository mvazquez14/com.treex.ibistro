#!/usr/bin/env bash
set -euo pipefail
CID=$(docker ps -qf name=nuna-db | head -1)
docker exec "$CID" psql -U treexusr -d nuna_db -c '\d user_otps'
docker exec "$CID" psql -U treexusr -d nuna_db -c \
  "SELECT id, user_id, purpose, channel, code, created_at, expires_at, used_at FROM user_otps ORDER BY created_at DESC LIMIT 5;"
