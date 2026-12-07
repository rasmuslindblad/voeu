#!/usr/bin/env bash
# Kører reglerne mod en tom, lokal Postgres. Kræver psql og en kørende server.
# Brug:  PGUSER=postgres ./run-tests.sh
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-voeu_test}
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -v ON_ERROR_STOP=1 -q -d $DB -f stub.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../001_schema.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../002_platform_admin.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../003_guest_link.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../004_share_links_countdown_feedback.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../005_guest_lockdown.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../006_privacy.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../007_gift_ideas.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../008_recovery_no_expiry.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../009_idea_feedback.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f ../010_multi_device.sql
psql -v ON_ERROR_STOP=1 -q -d $DB -f rls_test.sql 2>&1
