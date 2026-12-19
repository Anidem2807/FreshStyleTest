// Vuelve a crear las cuentas del equipo de un respaldo, con el mismo id (así ventas, citas y perfiles siguen ligados).
// Úsalo solo en un proyecto de Supabase nuevo, ANTES de correr el SQL de scripts/restaurar-respaldo.mjs.
// Uso: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/restaurar-cuentas.mjs 2026-12-20.json.gz
// Supabase no guarda contraseñas en el respaldo: cada cuenta recibe una contraseña temporal que se imprime aquí.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const [archivo] = process.argv.slice(2);
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!archivo || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Uso: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/restaurar-cuentas.mjs <respaldo.json.gz>');
  process.exit(1);
}
const crudo = readFileSync(archivo);
const { usuarios = [] } = JSON.parse((crudo[0] === 0x1f && crudo[1] === 0x8b ? gunzipSync(crudo) : crudo).toString('utf8'));

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
for (const u of usuarios) {
  const password = randomBytes(9).toString('base64url');
  const { error } = await sb.auth.admin.createUser({
    id: u.id, email: u.email, phone: u.phone || undefined, password, email_confirm: true,
    user_metadata: u.user_metadata, app_metadata: u.app_metadata,
  });
  console.log(error ? `✗ ${u.email}: ${error.message}` : `✓ ${u.email}  contraseña temporal: ${password}`);
}
