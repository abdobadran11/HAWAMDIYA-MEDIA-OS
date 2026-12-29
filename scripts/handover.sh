#!/usr/bin/env bash
# Builds an independent copy of the system for people who will run it on their own accounts: no addresses, keys, history or internal documents of this project.
#   bash scripts/handover.sh OUTPUT_DIR      writes OUTPUT_DIR/amanati-site and OUTPUT_DIR/amanati-site.zip
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; OUT="$(mkdir -p "$1" && cd "$1" && pwd)"; KIT="$OUT/amanati-site"
[ ! -e "$KIT" ] || { echo "$KIT exists: remove it or choose another folder"; exit 1; }
mkdir -p "$KIT/docs" "$KIT/database"
(cd "$ROOT" && git ls-files -z app assets/brand supabase .gitignore \
  ':!app/e2e' ':!app/e2e-team' ':!app/playwright*.ts' ':!app/scripts/ip' ':!app/scripts/gen-screen-map.ts' ':!app/scripts/gen-permissions-doc.ts' ':!app/scripts/gen-third-party.mjs' \
  ':!app/tests/ip' ':!app/tests/real' ':!app/tests/security-keys.test.ts' ':!app/tests/core/developer.test.ts' ':!app/tests/core/updates.test.ts' ':!app/tests/db/docs.test.ts' | xargs -0 cp --parents -t "$KIT")
cp -r "$ROOT/handover/." "$KIT/"
cp "$ROOT/docs/PERMISSIONS-MATRIX.md" "$ROOT/docs/THIRD-PARTY-NOTICES.md" "$KIT/docs/"
sed '/^> الرابط:/,+1d' "$ROOT/docs/USER-GUIDE-AR.md" > "$KIT/docs/USER-GUIDE-AR.md"
{
  echo '-- قاعدة بيانات الموقع كاملة. شغّل الملف مرة واحدة على مشروع Supabase جديد وفارغ.'
  echo 'begin;'
  sed -n '/^-- V1 tables/,$p' "$ROOT/supabase/tests/baseline_v1.sql"
  for f in "$ROOT"/supabase/migrations/*.sql; do echo; cat "$f"; done
  echo 'commit;'
} > "$KIT/database/1-install.sql"
printf '{\n  "siteUrl": "",\n  "supabaseUrl": "",\n  "publishableKey": "",\n  "googleSiteVerification": "",\n  "googleClientId": "",\n  "blockedProjects": []\n}\n' > "$KIT/app/live.config.json"
(cd "$KIT/app" && node -e '
  const fs = require("fs"); const p = JSON.parse(fs.readFileSync("package.json", "utf8")); p.version = "1.0.0";
  for (const k of ["ip", "docs:permissions", "docs:screens", "test:e2e", "test:e2e:team", "test:real", "test:unit", "test:rls"]) delete p.scripts[k];
  p.scripts.test = "vitest run --hookTimeout 30000"; fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");')
if grep -rnIE 'abdobadran11|humatalwatan|cjpdmewpzzjtogxyibro|hcpgepqaiqjwpnuzthqa|sb_(publishable|secret)_[A-Za-z0-9]{10}|HAWAMDIYA-MEDIA-OS|claude\.ai' "$KIT"; then echo "the copy still names this project"; exit 1; fi
(cd "$OUT" && rm -f amanati-site.zip && zip -qr amanati-site.zip amanati-site)
echo "ready: $OUT/amanati-site.zip ($(du -h "$OUT/amanati-site.zip" | cut -f1), $(find "$KIT" -type f | wc -l) files)"
