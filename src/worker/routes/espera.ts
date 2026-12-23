import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { captcha } from '../lib/turnstile';
import { correoEspera } from '../lib/correos';
import { waEspera } from '../lib/whatsapp';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { ANTICIPACION_MIN, DIAS_AGENDA, correoValido, horariosLibres, sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { normalizarTelefono } from '../../shared/telefono';
import { barberos, completarReserva, crearCita, datosAgenda, despues, direccion, hacenServicio, type ConContexto } from './agenda';
import { guardarCliente } from './clientes';

// Lista de espera por turnos: el horario que se libera se le aparta a la primera persona de la fila durante
// MINUTOS_TURNO. Si no responde o no puede, pasa a la siguiente. Mientras está apartado no sale en la reserva pública.
export const espera = new Hono<AppEnv>();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

export const MINUTOS_TURNO = 15;
/** Avisos por persona y día: después de tres ya no se le insiste. */
const MAX_TURNOS = 3;
/** Avisos por corrida (límite de peticiones del Worker). Los demás salen en la vuelta del siguiente minuto. */
const MAX_POR_CORRIDA = 5;

interface Anotarse { servicio_id?: string; barbero_id?: string | null; dia?: string; nombre?: string; telefono?: string; email?: string; sitio?: string }

espera.post('/lista-espera', captcha, async (c) => {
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
  const anotar = () => sb.from('lista_espera').insert({ cliente_id: cliente.id, servicio_id: s.id, dia, ...(barbero_id ? { barbero_id } : {}) }).select('token').single();
  let r = await anotar();
  // Ya tuvo su turno ese día y se le pasó: vuelve a anotarse, al final de la fila.
  if (r.error?.code === '23505' && (await sacarSiYaPaso(sb, cliente.id, dia))) r = await anotar();
  if (r.error) return r.error.code === '23505' ? c.json({ error: 'Ya estás en la lista de ese día. Te avisamos si se libera un lugar.' }, 409) : fallo(c, r.error);
  return c.json({ token: r.data.token }, 201);
});

async function sacarSiYaPaso(sb: SupabaseClient, clienteId: string, dia: string) {
  const { data } = await sb.from('lista_espera').select('id, espera_ofertas(estado, vence)').eq('cliente_id', clienteId).eq('dia', dia).eq('estado', 'avisada').maybeSingle();
  const f = data as unknown as { id: string; espera_ofertas: { estado: string; vence: string }[] } | null;
  if (!f || f.espera_ofertas.some((o) => o.estado === 'abierta' && Date.parse(o.vence) > Date.now())) return false;
  const { error } = await sb.from('lista_espera').update({ estado: 'cancelada' }).eq('id', f.id).eq('estado', 'avisada');
  return !error;
}

espera.post('/lista-espera/:token/salir', async (c) => {
  const token = c.req.param('token');
  if (!UUID.test(token)) return c.json({ error: 'Enlace inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('lista_espera').update({ estado: 'cancelada' }).eq('token', token).in('estado', ['activa', 'avisada']).select('id, dia').maybeSingle();
  if (data) {
    // Si tenía un horario apartado, queda para quien sigue.
    await cerrarOfertas(sb, [data.id]);
    despues(c, avisarEspera(c.env, data.dia));
  }
  return c.json({ ok: true });
});

const cerrarOfertas = (sb: SupabaseClient, listas: string[]) => sb.from('espera_ofertas').update({ estado: 'cerrada' }).in('lista_id', listas).eq('estado', 'abierta');

/** El cliente ya tiene cita ese día: sale de la fila y suelta el horario que tuviera apartado. */
export async function salirPorReserva(sb: SupabaseClient, clienteId: string, dia: string) {
  const { data } = await sb.from('lista_espera').update({ estado: 'reservada' }).eq('cliente_id', clienteId).eq('dia', dia).in('estado', ['activa', 'avisada']).select('id');
  if (data?.length) await cerrarOfertas(sb, data.map((x) => x.id));
}

/** Los avisos salen de 8 a 21 h de la barbería: de noche nadie contesta y se quemarían los turnos. */
export function horaDeAvisar(zona: string, ahora = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: zona, hour: 'numeric', hourCycle: 'h23' }).format(ahora));
  return h >= 8 && h < 21;
}

interface EnFila {
  id: string; token: string; dia: string; barbero_id: string | null;
  servicios: { nombre: string; duracion_min: number; barberos: string[] | null };
  clientes: { nombre: string; telefono: string; email: string | null; sin_whatsapp: boolean };
  espera_ofertas: { inicio: string; estado: string }[];
}

/**
 * Da turno a quien sigue en la fila, en orden de llegada. Corre cuando se libera un horario (con ese día) y cada
 * minuto en el cron (todos los días): ahí se vencen los turnos sin respuesta y pasan a la siguiente persona.
 */
