#!/usr/bin/env bash
set -euo pipefail
CID=$(docker ps -qf name=nuna-db | head -1)
docker exec "$CID" psql -U treexusr -d nuna_db -Atqc \
  "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename ~ 'otp|verif|code|challenge' ORDER BY 1;"
docker exec "$CID" psql -U treexusr -d nuna_db -c \
  "\dt *otp*"
