#!/usr/bin/env bash
# Scans the WHOLE git history (every ref) for credential-shaped strings and for office/PDF/ZIP files that must never be public.
# Prints only commit, path and pattern NAME — never the matched text. Exit 1 when something is found.
set -euo pipefail
cd "$(dirname "$0")/.."
declare -A PATTERNS=(
  [supabase_pat]='sbp_[A-Za-z0-9]{30,}'
  [supabase_secret]='sb_secret_[A-Za-z0-9_-]{20,}'
  [jwt]='eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}'
  [private_key]='-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----'
  [github_token]='gh[pousr]_[A-Za-z0-9]{36,}'
  [aws_key]='AKIA[0-9A-Z]{16}'
  [assigned_secret]='(SERVICE_ROLE_KEY|SUPABASE_ACCESS_TOKEN|DATABASE_URL)[[:space:]]*[:=][[:space:]]*["'\'']?[A-Za-z0-9._:/@-]{16,}'
)
EXCLUDE=':(exclude)scripts/scan-secrets.sh :(exclude)scripts/scan-history.sh :(exclude)app/tests/security'
bad=0
for name in "${!PATTERNS[@]}"; do
  # -G on revisions: list commits whose diff adds a line matching the pattern (pickaxe regex), without printing the line
  hits=$(git log --all --pickaxe-regex -S"${PATTERNS[$name]}" --format='%h' -- . $EXCLUDE 2>/dev/null || true)
  if [ -n "$hits" ]; then echo "[$name] commits: $(echo "$hits" | tr '\n' ' ')"; bad=1; fi
done
files=$(git log --all --diff-filter=A --name-only --format='' | sort -u | grep -iE '\.(pdf|docx?|xlsx?|zip)$' | grep -v -E '^(assets/brand/|reference/)' || true)
if [ -n "$files" ]; then echo "[office_files] $files"; bad=1; fi
[ "$bad" -eq 0 ] && echo "history scan: clean" || { echo "history scan: FINDINGS (review; rotate anything real)"; exit 1; }