export async function avisarEspera(env: Env, dia?: string, ahora = new Date()) {
  const sb = supabaseAdmin(env);
  const { error: e0 } = await sb.from('espera_ofertas').update({ estado: 'vencida' }).eq('estado', 'abierta').lte('vence', ahora.toISOString());
  if (e0) throw new Error(e0.message);
  if (!horaDeAvisar(env.ZONA_HORARIA, ahora)) return 0;
  const q = sb.from('lista_espera')
    .select('id, token, dia, barbero_id, servicios(nombre, duracion_min, barberos), clientes(nombre, telefono, email, sin_whatsapp), espera_ofertas(inicio, estado)')
    .eq('estado', 'activa');
  const { data, error } = await (dia ? q.eq('dia', dia) : q.gte('dia', diaEn(ahora, env.ZONA_HORARIA))).order('creado');
  if (error) throw new Error(error.message);
  const fila = ((data ?? []) as unknown as EnFila[]).filter((f) => f.espera_ofertas.length < MAX_TURNOS && !f.espera_ofertas.some((o) => o.estado === 'abierta'));
  if (!fila.length) return 0;
  const equipo = await barberos(sb);
  if (!equipo.length) return 0;

  // Una sola lectura por barbero para todos los días con gente esperando.
  const dias = fila.map((f) => f.dia).sort();
  const desde = inicioDelDia(dias[0], env.ZONA_HORARIA);
  const hasta = inicioDelDia(sumarDias(dias[dias.length - 1], 1), env.ZONA_HORARIA);
  const agendas = new Map(await Promise.all(equipo.map(async (b) => [b.id, await datosAgenda(sb, b.id, desde, hasta)] as const)));

  let avisados = 0;
  let intentos = 0;
  for (const f of fila) {
    if (intentos >= MAX_POR_CORRIDA) break;
    const yaVistos = new Set(f.espera_ofertas.filter((o) => o.estado !== 'ocupada').map((o) => Date.parse(o.inicio)));
    // Con quien pidió, o con cualquiera que haga el servicio: la primera hora libre que no se le haya ofrecido.
    const libre = hacenServicio(equipo, f.servicios).filter((b) => !f.barbero_id || b.id === f.barbero_id).flatMap((b) => {
      const d = agendas.get(b.id)!;
      return horariosLibres({
        dia: f.dia, zona: env.ZONA_HORARIA, horario: d.horarioDe(f.dia), descansos: d.descansos, ocupados: d.ocupados, duracion: f.servicios.duracion_min,
        turnos: d.turnosDe(f.dia), ahora, anticipacion: ANTICIPACION_MIN + MINUTOS_TURNO, // que al vencer el turno todavía se pueda reservar
      }).map((inicio) => ({ inicio, b }));
    }).filter((x) => !yaVistos.has(Date.parse(x.inicio))).sort((a, z) => a.inicio.localeCompare(z.inicio))[0];
    if (!libre) continue;
    intentos++;
    const rango = { inicio: libre.inicio, fin: new Date(Date.parse(libre.inicio) + f.servicios.duracion_min * 60e3).toISOString() };
    const vence = new Date(ahora.getTime() + MINUTOS_TURNO * 60e3).toISOString();
    const { data: oferta, error: e1 } = await sb.from('espera_ofertas').insert({ lista_id: f.id, barbero_id: libre.b.id, ...rango, vence }).select('id, token').single();
    if (e1) {
      // Otro proceso ya le dio turno a esta persona o ya apartó este horario: no se repite el aviso.
      if (e1.code === '23505' || e1.code === '23P01') continue;
      throw new Error(e1.message);
    }
    await sb.from('lista_espera').update({ estado: 'avisada', avisada_en: ahora.toISOString() }).eq('id', f.id).eq('estado', 'activa');
    const aviso = {
      nombre: f.clientes.nombre, servicio: f.servicios.nombre, barbero: equipo.length > 1 ? libre.b.nombre : null, inicio: libre.inicio, vence,
      oferta: oferta.token, lista: f.token,
    };
    const seguro = (p: Promise<boolean>) => p.catch((e) => (console.error('lista de espera', e), false));
    const [wa, correo] = await Promise.all([
      f.clientes.sin_whatsapp ? false : seguro(waEspera(env, f.clientes.telefono, aviso)),
      f.clientes.email ? seguro(correoEspera(env, f.clientes.email, aviso)) : false,
    ]);
    if (wa || correo) {
      agendas.get(libre.b.id)!.ocupados.push(rango); // apartado: a quien sigue le toca otra hora
      avisados++;
    } else await sb.from('espera_ofertas').update({ estado: 'sin_aviso' }).eq('id', oferta.id); // no se pudo avisar: el horario es para quien sigue
  }
  return avisados;
}

interface Oferta {
  id: string; lista_id: string; barbero_id: string; inicio: string; fin: string; vence: string; estado: string;
  barbero: { nombre: string } | null; citas: { token: string } | null;
  lista_espera: { dia: string; servicio_id: string; servicios: { nombre: string }; clientes: { nombre: string; telefono: string; email: string | null } };
}

