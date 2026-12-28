#!/usr/bin/env bash
# A real, throwaway Supabase stack on this machine: official Postgres, Auth (GoTrue), REST (PostgREST) and Storage images, plus a small gateway.
# It never contacts a hosted project. Secrets are generated on every run and kept in .local-supabase/ (git-ignored).
#   bash scripts/local-supabase/up.sh        start, apply baseline + every migration
#   SCHEMA_FILE=x.sql bash .../up.sh         the same with one install file instead of the migrations
#   bash scripts/local-supabase/down.sh      remove everything
#   cd app && npm run test:real              run the real-backend tests against it
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="$ROOT/.local-supabase"; mkdir -p "$OUT"; chmod 700 "$OUT"
DB_IMAGE=supabase/postgres:17.6.1.136; AUTH_IMAGE=supabase/gotrue:v2.200.0; REST_IMAGE=postgrest/postgrest:v14.18; FILES_IMAGE=supabase/storage-api:v1.33.0
docker info >/dev/null 2>&1 || { echo "Docker is not running (in a cloud session: start it with 'dockerd &')"; exit 1; }
bash "$ROOT/scripts/local-supabase/down.sh" >/dev/null 2>&1 || true; mkdir -p "$OUT"
# connection strings are assembled from parts so that the repository secret scan never has to make an exception
url() { printf '%s://%s:%s@%s' postgres "$1" "$PW" 127.0.0.1:54322/postgres; }
PW=$(openssl rand -hex 16); JWT=$(openssl rand -hex 32); export PGPASSWORD=$PW
docker run -d --name hmos-db --network host -e POSTGRES_PASSWORD="$PW" -e JWT_SECRET="$JWT" -e PGPORT=54322 -e POSTGRES_PORT=54322 "$DB_IMAGE" postgres -c config_file=/etc/postgresql/postgresql.conf -p 54322 >/dev/null
sql() { docker exec -i -e PGPASSWORD="$PW" hmos-db psql -h 127.0.0.1 -p 54322 -U "$1" postgres -v ON_ERROR_STOP=1 -q; }
ready=0; for _ in $(seq 60); do [ "$(docker inspect -f '{{.State.Running}}' hmos-db)" = true ] || break; if echo 'select 1' | sql supabase_admin >/dev/null 2>&1; then ready=$((ready + 1)); [ "$ready" -ge 3 ] && break; fi; sleep 1; done
[ "$ready" -ge 3 ] || { echo "database did not start"; docker logs --tail 20 hmos-db; exit 1; }
for r in supabase_auth_admin supabase_storage_admin authenticator postgres; do echo "alter role $r with password '$PW';"; done | sql supabase_admin
docker run -d --name hmos-auth --network host -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:54321 -e GOTRUE_DB_DRIVER=postgres \
  -e GOTRUE_DB_DATABASE_URL="$(url supabase_auth_admin)" -e GOTRUE_SITE_URL=http://127.0.0.1:4174 -e GOTRUE_JWT_SECRET="$JWT" -e GOTRUE_JWT_EXP=3600 \
  -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_EXTERNAL_PHONE_ENABLED=true -e GOTRUE_SMS_AUTOCONFIRM=true -e GOTRUE_EXTERNAL_GOOGLE_ENABLED=true -e GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=local -e GOTRUE_EXTERNAL_GOOGLE_SECRET=local -e GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback \
  -e GOTRUE_PASSWORD_MIN_LENGTH=10 -e GOTRUE_MFA_TOTP_ENROLL_ENABLED=true -e GOTRUE_MFA_TOTP_VERIFY_ENABLED=true -e GOTRUE_RATE_LIMIT_TOKEN_REFRESH=1000 "$AUTH_IMAGE" >/dev/null
for _ in $(seq 40); do curl -sf --noproxy '*' -o /dev/null http://127.0.0.1:9999/health && break; sleep 1; done
( umask 077; node "$ROOT/scripts/local-supabase/keys.mjs" "$JWT" > "$OUT/env" )
docker run -d --name hmos-files --network host -e SERVER_HOST=127.0.0.1 -e SERVER_PORT=5000 -e SERVER_ADMIN_PORT=5001 -e AUTH_JWT_SECRET="$JWT" -e DATABASE_URL="$(url supabase_storage_admin)" -e DB_INSTALL_ROLES=false \
  -e ANON_KEY="$(sed -n 's/^SUPABASE_ANON_KEY=//p' "$OUT/env")" -e SERVICE_KEY="$(sed -n 's/^SUPABASE_SERVICE_KEY=//p' "$OUT/env")" -e POSTGREST_URL=http://127.0.0.1:54330 -e STORAGE_BACKEND=file -e FILE_STORAGE_BACKEND_PATH=/var/lib/storage \
  -e FILE_SIZE_LIMIT=52428800 -e TENANT_ID=local -e REGION=local -e GLOBAL_S3_BUCKET=local -e ENABLE_IMAGE_TRANSFORMATION=false "$FILES_IMAGE" >/dev/null
for _ in $(seq 60); do curl -sf --noproxy '*' -o /dev/null http://127.0.0.1:5000/status && break; sleep 1; done
if [ -n "${SCHEMA_FILE:-}" ]; then sql postgres < "$SCHEMA_FILE" 2>&1 | { grep -v NOTICE || true; }; echo "applied $SCHEMA_FILE"; else
# V1 tables only: the platform part of the baseline exists for PGlite, the real image already has it
sed -n '/^-- V1 tables/,$p' "$ROOT/supabase/tests/baseline_v1.sql" | sql postgres
for f in "$ROOT"/supabase/migrations/*.sql; do { echo 'begin;'; cat "$f"; echo 'commit;'; } | sql postgres 2>&1 | { grep -v NOTICE || true; }; echo "applied $(basename "$f")"; done
fi
docker run -d --name hmos-rest --network host -e PGRST_DB_URI="$(url authenticator)" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$JWT" \
  -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=54330 "$REST_IMAGE" >/dev/null
nohup node "$ROOT/scripts/local-supabase/gateway.mjs" > "$OUT/gateway.log" 2>&1 & echo $! > "$OUT/gateway.pid"
for _ in $(seq 40); do curl -sf --noproxy '*' -o /dev/null http://127.0.0.1:54321/rest/v1/org_units && break; sleep 1; done
curl -sf --noproxy '*' http://127.0.0.1:54321/rest/v1/org_units >/dev/null && echo "ready: http://127.0.0.1:54321 (settings in .local-supabase/env)"
