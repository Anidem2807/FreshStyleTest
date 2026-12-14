import { Hono, type MiddlewareHandler } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { correoValido } from '../../shared/agenda';
import { diaEn } from '../../shared/fechas';
import { PLANES } from '../../shared/planes';

// Panel de la plataforma (súper administrador). Solo usuarios en plataforma_admins.
// La primera cuenta (o una nueva) se da de alta con el código secreto ADMIN_CODIGO del Worker.

export const admin = new Hono<AppEnv>();

const soloPlataforma: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return c.json({ error: 'Inicia sesión' }, 401);
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.auth.getUser(token);
  if (!data.user) return c.json({ error: 'Tu sesión expiró, vuelve a entrar' }, 401);
  const { data: fila } = await sb.from('plataforma_admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  if (!fila) return c.json({ error: 'Esta cuenta no administra la plataforma' }, 403);
  await next();
};
admin.use('/admin/*', async (c, next) => (c.req.path.endsWith('/admin/alta') ? next() : soloPlataforma(c, next)));

/** Alta de administrador con el código secreto. Si el correo ya tiene cuenta, se le da acceso con su contraseña actual. */
admin.post('/admin/alta', async (c) => {
  const b = await c.req.json<{ correo: string; password: string; codigo: string }>();
  if (!c.env.ADMIN_CODIGO || b.codigo !== c.env.ADMIN_CODIGO) return c.json({ error: 'Código incorrecto' }, 403);
  const sb0 = supabaseAdmin(c.env);
  const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');
  const conSesion = token ? (await sb0.auth.getUser(token)).data.user : null;
  if (conSesion) {
    await sb0.from('plataforma_admins').upsert({ user_id: conSesion.id });
    return c.json({ ok: true });
  }
  const correo = String(b.correo ?? '').trim().toLowerCase();
  if (!correoValido(correo) || String(b.password ?? '').length < 10) return c.json({ error: 'Correo válido y contraseña de al menos 10 caracteres' }, 400);
  const sb = supabaseAdmin(c.env);
  let userId: string | undefined;
  const { data: nuevo, error } = await sb.auth.admin.createUser({ email: correo, password: b.password, email_confirm: true, user_metadata: { plataforma: true } });
  if (nuevo?.user) userId = nuevo.user.id;
  else if (/already|registered|exists/i.test(error?.message ?? '')) {
    // Ya existe: comprobamos la contraseña iniciando sesión con ella.
    const r = await fetch(`${c.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: c.env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: correo, password: b.password }) });
    const j = (await r.json().catch(() => ({}))) as { user?: { id: string } };
    if (!r.ok || !j.user) return c.json({ error: 'Ese correo ya tiene cuenta y la contraseña no coincide' }, 403);
    userId = j.user.id;
  }
  if (!userId) return c.json({ error: 'No se pudo crear la cuenta' }, 500);
  await sb.from('plataforma_admins').upsert({ user_id: userId });
  return c.json({ ok: true });
});

admin.get('/admin/yo', (c) => c.json({ ok: true }));

async function maxDemos(sb: SupabaseClient) {
  const { data } = await sb.from('plataforma_ajustes').select('valor').eq('clave', 'max_demos').maybeSingle();
  return Number(data?.valor ?? 50);
}

admin.get('/admin/resumen', async (c) => {
  const sb = supabaseAdmin(c.env);
  const ahora = new Date().toISOString();
  const mes = diaEn(new Date(), 'America/Mexico_City').slice(0, 7);
  const contar = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const [reales, demos, suspendidos, citasMes, citasEnLinea, avisosMes, porPlan] = await Promise.all([
    contar(sb.from('negocios').select('id', { count: 'exact', head: true }).eq('demo', false)),
    contar(sb.from('negocios').select('id', { count: 'exact', head: true }).eq('demo', true).gt('expira_en', ahora)),
    contar(sb.from('negocios').select('id', { count: 'exact', head: true }).eq('activo', false)),
    contar(sb.from('citas').select('id, negocio:negocios!inner(demo)', { count: 'exact', head: true }).eq('negocio.demo', false).gte('creado_en', `${mes}-01`)),
    contar(sb.from('citas').select('id, negocio:negocios!inner(demo)', { count: 'exact', head: true }).eq('negocio.demo', false).eq('origen', 'en_linea').gte('creado_en', `${mes}-01`)),
    contar(sb.from('avisos').select('id, negocio:negocios!inner(demo)', { count: 'exact', head: true }).eq('negocio.demo', false).gte('creado_en', `${mes}-01`)),
    sb.from('negocios').select('plan').eq('demo', false),
  ]);
  const planes = Object.fromEntries(PLANES.map((p) => [p.id, 0]));
  for (const n of porPlan.data ?? []) planes[n.plan] = (planes[n.plan] ?? 0) + 1;
  const ingresoMensual = PLANES.reduce((a, p) => a + p.precio * (planes[p.id] ?? 0), 0);
  return c.json({ reales, demos, suspendidos, citasMes, citasEnLinea, avisosMes, planes, ingresoMensual, maxDemos: await maxDemos(sb), salud: { correo: !!c.env.RESEND_API_KEY, whatsapp: !!(c.env.WHATSAPP_TOKEN && c.env.WHATSAPP_PHONE_ID), respaldos: !!c.env.RESPALDOS } });
});

admin.get('/admin/negocios', async (c) => {
  const sb = supabaseAdmin(c.env);
  const demo = c.req.query('tipo') === 'demo';
  let q = sb
    .from('negocios')
    .select('id, slug, nombre, giro, plan, prueba_hasta, demo, expira_en, activo, notas_admin, cortesia, pagado_hasta, creado_en, correo, telefono, miembros(id, nombre, rol, correo, user_id, activo)')
    .eq('demo', demo)
    .order('creado_en', { ascending: false })
    .limit(200);
  const texto = c.req.query('q')?.trim();
  if (texto) q = q.or(`nombre.ilike.%${texto.replace(/[%,()]/g, '')}%,slug.ilike.%${texto.replace(/[%,()]/g, '')}%`);
  const { data } = await q;
  const ids = (data ?? []).map((n) => n.id);
  const { data: citas } = ids.length ? await sb.from('citas').select('negocio_id').in('negocio_id', ids) : { data: [] };
  const conteo = new Map<string, number>();
  for (const x of citas ?? []) conteo.set(x.negocio_id, (conteo.get(x.negocio_id) ?? 0) + 1);
  return c.json((data ?? []).map((n) => ({ ...n, citas: conteo.get(n.id) ?? 0 })));
});

admin.put('/admin/negocios/:id', async (c) => {
  const b = await c.req.json<{ plan?: string; prueba_hasta?: string | null; activo?: boolean; notas_admin?: string; cortesia_dias?: number; pagado_hasta?: string | null }>();
  const cambios: Record<string, unknown> = {};
  if (b.plan && PLANES.some((p) => p.id === b.plan)) cambios.plan = b.plan;
  if ('prueba_hasta' in b) cambios.prueba_hasta = b.prueba_hasta && !Number.isNaN(Date.parse(b.prueba_hasta)) ? new Date(b.prueba_hasta).toISOString() : null;
  if (typeof b.activo === 'boolean') cambios.activo = b.activo;
  if (b.cortesia_dias !== undefined) {
    const dias = Math.round(Number(b.cortesia_dias));
    if (!(dias >= 1 && dias <= 730)) return c.json({ error: 'Entre 1 y 730 días' }, 400);
    cambios.prueba_hasta = new Date(Date.now() + dias * 864e5).toISOString();
    cambios.cortesia = true;
  }
  if ('pagado_hasta' in b) cambios.pagado_hasta = b.pagado_hasta && !Number.isNaN(Date.parse(b.pagado_hasta)) ? new Date(`${b.pagado_hasta.slice(0, 10)}T23:59:59-06:00`).toISOString() : null;
  if (typeof b.notas_admin === 'string') cambios.notas_admin = b.notas_admin.slice(0, 1000) || null;
  const { data, error } = await supabaseAdmin(c.env).from('negocios').update(cambios).eq('id', c.req.param('id')).select('id, plan, prueba_hasta, activo, notas_admin, cortesia, pagado_hasta').single();
  if (error) return c.json({ error: 'No se guardó' }, 500);
  return c.json(data);
});

/** Borra un negocio con todo lo suyo y las cuentas de su equipo que no estén en otro negocio ni sean administradoras. */
async function borrarNegocio(sb: SupabaseClient, id: string) {
  const { data: miembros } = await sb.from('miembros').select('user_id').eq('negocio_id', id).not('user_id', 'is', null);
  await sb.from('negocios').delete().eq('id', id);
  for (const m of miembros ?? []) {
    const [{ count }, { data: esAdmin }] = await Promise.all([
      sb.from('miembros').select('id', { count: 'exact', head: true }).eq('user_id', m.user_id),
      sb.from('plataforma_admins').select('user_id').eq('user_id', m.user_id).maybeSingle(),
    ]);
    if (!count && !esAdmin) await sb.auth.admin.deleteUser(m.user_id).catch(() => {});
  }
}

admin.delete('/admin/negocios/:id', async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data: n } = await sb.from('negocios').select('id, slug').eq('id', c.req.param('id')).maybeSingle();
  if (!n) return c.json({ error: 'No encontrado' }, 404);
  if (c.req.query('confirmar') !== n.slug) return c.json({ error: 'Escribe la dirección del negocio para confirmar' }, 400);
  await borrarNegocio(sb, n.id);
  return c.json({ ok: true });
});

admin.post('/admin/demos/limpiar', async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('negocios').select('id').eq('demo', true).limit(200);
  for (const n of data ?? []) await borrarNegocio(sb, n.id);
  return c.json({ borradas: data?.length ?? 0 });
});

admin.put('/admin/ajustes', async (c) => {
  const b = await c.req.json<{ maxDemos?: number }>();
  const n = Math.round(Number(b.maxDemos));
  if (!(n >= 0 && n <= 1000)) return c.json({ error: 'Entre 0 y 1000' }, 400);
  await supabaseAdmin(c.env).from('plataforma_ajustes').upsert({ clave: 'max_demos', valor: n });
  return c.json({ maxDemos: n });
});

export { maxDemos };
