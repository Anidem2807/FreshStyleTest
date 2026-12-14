import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { maxDemos } from './admin';
import { correoValido, sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { giroPorId } from '../../shared/giros';
import { PLANES } from '../../shared/planes';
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
      colores: limpiarColores(p.colores, giro.colores), logo: logoValido(p.logo) ? p.logo : null,
      correo: p.correo, telefono: p.telefono ?? null, whatsapp: p.telefono ?? null,
      demo: !!p.demo, expira_en: p.demo ? new Date(Date.now() + 3600e3).toISOString() : null,
      prueba_hasta: p.demo ? null : new Date(Date.now() + 14 * 864e5).toISOString(),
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
  const neg = await crearNegocio(sb, { userId: u.user.id, nombre, slug: `demo-${sufijo}`, giro: giro.id, plan: b.plan ?? 'premium', colores: b.colores, logo: b.logo, servicios: b.servicios, dueno: b.nombre?.trim().slice(0, 60) || 'Tú (dueño)', correo, atiende: b.atiende !== false, demo: true });
  await sembrarDemo(sb, c.env, neg, giro.profesional);
  return c.json({ correo, password, slug: neg.slug, expira_en: neg.expira_en });
});

async function sembrarDemo(sb: SupabaseClient, _env: Env, neg: { id: string; zona: string; colores: Colores }, profesional: string) {
  const { data: servicios } = await sb.from('servicios').select('id, nombre, duracion, precio').eq('negocio_id', neg.id).order('orden');
  const { data: dueno } = await sb.from('miembros').select('id').eq('negocio_id', neg.id).eq('rol', 'dueno').single();
  const colores = ['#6b8f71', '#a0674b', '#5d6d8a'];
  const { data: otros } = await sb
    .from('miembros')
    .insert(['Alex', 'Dani', 'Sam'].map((n, i) => ({ negocio_id: neg.id, nombre: `${n} (${profesional.toLowerCase()})`, rol: 'profesional', color: colores[i], slug: n.toLowerCase(), orden: i + 1, bio: i === 0 ? 'Especialista con 8 años de experiencia.' : null })))
    .select('id');
  const equipo = [dueno!.id, ...(otros ?? []).map((o) => o.id)];
  const ss = servicios ?? [];
  // Cada quien hace casi todo; el último no hace el primer servicio (para que se note el filtro por profesional).
  await sb.from('miembro_servicios').insert(
    equipo.flatMap((m, i) => ss.filter((_, j) => !(i === equipo.length - 1 && j === 0)).filter((s) => !(m === dueno!.id)).map((s) => ({ miembro_id: m, servicio_id: s.id }))),
  );
  // Citas de ayer, hoy y los próximos días, y movimientos del mes.
  const hoy = diaEn(new Date(), neg.zona);
  const citas: Record<string, unknown>[] = [];
  const movimientos: Record<string, unknown>[] = [];
  let k = 0;
  for (let d = -6; d <= 6; d++) {
    const dia = sumarDias(hoy, d);
    if (new Date(`${dia}T12:00:00Z`).getUTCDay() === 0) continue;
    const base = Date.parse(inicioDelDia(dia, neg.zona));
    for (const [i, m] of equipo.entries()) {
      for (const hora of [10 + i, 13 + (i % 2), 16 + (i % 3)]) {
        if ((k++ * 7) % 5 === 0) continue; // huecos para que se vea disponibilidad
        const s = ss[k % ss.length];
        if (!s) continue;
        const inicio = base + hora * 3600e3;
        const pasada = inicio < Date.now();
        const estado = pasada ? (k % 9 === 0 ? 'falta' : 'atendida') : k % 3 === 0 ? 'confirmada' : 'pendiente';
        const cliente = NOMBRES_CLIENTES[k % NOMBRES_CLIENTES.length];
        const id = crypto.randomUUID();
        citas.push({ id, negocio_id: neg.id, miembro_id: m, servicio_id: s.id, servicio: s.nombre, precio: s.precio, inicio: new Date(inicio).toISOString(), fin: new Date(inicio + s.duracion * 60000).toISOString(), cliente, telefono: `33${String(10000000 + k * 7919).slice(0, 8)}`, correo: `${cliente.split(' ')[0].toLowerCase()}@ejemplo.com`, estado, origen: k % 4 ? 'en_linea' : 'negocio' });
        if (estado === 'atendida' && Number(s.precio) > 0) movimientos.push({ negocio_id: neg.id, tipo: 'ingreso', concepto: `${s.nombre} · ${cliente}`, categoria: 'Servicios', monto: s.precio, metodo: ['efectivo', 'tarjeta', 'transferencia'][k % 3], fecha: dia, cita_id: id, miembro_id: m });
      }
    }
  }
  movimientos.push(
    { negocio_id: neg.id, tipo: 'gasto', concepto: 'Renta del local', categoria: 'Renta', monto: 6500, metodo: 'transferencia', fecha: sumarDias(hoy, -5) },
    { negocio_id: neg.id, tipo: 'gasto', concepto: 'Productos e insumos', categoria: 'Insumos', monto: 1850, metodo: 'tarjeta', fecha: sumarDias(hoy, -3) },
    { negocio_id: neg.id, tipo: 'gasto', concepto: 'Luz', categoria: 'Servicios', monto: 620, metodo: 'transferencia', fecha: sumarDias(hoy, -2) },
  );
  await sb.from('citas').insert(citas);
  await sb.from('movimientos').insert(movimientos);
  await sb.from('bloqueos').insert({ negocio_id: neg.id, miembro_id: otros?.[1]?.id ?? null, inicio: new Date(Date.parse(inicioDelDia(hoy, neg.zona)) + 14 * 3600e3).toISOString(), fin: new Date(Date.parse(inicioDelDia(hoy, neg.zona)) + 15 * 3600e3).toISOString(), motivo: 'Comida' });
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
