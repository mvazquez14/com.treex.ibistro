#!/usr/bin/env bash
set -euo pipefail
TEST=root@108.181.187.202
PROD=root@38.247.128.114
DUMP=/tmp/ibistro_catalogues.json

echo "==> Export catalogues from Test"
ssh -o StrictHostKeyChecking=no "$TEST" \
  'cd /root/code/ibistro/app && docker compose -f compose.yml -f compose.deploy.yml --project-name ibistro-test cp scripts/promote_platform_catalogues.py backend:/tmp/promote_platform_catalogues.py && docker compose -f compose.yml -f compose.deploy.yml --project-name ibistro-test exec -T -w /app/backend backend python /tmp/promote_platform_catalogues.py --export' \
  > "$DUMP"

python3 - <<'PY'
import json
d = json.load(open("/tmp/ibistro_catalogues.json", encoding="utf-8"))
print("exported categories", len(d["service_categories"]), "provider_types", len(d["platform_provider_types"]))
PY

echo "==> Copy dump + script to Prod"
scp -o StrictHostKeyChecking=no "$DUMP" "$PROD:/tmp/ibistro_catalogues.json"
scp -o StrictHostKeyChecking=no \
  /mnt/c/Users/mavp9/Documents/repositories/com.treex.ibistro/scripts/promote_platform_catalogues.py \
  "$PROD:/root/code/ibistro/app/scripts/promote_platform_catalogues.py"

echo "==> Import catalogues into Prod"
ssh -o StrictHostKeyChecking=no "$PROD" \
  'cd /root/code/ibistro/app && docker compose -f compose.yml -f compose.deploy.yml --project-name ibistro-prd cp scripts/promote_platform_catalogues.py backend:/tmp/promote_platform_catalogues.py && docker compose -f compose.yml -f compose.deploy.yml --project-name ibistro-prd cp /tmp/ibistro_catalogues.json backend:/tmp/ibistro_catalogues.json && docker compose -f compose.yml -f compose.deploy.yml --project-name ibistro-prd exec -T -w /app/backend backend python /tmp/promote_platform_catalogues.py --import /tmp/ibistro_catalogues.json'

echo "==> Catalogue promote done"
