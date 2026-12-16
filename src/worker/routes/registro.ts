import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { maxDemos } from './admin';
import { correoValido, sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { PALETAS as PALETAS_BASE, giroPorId } from '../../shared/giros';
import { PLANES, planPorId } from '../../shared/planes';
import { aSlug, slugValido, type Colores } from '../../shared/tipos';

export const registro = new Hono<AppEnv>();

// Subdominios que no se pueden usar como nombre de negocio.
const RESERVADOS = new Set(['www', 'app', 'api', 'demo', 'admin', 'panel', 'ayuda', 'soporte', 'mail', 'correo', 'blog', 'entrar', 'registro', 'planes', 'softservice']);

async function slugLibre(sb: SupabaseClient, slug: string) {
  if (!slugValido(slug) || RESERVADOS.has(slug)) return false;
  const { data } = await sb.from('negocios').select('id').eq('slug', slug).maybeSingle();
  return !data;
}

registro.get('/slug-libre', async (c) => {
  const slug = aSlug(c.req.query('slug') ?? '');
  return c.json({ slug, libre: await slugLibre(supabaseAdmin(c.env), slug) });
});

const colorValido = (s: unknown) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
const limpiarColores = (c: Partial<Colores> | undefined, def: Colores): Colores => ({
  primario: colorValido(c?.primario) ? c!.primario! : def.primario,
  fondo: colorValido(c?.fondo) ? c!.fondo! : def.fondo,
  acento: colorValido(c?.acento) ? c!.acento! : def.acento,
});
export const logoValido = (s: unknown) => s === null || (typeof s === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(s) && s.length < 300_000);

/** Crea negocio, dueño y servicios del giro. Devuelve el negocio. */
async function crearNegocio(
  sb: SupabaseClient,
  p: { userId: string; nombre: string; slug: string; giro: string; plan: string; colores?: Partial<Colores>; logo?: string | null; dueno: string; correo: string; telefono?: string | null; atiende: boolean; servicios?: number[]; demo?: boolean },
) {
  const giro = giroPorId(p.giro);
  const { data: neg, error } = await sb
    .from('negocios')
    .insert({
      slug: p.slug, nombre: p.nombre, giro: giro.id, plan: PLANES.some((x) => x.id === p.plan) ? p.plan : 'basico',
      colores: limpiarColores(p.colores, PALETAS_BASE[0].colores), logo: logoValido(p.logo) ? p.logo : null,
      correo: p.correo, telefono: p.telefono ?? null, whatsapp: p.telefono ?? null,
      demo: !!p.demo, expira_en: p.demo ? new Date(Date.now() + 3600e3).toISOString() : null,
      prueba_hasta: p.demo ? null : new Date(Date.now() + 14 * 864e5).toISOString(),
      // WhatsApp al cliente encendido si el plan lo incluye.
      avisos_cliente: { correo: true, whatsapp: planPorId(p.plan).limites.whatsapp, recordatorio_horas: 3 },
    })
    .select('*')
    .single();
  if (error || !neg) throw new Error(error?.message ?? 'No se creó el negocio');
  const { data: dueno } = await sb
    .from('miembros')
    .insert({ negocio_id: neg.id, user_id: p.userId, nombre: p.dueno, rol: 'dueno', atiende: p.atiende, correo: p.correo, telefono: p.telefono ?? null, color: neg.colores.primario, slug: aSlug(p.dueno).slice(0, 32) || null })
    .select('*')
    .single();
  const elegidos = giro.servicios.filter((_, i) => !p.servicios || p.servicios.includes(i));
  const { data: servs } = elegidos.length
    ? await sb.from('servicios').insert(elegidos.map((s, i) => ({ negocio_id: neg.id, ...s, orden: i }))).select('id')
    : { data: [] };
  if (dueno && p.atiende && servs?.length) await sb.from('miembro_servicios').insert(servs.map((s) => ({ miembro_id: dueno.id, servicio_id: s.id })));
  return neg;
}

registro.post('/registro', async (c) => {
  const b = await c.req.json<{ plan: string; nombre: string; correo: string; password: string; telefono?: string; negocio: string; slug: string; giro: string; colores?: Colores; logo?: string | null; atiende?: boolean; servicios?: number[]; acepto: boolean }>();
  const sb0 = supabaseAdmin(c.env);
  // Con sesión (p. ej. entró con Google) se usa esa cuenta en lugar de crear una con contraseña.
  const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');
  const existente = token ? (await sb0.auth.getUser(token)).data.user : null;
  if (existente) b.correo = existente.email ?? b.correo;
  const correo = String(b.correo ?? '').trim().toLowerCase();
  if (!b.acepto) return c.json({ error: 'Acepta los términos y el aviso de privacidad para continuar' }, 400);
  if (String(b.nombre ?? '').trim().length < 2) return c.json({ error: 'Escribe tu nombre' }, 400);
  if (!correoValido(correo)) return c.json({ error: 'Revisa tu correo' }, 400);
  if (!existente && String(b.password ?? '').length < 8) return c.json({ error: 'La contraseña necesita al menos 8 caracteres' }, 400);
  if (String(b.negocio ?? '').trim().length < 2) return c.json({ error: 'Escribe el nombre de tu negocio' }, 400);
  const sb = supabaseAdmin(c.env);
  const slug = aSlug(b.slug || b.negocio);
  if (!(await slugLibre(sb, slug))) return c.json({ error: 'Esa dirección ya está ocupada. Prueba con otra.' }, 409);
  const { data: u, error } = existente ? { data: { user: existente }, error: null } : await sb.auth.admin.createUser({ email: correo, password: b.password, email_confirm: true, user_metadata: { nombre: b.nombre.trim() } });
  if (error || !u.user) return c.json({ error: /already|registered|exists/i.test(error?.message ?? '') ? 'Ya existe una cuenta con ese correo. Entra con tu contraseña.' : 'No pudimos crear tu cuenta. Intenta de nuevo.' }, 409);
  try {
    const neg = await crearNegocio(sb, { userId: u.user.id, nombre: b.negocio.trim().slice(0, 60), slug, giro: b.giro, plan: b.plan, colores: b.colores, logo: b.logo, dueno: b.nombre.trim().slice(0, 60), correo, telefono: b.telefono?.replace(/\D/g, '').slice(-10) || null, atiende: b.atiende !== false, servicios: b.servicios });
    return c.json({ slug: neg.slug });
  } catch (e) {
    console.error(e);
    if (!existente) await sb.auth.admin.deleteUser(u.user.id);
    return c.json({ error: 'No pudimos crear tu negocio. Intenta de nuevo.' }, 500);
  }
});

// ---------- Demo efímera: un negocio completo que se borra solo en 1 hora ----------

const NOMBRES_CLIENTES = ['Ana López', 'Carlos Ruiz', 'María Fernández', 'Jorge Hernández', 'Lucía Torres', 'Diego Ramírez', 'Sofía Morales', 'Luis Castillo', 'Valeria Méndez', 'Andrés Navarro', 'Fernanda Ríos', 'Ricardo Vega'];

registro.post('/demo', async (c) => {
  type Pedido = { giro?: string; negocio?: string; nombre?: string; plan?: string; colores?: Colores; logo?: string | null; servicios?: number[]; atiende?: boolean };
  const b = await c.req.json<Pedido>().catch(() => ({}) as Pedido);
  const sb = supabaseAdmin(c.env);
  // Tope de demos vivas a la vez, para que nadie llene la base creando demos en bucle.
  const { count } = await sb.from('negocios').select('id', { count: 'exact', head: true }).eq('demo', true).gt('expira_en', new Date().toISOString());
  if ((count ?? 0) >= (await maxDemos(sb))) return c.json({ error: 'Hay muchas demostraciones abiertas en este momento. Intenta en unos minutos.' }, 429);
  const giro = giroPorId(b.giro ?? 'barberia');
  const sufijo = crypto.randomUUID().slice(0, 6);
  const correo = `demo-${sufijo}@demo.softservice.mx`;
  const password = crypto.randomUUID();
  const { data: u, error } = await sb.auth.admin.createUser({ email: correo, password, email_confirm: true, user_metadata: { demo: true } });
  if (error || !u.user) {
    console.error('demo createUser', error?.status, error?.message);
    return c.json({ error: 'No pudimos preparar la demostración. Intenta de nuevo.' }, 500);
  }
  // La demo recorre el mismo onboarding: llegan plan, giro, nombre, colores, logo y servicios elegidos.
  const nombre = (b.negocio?.trim() || `Demo ${giro.nombre.split(' ')[0]}`).slice(0, 60);
  const neg = await crearNegocio(sb, { userId: u.user.id, nombre, slug: `demo-${sufijo}`, giro: giro.id, plan: b.plan ?? 'premium', colores: b.colores, logo: b.logo, servicios: b.servicios, dueno: b.nombre?.trim().slice(0, 60) || 'Andrea', correo, atiende: b.atiende !== false, demo: true });
  await sembrarDemo(sb, c.env, neg, giro.profesional);
  return c.json({ correo, password, slug: neg.slug, expira_en: neg.expira_en });
});

async function sembrarDemo(sb: SupabaseClient, _env: Env, neg: { id: string; zona: string; colores: Colores; plan: string }, _profesional: string) {
  const { data: servicios } = await sb.from('servicios').select('id, nombre, duracion, precio').eq('negocio_id', neg.id).order('orden');
  const { data: dueno } = await sb.from('miembros').select('id, nombre, atiende').eq('negocio_id', neg.id).eq('rol', 'dueno').single();
  const colores = ['#6b8f71', '#a0674b', '#5d6d8a'];
  const { data: otros } = await sb
    .from('miembros')
    .insert(['Alex', 'Dani', 'Sam'].map((n, i) => ({ negocio_id: neg.id, nombre: n, rol: 'profesional', color: colores[i], slug: n.toLowerCase(), orden: i + 1, bio: i === 0 ? 'Especialista con 8 años de experiencia.' : null })))
    .select('id');
  const ss = servicios ?? [];
  // Cada quien hace casi todo; Sam no hace el primer servicio (para que se note el filtro por profesional).
  await sb.from('miembro_servicios').insert(
    (otros ?? []).flatMap((m, i) => ss.filter((_, j) => !(i === 2 && j === 0)).map((s) => ({ miembro_id: m.id, servicio_id: s.id }))),
  );
  const equipo = [...(dueno?.atiende ? [dueno.id] : []), ...(otros ?? []).map((o) => o.id)];

  // Agenda realista: cada profesional con el día casi lleno, en bloques de 30 min, con algunos huecos.
  const hoy = diaEn(new Date(), neg.zona);
  const desde = Math.min(-14, 1 - Number(hoy.slice(8, 10))); // del inicio del mes (o 2 semanas) a una semana adelante
  const citas: Record<string, unknown>[] = [];
  const movimientos: Record<string, unknown>[] = [];
  let k = 7;
  const azar = () => ((k = (k * 9301 + 49297) % 233280) / 233280);
  for (let d = desde; d <= 7; d++) {
    const dia = sumarDias(hoy, d);
    const ds = new Date(`${dia}T12:00:00Z`).getUTCDay();
    if (ds === 0) continue;
    const base = Date.parse(inicioDelDia(dia, neg.zona));
    const cierre = (ds === 6 ? 18 : 20) * 60;
    for (const [i, m] of equipo.entries()) {
      let t = 10 * 60 + (i % 2) * 30;
      while (true) {
        if (azar() < 0.28) { t += azar() < 0.5 ? 30 : 60; continue; } // hueco libre
        const s = ss[Math.floor(azar() * ss.length)];
        if (!s || t + s.duracion > cierre) break;
        if (d === 0 && m === otros?.[1]?.id && t >= 14 * 60 && t < 15 * 60) { t = 15 * 60; continue; } // comida de Dani
        const inicio = base + t * 60000;
        const pasada = inicio + s.duracion * 60000 < Date.now();
        const r = azar();
        const estado = pasada ? (r < 0.06 ? 'falta' : r < 0.1 ? 'cancelada' : 'atendida') : r < 0.55 ? 'confirmada' : r < 0.95 ? 'pendiente' : 'cancelada';
        const cliente = NOMBRES_CLIENTES[Math.floor(azar() * NOMBRES_CLIENTES.length)];
        const id = crypto.randomUUID();
        citas.push({ id, negocio_id: neg.id, miembro_id: m, servicio_id: s.id, servicio: s.nombre, precio: s.precio, inicio: new Date(inicio).toISOString(), fin: new Date(inicio + s.duracion * 60000).toISOString(), cliente, telefono: `3300${String(100000 + Math.floor(azar() * 899999))}`, correo: `${cliente.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}@ejemplo.com`, estado, origen: azar() < 0.6 ? 'en_linea' : 'negocio' });
        if (estado === 'atendida' && Number(s.precio) > 0 && dia.slice(0, 7) === hoy.slice(0, 7))
          movimientos.push({ negocio_id: neg.id, tipo: 'ingreso', concepto: `${s.nombre} · ${cliente}`, categoria: 'Servicios', monto: Number(s.precio) + (azar() < 0.3 ? 50 : 0), metodo: ['efectivo', 'tarjeta', 'transferencia'][Math.floor(azar() * 3)], fecha: dia, cita_id: id, miembro_id: m });
        t += Math.ceil(s.duracion / 30) * 30;
      }
    }
  }
  // Gastos del mes en proporción sana (alrededor de un tercio de lo cobrado), para que el balance se vea real.
  const cobrado = movimientos.reduce((a, x) => a + Number(x.monto), 0);
  const g = (f: number) => Math.max(Math.round((cobrado * f) / 50) * 50, 150);
  const fechaGasto = (n: number) => (sumarDias(hoy, -n).slice(0, 7) === hoy.slice(0, 7) ? sumarDias(hoy, -n) : hoy);
  movimientos.push(
    { negocio_id: neg.id, tipo: 'gasto', concepto: 'Renta del local', categoria: 'Renta', monto: g(0.2), metodo: 'transferencia', fecha: fechaGasto(10) },
    { negocio_id: neg.id, tipo: 'gasto', concepto: 'Productos e insumos', categoria: 'Insumos', monto: g(0.09), metodo: 'tarjeta', fecha: fechaGasto(4) },
    { negocio_id: neg.id, tipo: 'gasto', concepto: 'Luz, agua e internet', categoria: 'Luz, agua, internet', monto: g(0.04), metodo: 'transferencia', fecha: fechaGasto(2) },
  );
  for (let i = 0; i < citas.length; i += 500) await sb.from('citas').insert(citas.slice(i, i + 500));
  await sb.from('movimientos').insert(movimientos);
  const ini = Date.parse(inicioDelDia(hoy, neg.zona));
  await sb.from('bloqueos').insert({ negocio_id: neg.id, miembro_id: otros?.[1]?.id ?? null, inicio: new Date(ini + 14 * 3600e3).toISOString(), fin: new Date(ini + 15 * 3600e3).toISOString(), motivo: 'Comida' });

  // Bandeja con avisos de ejemplo, para que se vea qué recibe el cliente y el equipo.
  const proximas = citas.filter((x) => Date.parse(String(x.inicio)) > Date.now() && x.estado !== 'cancelada').slice(0, 3);
  const cancel = citas.find((x) => x.estado === 'cancelada');
  const conWa = neg.plan !== 'basico';
  const h = (iso: unknown) => new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: neg.zona }).format(new Date(String(iso)));
  const ejemplos: Record<string, unknown>[] = [];
  const [c1, c2] = proximas;
  if (c1) ejemplos.push({ negocio_id: neg.id, cita_id: c1.id, para: 'cliente', canal: conWa ? 'whatsapp' : 'correo', evento: 'recordatorio', destino: c1.telefono, asunto: 'Recordatorio de tu cita', cuerpo: `Hola ${String(c1.cliente).split(' ')[0]}, te esperamos hoy a las ${h(c1.inicio)} para ${c1.servicio}. Toca Confirmar o Cancelar.`, estado: 'simulado' });
  if (c2) ejemplos.push({ negocio_id: neg.id, cita_id: c2.id, para: 'cliente', canal: 'correo', evento: 'nueva', destino: c2.correo, asunto: 'Tu cita quedó agendada', cuerpo: `${c2.servicio} a las ${h(c2.inicio)}. Puedes confirmar o cancelar desde el enlace.`, estado: 'simulado' });
  if (c2 && dueno) ejemplos.push({ negocio_id: neg.id, cita_id: c2.id, para: dueno.nombre, canal: conWa ? 'whatsapp' : 'correo', evento: 'nueva', destino: null, asunto: 'Nueva cita en línea', cuerpo: `${c2.cliente} reservó ${c2.servicio} a las ${h(c2.inicio)}.`, estado: 'simulado' });
  if (cancel) ejemplos.push({ negocio_id: neg.id, cita_id: cancel.id, para: 'cliente', canal: conWa ? 'whatsapp' : 'correo', evento: 'cancelada', destino: cancel.telefono, asunto: 'Cita cancelada', cuerpo: `Tu cita de ${cancel.servicio} quedó cancelada. Puedes reservar otra cuando quieras.`, estado: 'simulado' });
  if (ejemplos.length) await sb.from('avisos').insert(ejemplos);
}

/** Borra demos vencidas (negocio + usuarios). Lo llama el cron. */
export async function limpiarDemos(env: Env) {
  const sb = supabaseAdmin(env);
  const { data } = await sb.from('negocios').select('id, miembros(user_id)').eq('demo', true).lt('expira_en', new Date().toISOString()).limit(50);
  for (const n of data ?? []) {
    for (const m of (n.miembros as { user_id: string | null }[]) ?? []) if (m.user_id) await sb.auth.admin.deleteUser(m.user_id).catch(() => {});
    await sb.from('negocios').delete().eq('id', n.id);
  }
  return data?.length ?? 0;
}
