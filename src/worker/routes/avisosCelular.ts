import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { avisarEquipo, endpointValido, llavesVapid } from '../lib/push';

// Avisos al celular de cada cita nueva (Agenda → campana). Los activa quien atiende citas o un administrador.
export const avisosCelular = new Hono<AppEnv>();

const conAgenda = requiere('barbero'); // barbero, permiso "Atiende citas" o administrador

const SIN_TABLA = { error: 'Los avisos al celular todavía no están listos. Intenta más tarde.' };

// Llave pública con la que el navegador crea la suscripción.
avisosCelular.get('/avisos/llave', conAgenda, async (c) => {
  try {
    return c.json({ llave: (await llavesVapid(supabaseAdmin(c.env))).publica });
  } catch (e) {
    console.error(e);
    return c.json(SIN_TABLA, 503);
  }
});

// ¿Este celular ya tiene los avisos activos? (y si recibe los de todos).
avisosCelular.get('/avisos/suscripcion', conAgenda, async (c) => {
  const endpoint = c.req.query('endpoint');
  if (!endpointValido(endpoint)) return c.json({ activa: false, todas: false });
  const { data } = await supabaseAdmin(c.env).from('push_suscripciones').select('todas').eq('endpoint', endpoint).eq('perfil_id', c.get('perfil').id).maybeSingle();
  return c.json({ activa: !!data, todas: !!data?.todas });
});

avisosCelular.post('/avisos/suscripcion', conAgenda, async (c) => {
  const b = await c.req.json<{ endpoint?: string; keys?: { p256dh?: string; auth?: string }; todas?: boolean }>().catch(() => ({}) as Record<string, never>);
  const p256dh = b.keys?.p256dh ?? '';
  const auth = b.keys?.auth ?? '';
  if (!endpointValido(b.endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth))
    return c.json({ error: 'Este navegador no puede recibir avisos. Prueba con Chrome o Safari.' }, 400);
  const perfil = c.get('perfil');
  // "Las de todos" solo para administradores; los demás reciben las suyas.
  const todas = perfil.rol === 'admin' && b.todas === true;
  const { error } = await supabaseAdmin(c.env).from('push_suscripciones')
    .upsert({ endpoint: b.endpoint, perfil_id: perfil.id, p256dh, auth, todas }, { onConflict: 'endpoint' });
  if (error) return error.code === '42P01' || error.code === 'PGRST205' ? c.json(SIN_TABLA, 503) : fallo(c, error);
  return c.json({ activa: true, todas });
});

avisosCelular.delete('/avisos/suscripcion', conAgenda, async (c) => {
  const b = await c.req.json<{ endpoint?: string }>().catch(() => ({}) as Record<string, never>);
  if (!endpointValido(b.endpoint)) return c.json({ ok: true });
  await supabaseAdmin(c.env).from('push_suscripciones').delete().eq('endpoint', b.endpoint).eq('perfil_id', c.get('perfil').id);
  return c.json({ ok: true });
});

// Aviso de prueba a los celulares de quien lo pide.
avisosCelular.post('/avisos/prueba', conAgenda, async (c) => {
  const perfil = c.get('perfil');
  const n = await avisarEquipo(c.env, supabaseAdmin(c.env), perfil.id, () => ({
    titulo: 'Avisos activos',
    cuerpo: 'Así te va a llegar cada cita nueva.',
    url: '/equipo/agenda',
    tag: 'prueba',
  }), undefined, true);
  if (!n) return c.json({ error: 'No pudimos mandar el aviso a este celular. Desactiva y vuelve a activar los avisos.' }, 502);
  return c.json({ entregados: n });
});
