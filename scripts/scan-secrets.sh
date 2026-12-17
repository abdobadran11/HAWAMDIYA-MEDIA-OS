#!/usr/bin/env bash
# Fails when the working tree contains something that looks like a real credential.
# Patterns are specific on purpose: the public Supabase publishable key (sb_publishable_…) and the words "service_role"/"anon" are allowed.
set -euo pipefail
cd "$(dirname "$0")/.."
PATTERNS=(
  'sbp_[A-Za-z0-9]{30,}'                                            # Supabase personal access token
  'sb_secret_[A-Za-z0-9_-]{20,}'                                    # Supabase secret key
  'eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}' # any JWT (service_role / anon keys are JWTs)
  '-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----'
  'gh[pousr]_[A-Za-z0-9]{36,}'                                      # GitHub tokens
  'AKIA[0-9A-Z]{16}'                                                # AWS access key id
  '(SERVICE_ROLE_KEY|SUPABASE_ACCESS_TOKEN|DATABASE_URL)[[:space:]]*[:=][[:space:]]*["'\'']?[A-Za-z0-9._:/@-]{16,}'
)
bad=0
for p in "${PATTERNS[@]}"; do
  if git ls-files -z | xargs -0 grep -IEn -e "$p" -- 2>/dev/null | grep -v -E '^(scripts/scan-secrets\.sh|app/tests/security/)'; then bad=1; fi
done
if [ "$bad" -ne 0 ]; then echo "Possible secret committed — see matches above."; exit 1; fi
# Internal documents must never be committed to the public repository.
if git ls-files | grep -iE '\.(pdf|docx?|xlsx?|zip)$' | grep -v -E '^(assets/brand/|reference/)'; then echo "Office/PDF/ZIP files are not allowed outside assets/brand and reference/."; exit 1; fi
echo "secret scan: clean"
