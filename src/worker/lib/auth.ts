import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';
import type { Rol } from '../../shared/tipos';
import { supabaseAdmin } from './supabase';

/** Exige sesión de una persona del equipo de un negocio. Si tiene varios negocios, X-Negocio elige cuál. */
export const requiere =
  (...roles: Rol[]): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return c.json({ error: 'Inicia sesión' }, 401);
    const sb = supabaseAdmin(c.env);
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return c.json({ error: 'Tu sesión expiró, vuelve a entrar' }, 401);
    const { data: filas } = await sb.from('miembros').select('*, negocio:negocios(*)').eq('user_id', data.user.id).eq('activo', true);
    const elegido = c.req.header('X-Negocio');
    const fila = (filas ?? []).find((f) => !elegido || f.negocio_id === elegido) ?? filas?.[0];
    if (!fila) return c.json({ error: 'Tu cuenta no está ligada a ningún negocio activo.' }, 403);
    const { negocio, ...miembro } = fila;
    if (negocio.demo && negocio.expira_en && Date.parse(negocio.expira_en) < Date.now()) return c.json({ error: 'La demostración terminó. Puedes iniciar otra cuando quieras.' }, 410);
    if (roles.length && !roles.includes(miembro.rol) && miembro.rol !== 'dueno') return c.json({ error: 'Esto solo lo puede hacer quien administra el negocio' }, 403);
    c.set('miembro', miembro);
    c.set('negocio', negocio);
    await next();
  };

/** Dueño o administrador. */
export const esAdmin = (rol: Rol) => rol === 'dueno' || rol === 'admin';
