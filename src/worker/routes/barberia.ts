import { Hono } from 'hono';
import { captcha } from '../lib/turnstile';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { correoEspera } from '../lib/correos';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { DIAS_AGENDA, correoValido, diaSemana, horarioDeFecha, horariosLibres, sumarDias, type HorarioDia, type HorarioFecha } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { normalizarTelefono } from '../../shared/telefono';
import { barberos, datosAgenda, direccion, hacenServicio, leerFechas } from './agenda';
import { guardarCliente } from './clientes';

// Portafolio de Snoop, tarjeta de lealtad y lista de espera.
export const barberia = new Hono<AppEnv>();
const panel = requiere('barbero');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS = ['image/webp', 'image/jpeg', 'image/png'];

// ---------------------------------------------------------------- Página de la barbería

const iniciales = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
const nombreCorto = (n: string) => { const [a, b] = n.trim().split(/\s+/); return b ? `${a} ${b[0].toUpperCase()}.` : a; };

/** Datos públicos para la portada de RenewStyle: horario, lo más pedido del mes y calificación de los clientes. */
barberia.get('/barberia/resumen', async (c) => {
  const sb = supabaseAdmin(c.env);
  const equipo = await barberos(sb);
  const ids = equipo.map((b) => b.id);
  const desde = new Date(Date.now() - 30 * 864e5).toISOString();
  const hoy = diaEn(new Date(), c.env.ZONA_HORARIA);
  const [dir, h, citas, enc, fechasPor] = await Promise.all([
    direccion(sb),
    ids.length ? sb.from('horario_semanal').select('barbero_id, dia, abre, cierra').in('barbero_id', ids).order('dia') : Promise.resolve({ data: [] }),
    sb.from('citas').select('servicio_id, clientes(nombre)').in('estado', ['pendiente', 'confirmada', 'completada']).gte('inicio', desde).limit(2000),
    sb.from('encuestas').select('calificacion, comentario, creado, citas(servicios(nombre), clientes(nombre))').order('creado', { ascending: false }).limit(300),
    // Días con horario especial o cerrados en las próximas dos semanas, para avisarlos en la portada.
    Promise.all(equipo.map((b) => leerFechas(sb, b.id, hoy, sumarDias(hoy, 14)))),
  ]);
  // Horario de la barbería = de la primera hora en que alguien abre a la última en que alguien cierra.
  const filas = (h.data ?? []) as { barbero_id: string; dia: number; abre: string; cierra: string }[];
  const semanalDe = (id: string) => new Map<number, HorarioDia>(filas.filter((x) => x.barbero_id === id).map((x) => [x.dia, { abre: x.abre.slice(0, 5), cierra: x.cierra.slice(0, 5) }]));
  const juntar = (l: (HorarioDia | null | undefined)[]) => {
    const a = l.filter((x): x is HorarioDia => !!x);
    return a.length ? { abre: a.map((x) => x.abre.slice(0, 5)).sort()[0], cierra: a.map((x) => x.cierra.slice(0, 5)).sort().at(-1)! } : null;
  };
  const semanales = equipo.map((b) => semanalDe(b.id));
  const horario = [0, 1, 2, 3, 4, 5, 6].map((dia) => ({ dia, ...juntar(semanales.map((m) => m.get(dia))) })).filter((x): x is { dia: number; abre: string; cierra: string } => !!x.abre);
  // Días especiales: los que alguien cambió; queda cerrado solo si nadie abre.
  const especialesPor = equipo.map((_, i) => new Map<string, HorarioFecha>(fechasPor[i].map((x) => [x.fecha, x])));
  const fechas = [...new Set(fechasPor.flat().map((x) => x.fecha))].sort().map((fecha) => {
    const j = juntar(equipo.map((_, i) => horarioDeFecha(fecha, semanales[i], especialesPor[i])));
    const motivo = fechasPor.flat().find((x) => x.fecha === fecha && x.motivo)?.motivo ?? '';
    return { fecha, abre: j?.abre ?? null, cierra: j?.cierra ?? null, motivo };
  });
  const cuenta = new Map<string, { reservas: number; clientes: string[] }>();
  for (const r of (citas.data ?? []) as unknown as { servicio_id: string; clientes: { nombre: string } | null }[]) {
    const x = cuenta.get(r.servicio_id) ?? { reservas: 0, clientes: [] };
    x.reservas++;
    if (r.clientes?.nombre && x.clientes.length < 4) x.clientes.push(iniciales(r.clientes.nombre));
    cuenta.set(r.servicio_id, x);
  }
  const populares = [...cuenta].sort((a, z) => z[1].reservas - a[1].reservas).slice(0, 3)
    .map(([servicio_id, x]) => ({ servicio_id, reservas: x.reservas, iniciales: x.clientes }));
  const opiniones = (enc.data ?? []) as unknown as { calificacion: number; comentario: string | null; creado: string; citas: { servicios: { nombre: string } | null; clientes: { nombre: string } | null } | null }[];
  c.header('Cache-Control', 'public, max-age=120');
  return c.json({
    barbero: equipo.length === 1 ? equipo[0].nombre : null,
    barberos: equipo.map((b) => b.nombre),
    direccion: dir,
    horario,
    hoy: diaSemana(hoy),
    fecha: hoy,
    especiales: fechas.map((x) => ({ fecha: x.fecha, abre: x.abre, cierra: x.cierra, motivo: x.motivo })),
    populares,
    calificacion: opiniones.length ? { promedio: Math.round((opiniones.reduce((n, o) => n + o.calificacion, 0) / opiniones.length) * 10) / 10, total: opiniones.length } : null,
    resenas: opiniones.filter((o) => o.comentario?.trim() && o.calificacion >= 4).slice(0, 6).map((o) => ({
      calificacion: o.calificacion, comentario: o.comentario!.trim().slice(0, 280), fecha: o.creado.slice(0, 10),
      cliente: o.citas?.clientes?.nombre ? nombreCorto(o.citas.clientes.nombre) : 'Cliente', servicio: o.citas?.servicios?.nombre ?? null,
    })),
  });
});