async function leerOferta(sb: SupabaseClient, token: string) {
  if (!UUID.test(token)) return null;
  const { data } = await sb.from('espera_ofertas')
    .select('id, lista_id, barbero_id, inicio, fin, vence, estado, barbero:perfiles(nombre), citas(token), lista_espera(dia, servicio_id, servicios(nombre), clientes(nombre, telefono, email))')
    .eq('token', token).maybeSingle();
  return data as unknown as Oferta | null;
}
const NO_HAY = { error: 'No encontramos ese lugar', status: 404 } as const;
const deOtro = (o: Oferta, telefono?: string) => telefono !== undefined && o.lista_espera.clientes.telefono !== telefono;

/**
 * El cliente toma el horario (página del correo o botón de WhatsApp; ahí `telefono` debe ser el suyo).
 * Si contesta tarde pero el horario sigue libre, también se le da.
 */
export async function tomarLugar(c: ConContexto, sb: SupabaseClient, token: string, telefono?: string) {
  const o = await leerOferta(sb, token);
  if (!o || deOtro(o, telefono)) return NO_HAY;
  if (o.estado === 'aceptada') return { error: 'Tu cita ya quedó agendada', status: 409, cita: o.citas?.token } as const;
  if (o.estado === 'cerrada') return { error: 'Ya no estás en la lista de espera de ese día', status: 409 } as const;
  // Se marca primero: dos toques seguidos no crean dos citas.
  const { data: mia, error } = await sb.from('espera_ofertas').update({ estado: 'aceptada' }).eq('id', o.id).eq('estado', o.estado).select('id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!mia) return { error: 'Ya estamos agendando tu cita', status: 409 } as const;
  const { servicio_id, clientes } = o.lista_espera;
  let r: Awaited<ReturnType<typeof crearCita>>;
  try {
    r = await crearCita(c.env, sb, { servicio_id, barbero_id: o.barbero_id, inicio: o.inicio, nombre: clientes.nombre, telefono: clientes.telefono, email: clientes.email ?? '' }, 'web', { sinCorreo: true });
  } catch (e) {
    await sb.from('espera_ofertas').update({ estado: o.estado }).eq('id', o.id); // para que pueda volver a intentar
    throw e;
  }
  if ('error' in r) {
    const ocupado = 'ocupado' in r;
    await sb.from('espera_ofertas').update({ estado: ocupado ? 'ocupada' : 'rechazada' }).eq('id', o.id);
    if (!ocupado) { despues(c, avisarEspera(c.env, o.lista_espera.dia)); return { error: r.error, status: r.status } as const; }
    // Sí quería el lugar: sigue en la fila para el próximo.
    await sb.from('lista_espera').update({ estado: 'activa' }).eq('id', o.lista_id).eq('estado', 'avisada');
    return { error: 'Ese horario ya se ocupó. Sigues en la lista por si se libera otro', status: 409 } as const;
  }
  await sb.from('espera_ofertas').update({ cita_id: r.cita.id }).eq('id', o.id);
  return { inicio: o.inicio, ...(await completarReserva(c, sb, r)) } as const;
}

/** No puede a esa hora: pasa a la siguiente persona y sigue en la fila por si se libera otra hora ese día. */
export async function pasarLugar(c: ConContexto, sb: SupabaseClient, token: string, telefono?: string) {
  const o = await leerOferta(sb, token);
  if (!o || deOtro(o, telefono)) return NO_HAY;
  if (o.estado === 'aceptada') return { error: 'Tu cita ya quedó agendada. Si no puedes ir, cancélala desde su enlace', status: 409, cita: o.citas?.token } as const;
  const { data } = await sb.from('espera_ofertas').update({ estado: 'rechazada' }).eq('id', o.id).in('estado', ['abierta', 'vencida']).select('id').maybeSingle();
  if (data) {
    await sb.from('lista_espera').update({ estado: 'activa' }).eq('id', o.lista_id).eq('estado', 'avisada');
    despues(c, avisarEspera(c.env, o.lista_espera.dia));
  }
  return { ok: true } as const;
}

// Página del enlace del correo. Abrirla no cambia nada (los antivirus de correo abren enlaces): siempre hay un botón.
espera.get('/lista-espera/oferta/:token', async (c) => {
  const sb = supabaseAdmin(c.env);
  const o = await leerOferta(sb, c.req.param('token'));
  if (!o) return c.json({ error: NO_HAY.error }, 404);
  c.header('Cache-Control', 'no-store');
  return c.json({
    nombre: o.lista_espera.clientes.nombre.split(' ')[0], servicio: o.lista_espera.servicios.nombre, servicio_id: o.lista_espera.servicio_id,
    barbero: o.barbero?.nombre ?? null, inicio: o.inicio, fin: o.fin, vence: o.vence, direccion: await direccion(sb),
    estado: o.estado === 'abierta' && Date.parse(o.vence) <= Date.now() ? 'vencida' : o.estado, cita: o.citas?.token ?? null,
  });
});

espera.post('/lista-espera/oferta/:token/:accion{tomar|pasar}', async (c) => {
  const r = await (c.req.param('accion') === 'tomar' ? tomarLugar : pasarLugar)(c, supabaseAdmin(c.env), c.req.param('token'));
  if ('error' in r) return c.json({ error: r.error, ...('cita' in r ? { cita: r.cita } : {}) }, r.status);
  return c.json(r);
});
