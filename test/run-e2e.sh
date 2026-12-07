#!/usr/bin/env bash
# Ende-til-ende-test af appen mod en lokal Postgres med de rigtige regler.
# Kræver: psql/Postgres kørende, node, playwright (globalt) og "npm install" i test/.
# Kør som root (bruger "su postgres" til databasen).
set -euo pipefail
cd "$(dirname "$0")"
DIR=$(pwd)
NODE=$(command -v node)
DB=voeu_e2e
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d postgres -c 'drop database if exists $DB' -c 'create database $DB'"
for f in "$DIR/../supabase/test/stub.sql" "$DIR/../supabase/001_schema.sql" "$DIR/../supabase/002_platform_admin.sql" "$DIR/../supabase/003_guest_link.sql" "$DIR/../supabase/004_share_links_countdown_feedback.sql" "$DIR/../supabase/005_guest_lockdown.sql" "$DIR/../supabase/006_privacy.sql" "$DIR/../supabase/007_gift_ideas.sql" "$DIR/../supabase/008_recovery_no_expiry.sql" "$DIR/../supabase/009_idea_feedback.sql" "$DIR/../supabase/010_multi_device.sql"; do
  su postgres -c "psql -v ON_ERROR_STOP=1 -q -d $DB -f $f" >/dev/null
done
su postgres -c "cd $DIR && CSP=1 PGDATABASE=$DB $NODE server.mjs" >/tmp/voeu-server.log 2>&1 &
SRV=$!
trap 'pkill -f "server.mjs" 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null http://localhost:8765/ && break; sleep 0.3; done
PGDATABASE=$DB $NODE e2e.mjs
