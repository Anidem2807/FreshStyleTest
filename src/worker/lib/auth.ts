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
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();
    if (!perfil || !perfil.activo) return c.json({ error: 'Tu cuenta no está activa. Pide acceso al administrador.' }, 403);
    if (roles.length && !roles.includes(perfil.rol) && perfil.rol !== 'admin' && !(roles.includes('barbero') && perfil.permisos?.includes('barbero'))) return c.json({ error: 'No tienes permiso para esto' }, 403);
    const { id, nombre, rol, sucursal_id, punto_venta, permisos } = perfil;
    c.set('perfil', { id, nombre, rol, sucursal_id, punto_venta, permisos: permisos ?? [] } as Perfil);
    await next();
  };

/** Administrador, o alguien del equipo con ese permiso extra (p. ej. 'inventario'). Va después de requiere(). */
export const conPermiso =
  (permiso: string): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const p = c.get('perfil');
    if (p.rol !== 'admin' && !p.permisos?.includes(permiso)) return c.json({ error: 'No tienes permiso para esto' }, 403);
    await next();
  };