// ---------------------------------------------------------------- Portafolio

barberia.get('/portafolio', async (c) => {
  const { data, error } = await supabaseAdmin(c.env)
    .from('portafolio').select('id, imagen, servicio_id, descripcion').eq('activo', true)
    .order('orden', { ascending: false }).order('creado', { ascending: false }).limit(60);
  if (error) return fallo(c, error);
  c.header('Cache-Control', 'public, max-age=120');
  return c.json(data);
});

barberia.get('/agenda/portafolio', panel, async (c) => {
  const { data, error } = await supabaseAdmin(c.env)
    .from('portafolio').select('id, imagen, servicio_id, descripcion, activo, creado')
    .order('orden', { ascending: false }).order('creado', { ascending: false });
  if (error) return fallo(c, error);
  return c.json(data);
});

// La foto llega ya reducida desde el teléfono; servicio y descripción van en la URL.
barberia.post('/agenda/portafolio', panel, async (c) => {
  const tipo = c.req.header('Content-Type') ?? '';
  if (!TIPOS.includes(tipo)) return c.json({ error: 'Sube una imagen JPG, PNG o WebP' }, 400);
  const cuerpo = await c.req.arrayBuffer();
  if (!cuerpo.byteLength || cuerpo.byteLength > 2 * 1024 * 1024) return c.json({ error: 'La foto debe pesar menos de 2 MB' }, 400);
  const servicio = c.req.query('servicio');
  const sb = supabaseAdmin(c.env);
  const ruta = `${crypto.randomUUID()}.${tipo.split('/')[1]}`;
  const { error } = await sb.storage.from('portafolio').upload(ruta, cuerpo, { contentType: tipo, cacheControl: '31536000', upsert: false });
  if (error) return fallo(c, error);
  const imagen = sb.storage.from('portafolio').getPublicUrl(ruta).data.publicUrl;
  const { data, error: e2 } = await sb.from('portafolio').insert({
    imagen, ruta, servicio_id: servicio && UUID.test(servicio) ? servicio : null,
    descripcion: (c.req.query('descripcion') ?? '').trim().slice(0, 140), subido_por: c.get('perfil').id,
  }).select('id, imagen, servicio_id, descripcion, activo, creado').single();
  if (e2) return fallo(c, e2);
  return c.json(data, 201);
});

