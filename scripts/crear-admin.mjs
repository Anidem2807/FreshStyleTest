// Crea la primera cuenta de administrador (después se agregan las demás desde la app, en Equipo).
// Uso: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/crear-admin.mjs "Cheke" correo@ejemplo.com 'contraseña-larga'
import { createClient } from '@supabase/supabase-js';

const [nombre, email, password] = process.argv.slice(2);
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!nombre || !email || !password || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Uso: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/crear-admin.mjs "Nombre" correo contraseña');
  process.exit(1);
}
if (password.length < 8) {
  console.error('La contraseña debe tener al menos 8 caracteres');
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data, error } = await sb.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { nombre },
  app_metadata: { rol: 'admin' },
});
if (error) {
  console.error('No se pudo crear:', error.message);
  process.exit(1);
}
const { data: suc } = await sb.from('sucursales').select('id').limit(1).maybeSingle();
await sb.from('perfiles').update({ nombre, rol: 'admin', activo: true, sucursal_id: suc?.id ?? null }).eq('id', data.user.id);
console.log(`Listo: ${nombre} <${email}> es administrador.`);
