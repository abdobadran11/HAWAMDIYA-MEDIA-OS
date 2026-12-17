#!/usr/bin/env bash
# Fails if a build directory meant for the PUBLIC deploy contains anything that is not browser output:
# source maps, TypeScript/test/e2e/migration/doc files, env files, keys, version-control data.
# usage: check-deploy-bundle.sh <dir> [<dir>...]
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: $0 <dir>..."; exit 2; }
bad=0
for d in "$@"; do
  [ -d "$d" ] || { echo "not a directory: $d"; exit 2; }
  while IFS= read -r f; do echo "forbidden in public bundle: $f"; bad=1; done < <(
    find "$d" \( -type l -o -name '*.map' -o -name '*.ts' -o -name '*.tsx' -o -name '*.sql' -o -name '*.md' -o -name '.env*' -o -name '*.pem' -o -name '*.key' \
      -o -name '.git' -o -name 'node_modules' -o -name 'tests' -o -name 'e2e' -o -name 'supabase' -o -name 'docs' -o -name '*.pdf' -o -name '*.zip' \) -print 2>/dev/null | sort)
  # sourceMappingURL comments would point browsers at maps that must not exist
  if grep -rIl --include='*.js' --include='*.css' 'sourceMappingURL=' "$d" 2>/dev/null | head -3 | grep .; then echo "sourceMappingURL reference found"; bad=1; fi
done
[ "$bad" -eq 0 ] && echo "deploy bundle: clean" || { echo "deploy bundle: FORBIDDEN CONTENT"; exit 1; }