barberia.patch('/agenda/portafolio/:id', panel, async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<{ servicio_id?: string | null; descripcion?: string; activo?: boolean }>().catch(() => ({}) as Record<string, never>);
  if (!UUID.test(id)) return c.json({ error: 'Foto inválida' }, 400);
  const cambios: Record<string, unknown> = {};
  if (b.servicio_id !== undefined) cambios.servicio_id = b.servicio_id && UUID.test(b.servicio_id) ? b.servicio_id : null;
  if (typeof b.descripcion === 'string') cambios.descripcion = b.descripcion.trim().slice(0, 140);
  if (typeof b.activo === 'boolean') cambios.activo = b.activo;
  const { error } = await supabaseAdmin(c.env).from('portafolio').update(cambios).eq('id', id);
  if (error) return fallo(c, error);
  return c.json({ ok: true });
});

barberia.delete('/agenda/portafolio/:id', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Foto inválida' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('portafolio').delete().eq('id', id).select('ruta').maybeSingle();
  if (data?.ruta) await sb.storage.from('portafolio').remove([data.ruta]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- Tarjeta de lealtad

export interface Lealtad { activa: boolean; meta: number; premio: string; sellos: number; premios: number }

async function configLealtad(sb: SupabaseClient) {
  const { data } = await sb.from('ajustes').select('valor').eq('clave', 'lealtad').maybeSingle();
  const v = (data?.valor ?? {}) as { activa?: boolean; sellos?: number; premio?: string };
  return { activa: v.activa !== false, meta: Math.max(2, Number(v.sellos) || 10), premio: v.premio || 'Corte gratis' };
}

/** Sellos de la tarjeta actual (cortes atendidos menos los ya canjeados) y premios listos para canjear. */
export async function lealtadDe(sb: SupabaseClient, clienteId: string): Promise<Lealtad> {
  const [cfg, { data }] = await Promise.all([configLealtad(sb), sb.from('sellos_lealtad').select('cortes, canjeados').eq('cliente_id', clienteId).maybeSingle()]);
  const libres = Math.max(0, (data?.cortes ?? 0) - (data?.canjeados ?? 0));
  return { ...cfg, sellos: libres % cfg.meta, premios: Math.floor(libres / cfg.meta) };
}

barberia.get('/agenda/lealtad', panel, async (c) => c.json(await configLealtad(supabaseAdmin(c.env))));

barberia.put('/agenda/lealtad', requiere('admin'), async (c) => {
  const b = await c.req.json<{ activa?: boolean; sellos?: number; premio?: string }>().catch(() => ({}) as Record<string, never>);
  const sellos = Number(b.sellos);
  const premio = String(b.premio ?? '').trim().slice(0, 60);
  if (!Number.isInteger(sellos) || sellos < 2 || sellos > 30) return c.json({ error: 'Los sellos van de 2 a 30' }, 400);
  if (premio.length < 3) return c.json({ error: 'Escribe el premio' }, 400);
  const sb = supabaseAdmin(c.env);
  const { error } = await sb.from('ajustes').upsert({ clave: 'lealtad', valor: { activa: b.activa !== false, sellos, premio }, actualizado: new Date().toISOString() });
  if (error) return fallo(c, error);
  await anotar(sb, c.get('perfil'), 'lealtad.ajustar', { sellos, premio, activa: b.activa !== false });
  return c.json({ ok: true });
});

barberia.post('/agenda/clientes/:id/canjear', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Cliente inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const l = await lealtadDe(sb, id);
  if (!l.activa || l.premios < 1) return c.json({ error: 'Aún no completa su tarjeta' }, 409);
  const { error } = await sb.from('canjes_lealtad').insert({ cliente_id: id, sellos: l.meta, premio: l.premio, registrado_por: c.get('perfil').id });
  if (error) return fallo(c, error);
  await anotar(sb, c.get('perfil'), 'lealtad.canjear', { cliente_id: id, premio: l.premio });
  return c.json(await lealtadDe(sb, id));
});

// ---------------------------------------------------------------- Lista de espera

interface Anotarse { servicio_id?: string; barbero_id?: string | null; dia?: string; nombre?: string; telefono?: string; email?: string; sitio?: string }

barberia.post('/lista-espera', captcha, async (c) => {
  const b = await c.req.json<Anotarse>().catch(() => ({}) as Anotarse);
  if (b.sitio) return c.json({ ok: true }); // trampa para bots
  const nombre = (b.nombre ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const telefono = normalizarTelefono(b.telefono ?? '');
  const email = (b.email ?? '').trim().toLowerCase();
  const dia = b.dia ?? '';
  if (nombre.length < 2) return c.json({ error: 'Escribe tu nombre' }, 400);
  if (!telefono) return c.json({ error: 'El teléfono debe tener 10 dígitos' }, 400);
  if (!correoValido(email)) return c.json({ error: 'Escribe tu correo para avisarte' }, 400);
  const hoy = diaEn(new Date(), c.env.ZONA_HORARIA);
  if (!DIA.test(dia) || dia < hoy || dia >= sumarDias(hoy, DIAS_AGENDA)) return c.json({ error: 'Ese día no está disponible' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data: s } = await sb.from('servicios').select('id').eq('id', UUID.test(b.servicio_id ?? '') ? b.servicio_id! : '00000000-0000-0000-0000-000000000000').eq('activo', true).maybeSingle();
  if (!s) return c.json({ error: 'Elige un servicio' }, 400);
  const cliente = await guardarCliente(sb, { telefono, nombre, email }, false);
  // Con un barbero en particular, o con cualquiera (null).
  const barbero_id = UUID.test(b.barbero_id ?? '') && (await barberos(sb)).some((x) => x.id === b.barbero_id) ? b.barbero_id! : null;
  const { data, error } = await sb.from('lista_espera').insert({ cliente_id: cliente.id, servicio_id: s.id, dia, ...(barbero_id ? { barbero_id } : {}) }).select('token').single();
  if (error) return error.code === '23505' ? c.json({ error: 'Ya estás en la lista de ese día. Te avisamos por correo.' }, 409) : fallo(c, error);
  return c.json({ token: data.token }, 201);
});

barberia.post('/lista-espera/:token/salir', async (c) => {
  const token = c.req.param('token');
  if (!UUID.test(token)) return c.json({ error: 'Enlace inválido' }, 400);
  await supabaseAdmin(c.env).from('lista_espera').update({ estado: 'cancelada' }).eq('token', token).in('estado', ['activa', 'avisada']);
  return c.json({ ok: true });
});

/**
 * Se libera un lugar ese día: avisa por correo a quienes esperan y ahora sí caben.
 * Se avisa a todos a la vez; el primero que reserve se queda el horario.
 */
export async function avisarEspera(env: Env, dia: string) {
  const sb = supabaseAdmin(env);
  const leer = (extra: string) => sb.from('lista_espera')
    .select(`id, token, servicio_id, servicios(nombre, duracion_min${extra}), clientes(nombre, email, sin_correos)${extra ? ', barbero_id' : ''}`)
    .eq('dia', dia).eq('estado', 'activa');
  let r = await leer(', barberos');
  if (r.error) r = await leer('');
  const filas = (r.data ?? []) as unknown as {
    id: string; token: string; servicio_id: string; barbero_id?: string | null;
    servicios: { nombre: string; duracion_min: number; barberos?: string[] | null }; clientes: { nombre: string; email: string | null; sin_correos: boolean };
  }[];
  if (!filas.length) return 0;
  const equipo = await barberos(sb);
  if (!equipo.length) return 0;
  const agendas = new Map(await Promise.all(equipo.map(async (b) =>
    [b.id, await datosAgenda(sb, b.id, inicioDelDia(dia, env.ZONA_HORARIA), inicioDelDia(sumarDias(dia, 1), env.ZONA_HORARIA))] as const)));
  let avisados = 0;
  for (const f of filas) {
    if (!f.clientes.email) continue;
    // Con quien pidió, o con cualquiera que haga el servicio: la primera hora libre entre ellos.
    const quienes = hacenServicio(equipo, f.servicios).filter((b) => !f.barbero_id || b.id === f.barbero_id);
    const libres = quienes.flatMap((b) => {
      const d = agendas.get(b.id)!;
      return horariosLibres({ dia, zona: env.ZONA_HORARIA, horario: d.horarioDe(dia), descansos: d.descansos, ocupados: d.ocupados, duracion: f.servicios.duracion_min, turnos: d.turnosDe(dia) });
    }).sort();
    if (!libres.length) continue;
    const ok = await correoEspera(env, { nombre: f.clientes.nombre, email: f.clientes.email, dia, servicio: f.servicios.nombre, servicio_id: f.servicio_id, token: f.token, primera: libres[0], barbero_id: f.barbero_id ?? null }).catch(() => false);
    if (ok) {
      await sb.from('lista_espera').update({ estado: 'avisada', avisada_en: new Date().toISOString() }).eq('id', f.id);
      avisados++;
    }
  }
  return avisados;
}
