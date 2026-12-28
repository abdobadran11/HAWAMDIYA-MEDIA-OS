#!/usr/bin/env bash
# Removes the throwaway stack started by up.sh (only the containers and files it created).
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="$ROOT/.local-supabase"
[ -f "$OUT/gateway.pid" ] && kill "$(cat "$OUT/gateway.pid")" 2>/dev/null
docker rm -f -v hmos-db hmos-auth hmos-rest hmos-files 2>/dev/null
rm -f "$OUT/env" "$OUT/gateway.pid" "$OUT/gateway.log"; exit 0
