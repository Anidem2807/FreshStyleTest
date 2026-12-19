import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { anotar } from '../lib/bitacora';
import type { Rol } from '../../shared/tipos';

// Rutas del personal (requieren sesión).
export const equipo = new Hono<AppEnv>();

equipo.get('/yo', requiere(), (c) => c.json(c.get('perfil')));

const ROLES: Rol[] = ['admin', 'barbero', 'vendedor'];
// 'barbero' marca a un administrador que también atiende citas (Snoop: dueño y barbero).
const PERMISOS_EXTRA = ['inventario', 'barbero'];

equipo.get('/usuarios', requiere('admin'), async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data, error } = await sb.from('perfiles').select('*').order('creado');
  if (error) return fallo(c, error);
  const { data: auth } = await sb.auth.admin.listUsers({ perPage: 200 });
  const correos = new Map(auth?.users.map((u) => [u.id, u.email]) ?? []);
  return c.json(data.map((p) => ({ id: p.id, nombre: p.nombre, rol: p.rol, punto_venta: p.punto_venta, activo: p.activo, creado: p.creado, permisos: p.permisos ?? [], email: correos.get(p.id) ?? null })));
});

// Alta de una persona del equipo con su rol. Si es barbero, recibe el horario inicial.
equipo.post('/usuarios', requiere('admin'), async (c) => {
  const b = await c.req.json<{ nombre?: string; email?: string; password?: string; rol?: Rol; punto_venta?: string }>();
  const nombre = b.nombre?.trim();
  const email = b.email?.trim().toLowerCase();
  if (!nombre || !email || !/^\S+@\S+\.\S+$/.test(email)) return c.json({ error: 'Escribe nombre y un correo válido' }, 400);
  if (!b.rol || !ROLES.includes(b.rol)) return c.json({ error: 'Elige un rol' }, 400);
  if (!b.password || b.password.length < 8) return c.json({ error: 'La contraseña debe tener al menos 8 caracteres' }, 400);

  const sb = supabaseAdmin(c.env);
  const { data, error } = await sb.auth.admin.createUser({
    email,
    password: b.password,
    email_confirm: true,
    user_metadata: { nombre },
    app_metadata: { rol: b.rol },
  });
  if (error) return c.json({ error: error.message.includes('already') ? 'Ese correo ya tiene cuenta' : error.message }, 400);

  const id = data.user.id;
  const { data: sucursal } = await sb.from('sucursales').select('id').order('creado').limit(1).maybeSingle();
  await sb
    .from('perfiles')
    .update({ nombre, rol: b.rol, activo: true, punto_venta: b.punto_venta || 'Sucursal', sucursal_id: sucursal?.id ?? null })
    .eq('id', id);
  if (b.rol === 'barbero') await sb.rpc('horario_inicial', { barbero: id });
  await anotar(sb, c.get('perfil'), 'equipo.crear', { usuario_id: id, nombre, rol: b.rol });
  return c.json({ id }, 201);
});

equipo.patch('/usuarios/:id', requiere('admin'), async (c) => {
  const b = await c.req.json<{ nombre?: string; email?: string; password?: string; rol?: Rol; activo?: boolean; punto_venta?: string; permisos?: string[] }>();
  const id = c.req.param('id');
  // Correo y contraseña viven en Supabase Auth: se cambian con la llave secreta, sin correo de confirmación.
  const authCambios: { email?: string; email_confirm?: boolean; password?: string; user_metadata?: Record<string, unknown> } = {};
  if (b.email !== undefined) {
    const email = b.email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return c.json({ error: 'Escribe un correo válido' }, 400);
    authCambios.email = email;
    authCambios.email_confirm = true;
  }
  if (b.password !== undefined) {
    if (b.password.length < 8) return c.json({ error: 'La contraseña debe tener al menos 8 caracteres' }, 400);
    authCambios.password = b.password;
  }
  if (b.nombre?.trim()) authCambios.user_metadata = { nombre: b.nombre.trim() };
  const cambios: Record<string, unknown> = {};
  if (b.nombre?.trim()) cambios.nombre = b.nombre.trim();
  if (b.rol && ROLES.includes(b.rol)) cambios.rol = b.rol;
  if (typeof b.activo === 'boolean') cambios.activo = b.activo;
  if (b.punto_venta) cambios.punto_venta = b.punto_venta;
  if (Array.isArray(b.permisos)) cambios.permisos = b.permisos.filter((x) => PERMISOS_EXTRA.includes(x));
  if (c.req.param('id') === c.get('perfil').id && (cambios.activo === false || (cambios.rol && cambios.rol !== 'admin')))
    return c.json({ error: 'No puedes quitarte tu propio acceso de administrador' }, 400);
  const sb = supabaseAdmin(c.env);
  if (Object.keys(authCambios).length) {
    const { error } = await sb.auth.admin.updateUserById(id, authCambios);
    if (error) {
      const m = error.message.toLowerCase();
      return c.json({ error: m.includes('already') || m.includes('registered') || m.includes('exists') ? 'Ese correo ya lo usa otra cuenta' : error.message }, 400);
    }
  }
  const { data: antes } = await sb.from('perfiles').select('rol, permisos').eq('id', c.req.param('id')).maybeSingle();
  // Un barbero que pasa a administrador sigue atendiendo: conserva su horario, citas y ventas (es la misma cuenta).
  if (antes?.rol === 'barbero' && cambios.rol === 'admin') {
    const base = (cambios.permisos as string[] | undefined) ?? (antes.permisos ?? []);
    cambios.permisos = [...new Set([...base, 'barbero'])];
  }
  if (Object.keys(cambios).length) {
    const { error } = await sb.from('perfiles').update(cambios).eq('id', id);
    if (error) return fallo(c, error);
  }
  if (cambios.rol) await sb.auth.admin.updateUserById(c.req.param('id'), { app_metadata: { rol: cambios.rol } });
  // Si ahora atiende citas y aún no tiene horario, recibe el horario inicial.
  if ((cambios.permisos as string[] | undefined)?.includes('barbero') || cambios.rol === 'barbero') {
    const { count } = await sb.from('horario_semanal').select('dia', { count: 'exact', head: true }).eq('barbero_id', c.req.param('id'));
    if (!count) await sb.rpc('horario_inicial', { barbero: c.req.param('id') });
  }
  if (Object.keys(cambios).length || authCambios.email || authCambios.password)
    await anotar(sb, c.get('perfil'), 'equipo.editar', {
      usuario_id: id,
      ...cambios,
      ...(authCambios.email ? { email: authCambios.email } : {}),
      ...(authCambios.password ? { password: 'cambiada' } : {}),
    });
  return c.json({ ok: true });
});

// Borra una cuenta que no tiene historial. Si ya vendió, cobró o tuvo citas, la base lo impide y conviene pausarla.
equipo.delete('/usuarios/:id', requiere('admin'), async (c) => {
  const id = c.req.param('id');
  if (id === c.get('perfil').id) return c.json({ error: 'No puedes borrar tu propia cuenta' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data: antes } = await sb.from('perfiles').select('nombre').eq('id', id).maybeSingle();
  const { error } = await sb.auth.admin.deleteUser(id);
  if (error)
    return c.json({ error: 'Tiene ventas, citas o movimientos registrados, así que no se puede borrar. Pausa su acceso para que ya no entre.' }, 409);
  await anotar(sb, c.get('perfil'), 'equipo.borrar', { usuario_id: id, nombre: antes?.nombre ?? null });
  return c.json({ ok: true });
});
