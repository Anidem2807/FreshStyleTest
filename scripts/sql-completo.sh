#!/usr/bin/env bash
# Junta migraciones + datos iniciales en un solo archivo para pegarlo en el SQL Editor de Supabase.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/generar-seed.mjs >/dev/null
{
  for f in supabase/migrations/*.sql; do echo "-- ===== $f"; cat "$f"; echo; done
  echo "-- ===== supabase/seed.sql"; cat supabase/seed.sql
} > supabase/instalar-todo.sql
echo "Creado supabase/instalar-todo.sql"
