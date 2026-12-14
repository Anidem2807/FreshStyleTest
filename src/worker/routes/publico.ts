import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { libres, DIAS_VISIBLES } from '../lib/disponibilidad';
import { notificar } from '../lib/avisos';
import { correoValido } from '../../shared/agenda';
import { diaEn } from '../../shared/fechas';
import { normalizarTelefono } from '../../shared/telefono';
import type { Cita, Negocio, NegocioPublico } from '../../shared/tipos';

export const publico = new Hono<AppEnv>();

publico.get('/config', (c) => c.json({ supabaseUrl: c.env.SUPABASE_URL, supabaseAnonKey: c.env.SUPABASE_ANON_KEY, dominioBase: c.env.DOMINIO_BASE ?? null, googleClientId: c.env.GOOGLE_CLIENT_ID?.trim() || null }));

publico.get('/salud', (c) =>
  c.json({
    ok: true,
    supabase: !!c.env.SUPABASE_SERVICE_ROLE_KEY,
    // Qué tipo de llave tiene el Worker (sin mostrarla): debe ser sb_secret_ (o el JWT service_role heredado).
    tipoLlave: (() => { const k = c.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? ''; return k.startsWith('sb_secret_') ? 'sb_secret' : k.startsWith('sb_publishable_') ? 'sb_publishable (incorrecta)' : k.startsWith('eyJ') ? 'jwt' : k ? 'desconocida' : 'ninguna'; })(),
    espacios: (c.env.SUPABASE_SERVICE_ROLE_KEY ?? '') !== (c.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim(), correo: !!c.env.RESEND_API_KEY, whatsapp: !!(c.env.WHATSAPP_TOKEN && c.env.WHATSAPP_PHONE_ID), googleBoton: !!c.env.GOOGLE_CLIENT_ID }),
);

async function negocioPorSlug(c: { env: AppEnv['Bindings'] }, slug: string) {
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('negocios').select('*').eq('slug', slug.toLowerCase()).maybeSingle();
  const neg = data as Negocio | null;
  if (!neg || (neg as { activo?: boolean }).activo === false || (neg.demo && neg.expira_en && Date.parse(neg.expira_en) < Date.now())) return { sb, neg: null };
  return { sb, neg };
}

async function equipoQueAtiende(sb: ReturnType<typeof supabaseAdmin>, negocioId: string) {
  const { data: miembros } = await sb.from('miembros').select('id, nombre, slug, bio, color, horario, orden').eq('negocio_id', negocioId).eq('activo', true).eq('atiende', true).order('orden');
  const ids = (miembros ?? []).map((m) => m.id);
  const { data: ms } = ids.length ? await sb.from('miembro_servicios').select('miembro_id, servicio_id').in('miembro_id', ids) : { data: [] };
  return (miembros ?? []).map((m) => ({ ...m, servicios: (ms ?? []).filter((x) => x.miembro_id === m.id).map((x) => x.servicio_id) }));
}

publico.get('/n/:slug', async (c) => {
  const { sb, neg } = await negocioPorSlug(c, c.req.param('slug'));
  if (!neg) return c.json({ error: 'No encontramos este negocio' }, 404);
  const [{ data: servicios }, equipo] = await Promise.all([
    sb.from('servicios').select('id, categoria, nombre, descripcion, duracion, precio').eq('negocio_id', neg.id).eq('activo', true).order('orden').order('nombre'),
    equipoQueAtiende(sb, neg.id),
  ]);
  const { slug, nombre, giro, colores, logo, telefono, whatsapp, direccion, descripcion, horario, demo, zona } = neg;
  const r: NegocioPublico = {
    negocio: { slug, nombre, giro, colores, logo, telefono, whatsapp, direccion, descripcion, horario, demo, zona },
    servicios: (servicios ?? []).map((s) => ({ ...s, precio: Number(s.precio) })),
    equipo: equipo.map(({ id, nombre, slug, bio, color, servicios }) => ({ id, nombre, slug, bio, color, servicios })),
  };
  return c.json(r);
});

/** Días con lugar y horarios por profesional. ?servicio=…&desde=YYYY-MM-DD&dias=N */
publico.get('/n/:slug/horarios', async (c) => {
  const { sb, neg } = await negocioPorSlug(c, c.req.param('slug'));
  if (!neg) return c.json({ error: 'No encontramos este negocio' }, 404);
  const { data: serv } = await sb.from('servicios').select('id, duracion').eq('negocio_id', neg.id).eq('id', c.req.query('servicio') ?? '').eq('activo', true).maybeSingle();
  if (!serv) return c.json({ error: 'Elige un servicio' }, 400);
  const hoy = diaEn(new Date(), neg.zona);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('desde') ?? '') && c.req.query('desde')! >= hoy ? c.req.query('desde')! : hoy;
  const dias = Math.min(Math.max(Number(c.req.query('dias')) || 14, 1), DIAS_VISIBLES);
  const equipo = (await equipoQueAtiende(sb, neg.id)).filter((m) => m.servicios.includes(serv.id));
  return c.json({ dias: await libres(sb, neg, equipo, desde, dias, serv.duracion) });
});

