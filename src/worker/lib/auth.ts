import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';
import type { Perfil, Rol } from '../../shared/tipos';
import { supabaseAdmin } from './supabase';

/** Exige sesión de Supabase de una persona activa del equipo y, si se indica, uno de los roles. */
export const requiere =
  (...roles: Rol[]): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return c.json({ error: 'Inicia sesión' }, 401);
    const sb = supabaseAdmin(c.env);
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return c.json({ error: 'Tu sesión expiró, vuelve a entrar' }, 401);
    const { data: perfil } = await sb
      .from('perfiles')
      .select('id, nombre, rol, sucursal_id, punto_venta, activo')
      .eq('id', data.user.id)
      .maybeSingle();
    if (!perfil || !perfil.activo) return c.json({ error: 'Tu cuenta no está activa. Pide acceso al administrador.' }, 403);
    if (roles.length && !roles.includes(perfil.rol) && perfil.rol !== 'admin') return c.json({ error: 'No tienes permiso para esto' }, 403);
    const { activo: _a, ...p } = perfil;
    c.set('perfil', p as Perfil);
    await next();
  };
