#!/usr/bin/env bash
set -euo pipefail
CID=$(docker ps -qf name=nuna-db | head -1)
docker exec "$CID" psql -U treexusr -d nuna_db -c \
  "SELECT u.email, o.code, o.channel, o.purpose, o.is_used, o.created_at, o.expires_at
   FROM user_otps o
   JOIN \"user\" u ON u.id = o.user_id
   ORDER BY o.created_at DESC NULLS LAST
   LIMIT 10;"
docker exec "$CID" psql -U treexusr -d nuna_db -c \
  "SELECT email, phone_number, is_verified, created_at FROM \"user\" WHERE email ILIKE '%e2e-debug%' OR email ILIKE '%mavp90%' ORDER BY created_at DESC NULLS LAST LIMIT 10;"