publico.post('/n/:slug/citas', async (c) => {
  const { sb, neg } = await negocioPorSlug(c, c.req.param('slug'));
  if (!neg) return c.json({ error: 'No encontramos este negocio' }, 404);
  const b = await c.req.json<{ servicio: string; miembro: string | null; inicio: string; cliente: string; telefono: string; correo?: string; notas?: string }>();
  const cliente = String(b.cliente ?? '').trim().slice(0, 80);
  const telefono = normalizarTelefono(b.telefono ?? '');
  const correo = String(b.correo ?? '').trim().toLowerCase() || null;
  if (cliente.length < 2) return c.json({ error: 'Escribe tu nombre' }, 400);
  if (!telefono) return c.json({ error: 'Escribe un teléfono de 10 dígitos' }, 400);
  if (correo && !correoValido(correo)) return c.json({ error: 'Revisa tu correo' }, 400);
  const { data: serv } = await sb.from('servicios').select('*').eq('negocio_id', neg.id).eq('id', b.servicio).eq('activo', true).maybeSingle();
  if (!serv) return c.json({ error: 'Ese servicio ya no está disponible' }, 400);
  const inicio = new Date(b.inicio);
  if (Number.isNaN(inicio.getTime())) return c.json({ error: 'Elige un horario' }, 400);
  const dia = diaEn(inicio, neg.zona);
  const equipo = (await equipoQueAtiende(sb, neg.id)).filter((m) => m.servicios.includes(serv.id) && (!b.miembro || m.id === b.miembro));
  const disp = (await libres(sb, neg, equipo, dia, 1, serv.duracion))[dia] ?? {};
  const iso = inicio.toISOString();
  // "Cualquiera": se asigna a quien tenga menos citas ese día entre los que tienen libre ese horario.
  const candidatos = equipo.filter((m) => disp[m.id]?.includes(iso));
  if (!candidatos.length) return c.json({ error: 'Ese horario se acaba de ocupar. Elige otro.' }, 409);
  const elegido = candidatos.sort((a, z) => (disp[z.id]?.length ?? 0) - (disp[a.id]?.length ?? 0))[0];
  const { data: cita, error } = await sb
    .from('citas')
    .insert({
      negocio_id: neg.id, miembro_id: elegido.id, servicio_id: serv.id, servicio: serv.nombre, precio: serv.precio,
      inicio: iso, fin: new Date(inicio.getTime() + serv.duracion * 60000).toISOString(),
      cliente, telefono, correo, notas: String(b.notas ?? '').slice(0, 300) || null, origen: 'en_linea',
    })
    .select('*')
    .single();
  if (error || !cita) return c.json({ error: 'No pudimos guardar tu cita. Intenta de nuevo.' }, 500);
  c.executionCtx.waitUntil(notificar(c.env, sb, neg, cita as Cita, 'nueva').catch((e) => console.error(e)));
  return c.json({ token: cita.token, profesional: elegido.nombre });
});

/** Página de la cita para el cliente (enlace del correo / WhatsApp). */
publico.get('/c/:token', async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('citas').select('*, negocio:negocios(slug, nombre, colores, logo, direccion, telefono, whatsapp, zona), miembro:miembros(nombre)').eq('token', c.req.param('token')).maybeSingle();
  if (!data) return c.json({ error: 'No encontramos esta cita' }, 404);
  const { id, negocio_id, miembro_id, ...resto } = data;
  return c.json(resto);
});

publico.post('/c/:token/:accion{confirmar|cancelar}', async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data: cita } = await sb.from('citas').select('*').eq('token', c.req.param('token')).maybeSingle();
  if (!cita) return c.json({ error: 'No encontramos esta cita' }, 404);
  if (['cancelada', 'atendida', 'falta'].includes(cita.estado)) return c.json({ error: 'Esta cita ya no se puede cambiar' }, 409);
  const accion = c.req.param('accion');
  const estado = accion === 'confirmar' ? 'confirmada' : 'cancelada';
  if (accion === 'cancelar' && Date.parse(cita.inicio) < Date.now()) return c.json({ error: 'La cita ya pasó' }, 409);
  await sb.from('citas').update({ estado }).eq('id', cita.id);
  const { data: neg } = await sb.from('negocios').select('*').eq('id', cita.negocio_id).single();
  c.executionCtx.waitUntil(notificar(c.env, sb, neg as Negocio, { ...cita, estado } as Cita, estado, { cliente: estado === 'cancelada' }).catch((e) => console.error(e)));
  return c.json({ estado });
});
