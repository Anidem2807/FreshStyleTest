#!/usr/bin/env bash
# Prueba migraciones + seed + reglas en un Postgres 16 local (sin Supabase).
# Uso: PGHOST=… PGPORT=… PGUSER=postgres ./scripts/probar-sql.sh
set -euo pipefail
cd "$(dirname "$0")/.."
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists snoop_prueba" -c "create database snoop_prueba"
P="psql -v ON_ERROR_STOP=1 -q -d snoop_prueba"
$P -f test/sql/supabase-stub.sql
for f in supabase/migrations/*.sql; do $P -f "$f"; done
$P -f supabase/seed.sql >/dev/null
$P -f test/sql/comportamiento.sql
