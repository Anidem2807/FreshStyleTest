import { Hono } from 'hono';
import { captcha } from '../lib/turnstile';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { correoEncuesta, correoRegreso, type DatosCita } from '../lib/correos';
import { avisarCancelacion, avisarConfirmacion, avisarRecordatorio, avisarRecordatorioCanal } from '../lib/avisos';
import { waConfigurado } from '../lib/whatsapp';
import { DIAS_AGENDA, HORA_VALIDA, aMinutos, correoValido, horarioDeFecha, horariosLibres, sumarDias, turnosDeFecha, type Descanso, type HorarioDia, type HorarioFecha, type Rango } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { normalizarTelefono } from '../../shared/telefono';
import { avisarEspera, lealtadDe } from './barberia';
import { datosCliente, guardarCliente } from './clientes';
import { historialCliente, iniciarAnticipo, liberarVencidos, pagosDeCitas } from './pagos';

// Agenda de la barbería: reservas públicas (sin cuenta) y panel del barbero.
export const agenda = new Hono<AppEnv>();

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVAS = ['pendiente', 'confirmada'];
const MAX_CITAS_POR_CLIENTE = 2;

/** El barbero de la agenda: la primera cuenta activa con horario semanal. */
export async function barberoPrincipal(sb: SupabaseClient): Promise<{ id: string; nombre: string; sucursal_id: string | null } | null> {
  const { data } = await sb.from('horario_semanal').select('barbero_id, perfiles!inner(id, nombre, activo, sucursal_id, creado)').eq('perfiles.activo', true);
  const unicos = new Map<string, { id: string; nombre: string; sucursal_id: string | null; creado: string }>();
  for (const r of (data ?? []) as unknown as { perfiles: { id: string; nombre: string; sucursal_id: string | null; creado: string } }[]) unicos.set(r.perfiles.id, r.perfiles);
  const [b] = [...unicos.values()].sort((a, z) => a.creado.localeCompare(z.creado));
  return b ? { id: b.id, nombre: b.nombre, sucursal_id: b.sucursal_id } : null;
}

/** Todo lo que hace falta para calcular horarios libres en un rango de días. */
export async function datosAgenda(sb: SupabaseClient, barbero: string, desde: string, hasta: string, excluirCita?: string) {
  const [h, d, b, c, t, f] = await Promise.all([
    sb.from('horario_semanal').select('dia, abre, cierra').eq('barbero_id', barbero),
    sb.from('descansos').select('dia, inicio, fin').eq('barbero_id', barbero),
    sb.from('bloqueos').select('inicio, fin').eq('barbero_id', barbero).lt('inicio', hasta).gt('fin', desde),
    sb.from('citas').select('id, inicio, fin').eq('barbero_id', barbero).in('estado', ACTIVAS).lt('inicio', hasta).gt('fin', desde),
    leerTurnos(sb),
    leerFechas(sb, barbero, diaEn(new Date(desde)), diaEn(new Date(hasta))),
  ]);
  const error = h.error || d.error || b.error || c.error;
  if (error) throw new Error(error.message);
  const horario = new Map<number, HorarioDia>((h.data ?? []).map((r) => [r.dia, { abre: r.abre, cierra: r.cierra }]));
  const especiales = new Map(f.map((x) => [x.fecha, x]));
  const bloqueos: Rango[] = b.data ?? [];
  const ocupados: Rango[] = [...bloqueos, ...(c.data ?? []).filter((x) => x.id !== excluirCita)];
  // Horario del día: el especial de esa fecha (otro horario o cerrado) o el de su día de la semana.
  const horarioDe = (dia: string) => horarioDeFecha(dia, horario, especiales);
  // Horas fijas de inicio del día (las que puso el barbero, o una cada hora desde que abre).
  const turnosDe = (dia: string) => turnosDeFecha(dia, horario, t, especiales);
  return { horario, especiales, horarioDe, descansos: (d.data ?? []) as Descanso[], ocupados, bloqueos, turnos: t, turnosDe };
}

/** Horarios especiales por fecha entre dos días (incluidos). Si la tabla aún no existe, no hay ninguno. */
export async function leerFechas(sb: SupabaseClient, barbero: string, desde: string, hasta: string): Promise<HorarioFecha[]> {
  const { data, error } = await sb.from('horario_fechas').select('fecha, abre, cierra, turnos, motivo').eq('barbero_id', barbero).gte('fecha', desde).lte('fecha', hasta).order('fecha');
  if (error) return [];
  return (data ?? []).map((x) => ({ fecha: x.fecha, abre: x.abre?.slice(0, 5) ?? null, cierra: x.cierra?.slice(0, 5) ?? null, turnos: x.turnos ?? null, motivo: x.motivo ?? '' }));
}

/** Horas fijas por día de la semana guardadas en ajustes ('turnos'): { "1": ["10:00", "11:00"], … }. */
export async function leerTurnos(sb: SupabaseClient): Promise<Record<number, string[]>> {
  const { data } = await sb.from('ajustes').select('valor').eq('clave', 'turnos').maybeSingle();
  const v = (data?.valor ?? {}) as Record<string, unknown>;
  const r: Record<number, string[]> = {};
  for (const [k, l] of Object.entries(v)) if (Array.isArray(l)) r[Number(k)] = l.filter((x): x is string => typeof x === 'string' && HORA_VALIDA.test(x));
  return r;
}

async function servicioActivo(sb: SupabaseClient, id: string | undefined) {
  if (!id || !UUID.test(id)) return null;
  const { data } = await sb.from('servicios').select('id, nombre, precio, duracion_min').eq('id', id).eq('activo', true).maybeSingle();
  return data;
}

const hoy = (env: Env) => diaEn(new Date(), env.ZONA_HORARIA);

/** Corre algo después de responder (correos). En pruebas sin contexto de ejecución, solo se deja correr. */
function despues(c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }, p: Promise<unknown>) {
  const seguro = p.catch((e) => console.error('segundo plano', e));
  try { c.executionCtx.waitUntil(seguro); } catch { /* sin contexto */ }
}

// ---------------------------------------------------------------- Público

// Días de los próximos 50 con cuántos horarios libres hay para el servicio.
agenda.get('/agenda/dias', async (c) => {
  const sb = supabaseAdmin(c.env);
  await liberarVencidos(sb);
  const s = await servicioActivo(sb, c.req.query('servicio'));
  if (!s) return c.json({ error: 'Elige un servicio' }, 400);
  const barbero = await barberoPrincipal(sb);
  if (!barbero) return c.json({ dias: [], barbero: null });
  const primero = hoy(c.env);
  const desde = inicioDelDia(primero, c.env.ZONA_HORARIA);
  const hasta = inicioDelDia(sumarDias(primero, DIAS_AGENDA), c.env.ZONA_HORARIA);
  const datos = await datosAgenda(sb, barbero.id, desde, hasta);
  const dias = Array.from({ length: DIAS_AGENDA }, (_, i) => {
    const dia = sumarDias(primero, i);
    const base = { dia, zona: c.env.ZONA_HORARIA, horario: datos.horarioDe(dia), descansos: datos.descansos, duracion: s.duracion_min, turnos: datos.turnosDe(dia) };
    const libres = horariosLibres({ ...base, ocupados: datos.ocupados }).length;
    // Lleno = abre y tendría lugar si no fuera por las citas: ahí se ofrece la lista de espera.
    const lleno = !libres && horariosLibres({ ...base, ocupados: datos.bloqueos }).length > 0;
    return { dia, libres, lleno };
  });
  c.header('Cache-Control', 'no-store');
  return c.json({ dias, barbero: barbero.nombre });
});

// Horarios libres de un día.
agenda.get('/agenda/horarios', async (c) => {
  const sb = supabaseAdmin(c.env);
  await liberarVencidos(sb);
  const dia = c.req.query('dia') ?? '';
  const s = await servicioActivo(sb, c.req.query('servicio'));
  if (!s || !DIA.test(dia)) return c.json({ error: 'Elige servicio y día' }, 400);
  const barbero = await barberoPrincipal(sb);
  if (!barbero) return c.json({ horarios: [] });
  const desde = inicioDelDia(dia, c.env.ZONA_HORARIA);
  const datos = await datosAgenda(sb, barbero.id, desde, inicioDelDia(sumarDias(dia, 1), c.env.ZONA_HORARIA));
  c.header('Cache-Control', 'no-store');
  return c.json({
    horarios: horariosLibres({ dia, zona: c.env.ZONA_HORARIA, horario: datos.horarioDe(dia), descansos: datos.descansos, ocupados: datos.ocupados, duracion: s.duracion_min, turnos: datos.turnosDe(dia) }),
  });
});

interface Reserva { servicio_id?: string; inicio?: string; nombre?: string; telefono?: string; email?: string; notas?: string; sitio?: string }

/** Revisa que el horario siga libre, guarda cliente y cita. Lo usan la reserva pública y el panel. */
async function crearCita(env: Env, sb: SupabaseClient, b: Reserva, origen: 'web' | 'panel') {
  const s = await servicioActivo(sb, b.servicio_id);
  if (!s) return { error: 'Elige un servicio', status: 400 } as const;
  const nombre = (b.nombre ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (nombre.length < 2) return { error: 'Escribe tu nombre', status: 400 } as const;
  const telefono = normalizarTelefono(b.telefono ?? '');
  if (!telefono) return { error: 'El teléfono debe tener 10 dígitos', status: 400 } as const;
  const email = (b.email ?? '').trim().toLowerCase() || null;
  if (origen === 'web' && !email) return { error: 'Escribe tu correo para mandarte la confirmación', status: 400 } as const;
  if (email && !correoValido(email)) return { error: 'Revisa tu correo', status: 400 } as const;
  const inicio = new Date(b.inicio ?? '');
  if (Number.isNaN(inicio.getTime())) return { error: 'Elige un horario', status: 400 } as const;

  const barbero = await barberoPrincipal(sb);
  if (!barbero) return { error: 'La agenda aún no está abierta', status: 409 } as const;
  const dia = diaEn(inicio, env.ZONA_HORARIA);
  if (origen === 'web' && (dia < hoy(env) || dia >= sumarDias(hoy(env), DIAS_AGENDA))) return { error: 'Ese día no está disponible', status: 400 } as const;
  const fin = new Date(inicio.getTime() + s.duracion_min * 60000);
  if (origen === 'web') {
    const datos = await datosAgenda(sb, barbero.id, inicioDelDia(dia, env.ZONA_HORARIA), inicioDelDia(sumarDias(dia, 1), env.ZONA_HORARIA));
    const libres = horariosLibres({ dia, zona: env.ZONA_HORARIA, horario: datos.horarioDe(dia), descansos: datos.descansos, ocupados: datos.ocupados, duracion: s.duracion_min, turnos: datos.turnosDe(dia) });
    if (!libres.includes(inicio.toISOString())) return { error: 'Ese horario se acaba de ocupar. Elige otro.', status: 409 } as const;
  }

  // Cliente por teléfono. La reserva pública no cambia los datos de un cliente que ya existe (ver guardarCliente).
  const cliente = await guardarCliente(sb, { telefono, nombre, email }, origen === 'panel');

  if (origen === 'web') {
    const { count } = await sb.from('citas').select('id', { count: 'exact', head: true }).eq('cliente_id', cliente.id).in('estado', ACTIVAS).gt('inicio', new Date().toISOString());
    if ((count ?? 0) >= MAX_CITAS_POR_CLIENTE) return { error: 'Ya tienes citas reservadas. Cancela una para apartar otra.', status: 409 } as const;
  }

  const { data: cita, error: e2 } = await sb
    .from('citas')
    .insert({
      sucursal_id: barbero.sucursal_id, barbero_id: barbero.id, servicio_id: s.id, cliente_id: cliente.id,
      inicio: inicio.toISOString(), fin: fin.toISOString(), precio: s.precio, notas: (b.notas ?? '').trim().slice(0, 300), origen,
      estado: origen === 'panel' ? 'confirmada' : 'pendiente',
    })
    .select('id, token, cliente_id')
    .single();
  if (e2) {
    if (e2.code === '23P01') return { error: 'Ese horario se acaba de ocupar. Elige otro.', status: 409 } as const; // choque de citas
    throw new Error(e2.message);
  }
  const datos: DatosCita = { token: cita.token, inicio: inicio.toISOString(), fin: fin.toISOString(), cliente: nombre, email, telefono, servicio: s.nombre, precio: Number(s.precio), direccion: await direccion(sb) };
  return { cita, datos } as const;
}

export async function direccion(sb: SupabaseClient) {
  const { data } = await sb.from('sucursales').select('direccion').limit(1).maybeSingle();
  return data?.direccion ?? 'Renew Style';
}

agenda.post('/citas', captcha, async (c) => {
  const b = await c.req.json<Reserva>().catch(() => ({}) as Reserva);
  if (b.sitio) return c.json({ ok: true }); // campo trampa para bots
  const sb = supabaseAdmin(c.env);
  await liberarVencidos(sb);
  const r = await crearCita(c.env, sb, b, 'web');
  if ('error' in r) return c.json({ error: r.error }, r.status);
  // Con anticipo activo, el correo de confirmación sale cuando Mercado Pago avisa que se pagó.
  const anticipo = await iniciarAnticipo(c.env, sb, r.cita, r.datos).catch(() => null);
  if (anticipo) return c.json({ token: r.cita.token, pago_url: anticipo.url, anticipo: anticipo.monto, vence: anticipo.vence }, 201);
  const enviado = await avisarConfirmacion(c.env, r.datos);
  if (enviado.alguno) await sb.from('citas').update({ correo_confirmacion_en: new Date().toISOString() }).eq('id', r.cita.id);
  return c.json({ token: r.cita.token, correo: enviado.correo, whatsapp: enviado.whatsapp }, 201);
});

const SELECT_CITA = 'id, token, inicio, fin, estado, precio, notas, origen, servicio_id, cliente_id, servicios(nombre, duracion_min), clientes(nombre, telefono, email, sin_correos)';
type CitaFila = {
  id: string; token: string; inicio: string; fin: string; estado: string; precio: number; notas: string; origen: string; servicio_id: string; cliente_id: string;
  servicios: { nombre: string; duracion_min: number }; clientes: { nombre: string; telefono: string; email: string | null; sin_correos: boolean };
};

async function citaPorToken(sb: SupabaseClient, token: string) {
  if (!UUID.test(token)) return null;
  const { data } = await sb.from('citas').select(SELECT_CITA).eq('token', token).maybeSingle();
  return data as unknown as CitaFila | null;
}

// La página del enlace del correo: solo lo necesario, sin teléfono ni correo.
agenda.get('/citas/token/:token', async (c) => {
  const sb = supabaseAdmin(c.env);
  const cita = await citaPorToken(sb, c.req.param('token'));
  if (!cita) return c.json({ error: 'No encontramos esa cita' }, 404);
  const [{ data: encuesta }, lealtad, pagosCita] = await Promise.all([
    sb.from('encuestas').select('calificacion, comentario').eq('cita_id', cita.id).maybeSingle(),
    lealtadDe(sb, cita.cliente_id).catch(() => null),
    pagosDeCitas(sb, [cita.id]),
  ]);
  return c.json({
    inicio: cita.inicio, fin: cita.fin, estado: cita.estado, precio: Number(cita.precio), servicio: cita.servicios.nombre, servicio_id: cita.servicio_id,
    nombre: cita.clientes.nombre.split(' ')[0], direccion: await direccion(sb), encuesta, puedeCalificar: puedeCalificar(cita),
    lealtad: lealtad?.activa ? lealtad : null,
    anticipo: pagosCita.get(cita.id) ?? null,
  });
});

const puedeCalificar = (cita: CitaFila) => ['confirmada', 'completada'].includes(cita.estado) && Date.parse(cita.inicio) < Date.now();

// Encuesta de satisfacción: una por cita; se puede corregir.
agenda.post('/citas/token/:token/encuesta', async (c) => {
  const b = await c.req.json<{ calificacion?: number; comentario?: string }>().catch(() => ({}) as Record<string, never>);
  const n = Number(b.calificacion);
  if (!Number.isInteger(n) || n < 1 || n > 5) return c.json({ error: 'Elige de 1 a 5 estrellas' }, 400);
  const sb = supabaseAdmin(c.env);
  const cita = await citaPorToken(sb, c.req.param('token'));
  if (!cita) return c.json({ error: 'No encontramos esa cita' }, 404);
  if (!puedeCalificar(cita)) return c.json({ error: 'Podrás calificar después de tu cita' }, 409);
  const { error } = await sb.from('encuestas').upsert({ cita_id: cita.id, calificacion: n, comentario: String(b.comentario ?? '').trim().slice(0, 600) });
  if (error) return fallo(c, error);
  return c.json({ ok: true });
});

// Baja de correos de recordatorio, encuesta y "ya te toca" (la confirmación de una reserva nueva sí llega).
agenda.post('/citas/token/:token/baja', async (c) => {
  const sb = supabaseAdmin(c.env);
  const cita = await citaPorToken(sb, c.req.param('token'));
  if (!cita) return c.json({ error: 'No encontramos esa cita' }, 404);
  const { error } = await sb.from('clientes').update({ sin_correos: true }).eq('id', cita.cliente_id);
  if (error) return fallo(c, error);
  return c.json({ ok: true });
});

/**
 * El cliente confirma o cancela su cita (botón del correo, de la página o de WhatsApp).
 * `telefono` (10 dígitos) solo lo pasa WhatsApp: la cita debe ser de ese número.
 */
export async function accionDelCliente(env: Env, sb: SupabaseClient, token: string, accion: 'confirmar' | 'cancelar', telefono?: string) {
  const cita = await citaPorToken(sb, token);
  if (!cita || (telefono !== undefined && cita.clientes.telefono !== telefono)) return { error: 'No encontramos esa cita', status: 404 } as const;
  if (!ACTIVAS.includes(cita.estado)) return { error: 'Esta cita ya no está activa', status: 409, estado: cita.estado } as const;
  if (Date.parse(cita.inicio) < Date.now()) return { error: 'Esta cita ya pasó', status: 409 } as const;
  const cambio = accion === 'confirmar' ? { estado: 'confirmada' } : { estado: 'cancelada', cancelada_por: 'cliente' };
  // Con anticipo pendiente, la cita se confirma al pagar (no con el botón).
  const anticipo = (await pagosDeCitas(sb, [cita.id])).get(cita.id);
  if (cambio.estado === 'confirmada' && anticipo?.estado === 'pendiente') return { error: 'Paga tu anticipo para confirmar la cita', status: 409, token: cita.token } as const;
  const { error } = await sb.from('citas').update(cambio).eq('id', cita.id);
  if (error) throw new Error(error.message);
  if (cambio.estado === 'cancelada' && anticipo?.estado === 'pendiente')
    await sb.from('pagos').update({ estado: 'cancelado', actualizado: new Date().toISOString() }).eq('cita_id', cita.id).eq('estado', 'pendiente');
  const espera = cambio.estado === 'cancelada' ? avisarEspera(env, diaEn(new Date(cita.inicio), env.ZONA_HORARIA)) : null;
  return { estado: cambio.estado, cita, espera } as const;
}

agenda.post('/citas/token/:token/:accion{confirmar|cancelar}', async (c) => {
  const r = await accionDelCliente(c.env, supabaseAdmin(c.env), c.req.param('token'), c.req.param('accion') as 'confirmar' | 'cancelar');
  if ('error' in r) return c.json({ error: r.error, ...('estado' in r ? { estado: r.estado } : {}) }, r.status);
  if (r.espera) despues(c, r.espera);
  return c.json({ estado: r.estado });
});

// ---------------------------------------------------------------- Panel del barbero

const panel = requiere('barbero');

/** Barbero sobre el que trabaja el panel: él mismo, o el principal si quien entra es administrador. */
async function barberoDelPanel(sb: SupabaseClient, perfil: { id: string; rol: string; permisos?: string[] }): Promise<string | null> {
  if (perfil.rol === 'barbero' || perfil.permisos?.includes('barbero')) return perfil.id;
  return (await barberoPrincipal(sb))?.id ?? null;
}
const SIN_BARBERO = { error: 'Aún nadie atiende citas. En Equipo, abre la cuenta de quien da los cortes y activa “Atiende citas”.' };

// Citas y bloqueos de un rango (por defecto, un día).
agenda.get('/agenda/panel', panel, async (c) => {
  const sb = supabaseAdmin(c.env);
  const desdeDia = c.req.query('desde') || hoy(c.env);
  const hastaDia = c.req.query('hasta') || desdeDia;
  if (!DIA.test(desdeDia) || !DIA.test(hastaDia) || hastaDia < desdeDia) return c.json({ error: 'Fechas inválidas' }, 400);
  const barbero = await barberoDelPanel(sb, c.get('perfil'));
  if (!barbero) return c.json({ citas: [], bloqueos: [], horario: [], fechas: [], porDia: {}, sinBarbero: true });
  const desde = inicioDelDia(desdeDia, c.env.ZONA_HORARIA);
  const hasta = inicioDelDia(sumarDias(hastaDia, 1), c.env.ZONA_HORARIA);
  const [citas, bloqueos, horario, conteo, espera, fechas] = await Promise.all([
    sb.from('citas').select(SELECT_CITA).eq('barbero_id', barbero).gte('inicio', desde).lt('inicio', hasta).order('inicio'),
    sb.from('bloqueos').select('id, inicio, fin, motivo').eq('barbero_id', barbero).lt('inicio', hasta).gt('fin', desde).order('inicio'),
    sb.from('horario_semanal').select('dia, abre, cierra').eq('barbero_id', barbero).order('dia'),
    // Citas activas por día en los próximos 50 días, para los puntos del calendario.
    sb.from('citas').select('inicio').eq('barbero_id', barbero).in('estado', ACTIVAS)
      .gte('inicio', inicioDelDia(hoy(c.env), c.env.ZONA_HORARIA)).lt('inicio', inicioDelDia(sumarDias(hoy(c.env), DIAS_AGENDA), c.env.ZONA_HORARIA)),
    // Lista de espera del día (si la tabla aún no existe, se ignora).
    sb.from('lista_espera').select('id, estado, creado, servicios(nombre), clientes(nombre, telefono)').gte('dia', desdeDia).lte('dia', hastaDia).in('estado', ['activa', 'avisada']).order('creado'),
    // Días con horario especial: los del rango y los que vienen, para la lista del horario.
    leerFechas(sb, barbero, desdeDia < hoy(c.env) ? desdeDia : hoy(c.env), sumarDias(hoy(c.env), 366)),
  ]);
  const error = citas.error || bloqueos.error || horario.error || conteo.error;
  if (error) return fallo(c, error);
  const porDia: Record<string, number> = {};
  for (const r of conteo.data ?? []) { const d = diaEn(new Date(r.inicio), c.env.ZONA_HORARIA); porDia[d] = (porDia[d] ?? 0) + 1; }
  const anticipos = await pagosDeCitas(sb, (citas.data ?? []).map((x) => x.id));
  const conAnticipo = (citas.data ?? []).map((x) => ({ ...x, anticipo: anticipos.get(x.id) ?? null }));
  return c.json({ citas: conAnticipo, bloqueos: bloqueos.data, horario: horario.data, fechas, porDia, espera: espera.data ?? [], turnos: await leerTurnos(sb) });
});

// Cita agendada por el barbero (cliente que llama o llega). No exige correo y puede ser en cualquier hueco.
agenda.post('/agenda/citas', panel, async (c) => {
  const sb = supabaseAdmin(c.env);
  const r = await crearCita(c.env, sb, await c.req.json<Reserva>().catch(() => ({}) as Reserva), 'panel');
  if ('error' in r) return c.json({ error: r.error }, r.status);
  const enviado = await avisarConfirmacion(c.env, r.datos);
  if (enviado.alguno) await sb.from('citas').update({ correo_confirmacion_en: new Date().toISOString() }).eq('id', r.cita.id);
  return c.json({ token: r.cita.token, correo: enviado.correo, whatsapp: enviado.whatsapp }, 201);
});

const ESTADOS = ['pendiente', 'confirmada', 'cancelada', 'completada', 'no_asistio'];
const METODOS_COBRO = ['Efectivo', 'Tarjeta', 'Transferencia'];

/**
 * Deja en cobros lo que entró por la cita: el anticipo pagado en Mercado Pago y el resto cobrado en la barbería
 * (con método y propina). Si no vino y pagó anticipo, ese anticipo se queda como ingreso.
 */
async function registrarCobro(sb: SupabaseClient, cita: CitaFila, estado: string, metodo: string, propina: number, quien?: string) {
  await sb.from('cobros').delete().eq('cita_id', cita.id);
  const { data: pago } = await sb.from('pagos').select('monto').eq('cita_id', cita.id).eq('tipo', 'anticipo').eq('estado', 'aprobado').maybeSingle();
  const anticipo = Number(pago?.monto ?? 0);
  const base = { cita_id: cita.id, servicio_id: cita.servicio_id, registrado_por: quien ?? null };
  const filas = [];
  if (anticipo > 0)
    filas.push({ ...base, concepto: `${estado === 'no_asistio' ? 'Anticipo retenido (no vino)' : 'Anticipo'} · ${cita.servicios.nombre}`, monto: anticipo, metodo: 'Mercado Pago' });
  if (estado === 'completada') {
    const resto = Math.max(0, Number(cita.precio) - anticipo);
    if (resto > 0 || propina > 0 || anticipo === 0)
      filas.push({ ...base, concepto: `${cita.servicios.nombre} · ${cita.clientes.nombre}`, monto: resto, propina, metodo });
  }
  if (!filas.length) return;
  const { error } = await sb.from('cobros').insert(filas);
  if (error) throw new Error(error.message);
}

agenda.patch('/agenda/citas/:id', panel, async (c) => {
  const id = c.req.param('id');
  const { estado, cobro } = await c.req.json<{ estado?: string; cobro?: { metodo?: string; propina?: number } }>().catch(() => ({ estado: undefined, cobro: undefined }));
  if (!UUID.test(id) || !estado || !ESTADOS.includes(estado)) return c.json({ error: 'Cambio inválido' }, 400);
  const metodo = cobro?.metodo ?? 'Efectivo';
  const propina = Math.round(Number(cobro?.propina ?? 0) * 100) / 100;
  if (!METODOS_COBRO.includes(metodo) || !(propina >= 0) || propina > 10000) return c.json({ error: 'Cobro inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data: antes } = await sb.from('citas').select(SELECT_CITA).eq('id', id).maybeSingle();
  const cita = antes as unknown as CitaFila | null;
  if (!cita) return c.json({ error: 'No encontramos esa cita' }, 404);
  const { error } = await sb.from('citas').update({ estado, ...(estado === 'cancelada' ? { cancelada_por: 'barbero' } : {}) }).eq('id', id);
  if (error) return c.json({ error: error.code === '23P01' ? 'Ese horario ya está ocupado' : error.message }, error.code === '23P01' ? 409 : 500);
  if (estado === 'completada' || estado === 'no_asistio')
    await registrarCobro(sb, cita, estado, metodo, propina, c.get('perfil')?.id).catch((e) => console.log('Cobro de cita', (e as Error).message));
  else if (cita.estado === 'completada' || cita.estado === 'no_asistio') await sb.from('cobros').delete().eq('cita_id', cita.id); // se corrigió el estado
  // Avisar al cliente si el barbero cancela una cita futura.
  if (estado === 'cancelada' && ACTIVAS.includes(cita.estado) && Date.parse(cita.inicio) > Date.now()) {
    await avisarCancelacion(c.env, datosDe(cita, await direccion(sb)));
    despues(c, avisarEspera(c.env, diaEn(new Date(cita.inicio), c.env.ZONA_HORARIA)));
  }
  return c.json({ ok: true });
});

// Mandar el recordatorio a mano (para probar o si el cliente lo pide). Primero WhatsApp; si no sale, correo.
agenda.post('/agenda/citas/:id/recordatorio', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Cita inválida' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('citas').select(SELECT_CITA).eq('id', id).maybeSingle();
  const cita = data as unknown as CitaFila | null;
  if (!cita) return c.json({ error: 'No encontramos esa cita' }, 404);
  if (!ACTIVAS.includes(cita.estado) || Date.parse(cita.inicio) < Date.now()) return c.json({ error: 'Solo se recuerdan citas activas que aún no pasan' }, 409);
  const d = datosDe(cita, await direccion(sb));
  const canal = (await avisarRecordatorioCanal(c.env, d, Boolean(cita.clientes.email)));
  if (!canal) return c.json({ error: 'No se pudo enviar el recordatorio. Intenta más tarde o escríbele directo.' }, 502);
  await sb.from('citas').update({ recordatorio_en: new Date().toISOString() }).eq('id', cita.id);
  return c.json({ canal });
});

// Ficha del cliente: visitas, faltas, gasto y notas del barbero (estilo, alergias, preferencias).
agenda.get('/agenda/clientes/:id', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Cliente inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const [cl, ci, lealtad] = await Promise.all([
    sb.from('clientes').select('*').eq('id', id).maybeSingle(),
    sb.from('citas').select('inicio, estado, precio, servicios(nombre), encuestas(calificacion, comentario)').eq('cliente_id', id).order('inicio', { ascending: false }).limit(30),
    lealtadDe(sb, id).catch(() => null),
  ]);
  const h = await historialCliente(sb, id).catch(() => null);
  if (!cl.data) return c.json({ error: 'No encontramos al cliente' }, 404);
  const citas = (ci.data ?? []) as unknown as { inicio: string; estado: string; precio: number; servicios: { nombre: string }; encuestas: { calificacion: number; comentario: string } | null }[];
  const atendidas = citas.filter((x) => x.estado === 'completada' || (x.estado === 'confirmada' && Date.parse(x.inicio) < Date.now()));
  const { id: _id, nombre, telefono, email, notas, sin_correos, creado, anticipo } = cl.data;
  return c.json({
    id: _id, nombre, telefono, email, notas, sin_correos, creado, anticipo: anticipo ?? null,
    visitas: atendidas.length,
    faltas: citas.filter((x) => x.estado === 'no_asistio').length,
    faltasAnticipo: h?.faltas ?? 0,
    gastado: atendidas.reduce((n, x) => n + Number(x.precio), 0),
    lealtad,
    historial: citas.slice(0, 10).map((x) => ({ inicio: x.inicio, estado: x.estado, servicio: x.servicios.nombre, calificacion: x.encuestas?.calificacion ?? null })),
  });
});

agenda.patch('/agenda/clientes/:id', panel, async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<{ notas?: string; anticipo?: string | null; nombre?: string; telefono?: string; email?: string }>().catch(() => ({}) as Record<string, string>);
  const datos = datosCliente(b, true);
  if ('error' in datos) return c.json({ error: datos.error }, 400);
  const cambio: Record<string, unknown> = { ...datos.cambio };
  if (typeof b.notas === 'string') cambio.notas = b.notas.trim().slice(0, 1000);
  if (b.anticipo !== undefined) {
    if (b.anticipo !== null && b.anticipo !== 'siempre' && b.anticipo !== 'nunca') return c.json({ error: 'Cambio inválido' }, 400);
    cambio.anticipo = b.anticipo;
  }
  if (!UUID.test(id) || !Object.keys(cambio).length) return c.json({ error: 'Cambio inválido' }, 400);
  const { error } = await supabaseAdmin(c.env).from('clientes').update({ ...cambio, actualizado: new Date().toISOString() }).eq('id', id);
  if (error) return c.json({ error: error.code === '23505' ? 'Ya hay un cliente con ese teléfono' : error.message }, error.code === '23505' ? 409 : 500);
  return c.json({ ok: true });
});

// Opiniones: promedio y las más recientes.
agenda.get('/agenda/opiniones', panel, async (c) => {
  const { data, error } = await supabaseAdmin(c.env)
    .from('encuestas')
    .select('calificacion, comentario, creado, citas(inicio, servicios(nombre), clientes(nombre))')
    .order('creado', { ascending: false })
    .limit(200);
  if (error) return fallo(c, error);
  const filas = (data ?? []) as unknown as { calificacion: number; comentario: string; creado: string; citas: { inicio: string; servicios: { nombre: string }; clientes: { nombre: string } } }[];
  const promedio = filas.length ? filas.reduce((n, f) => n + f.calificacion, 0) / filas.length : null;
  return c.json({
    promedio, total: filas.length,
    porEstrellas: [1, 2, 3, 4, 5].map((n) => filas.filter((f) => f.calificacion === n).length),
    recientes: filas.slice(0, 30).map((f) => ({ calificacion: f.calificacion, comentario: f.comentario, creado: f.creado, cliente: f.citas.clientes.nombre, servicio: f.citas.servicios.nombre, inicio: f.citas.inicio })),
  });
});

// Apartar horario: una hora, un día completo o varios días (vacaciones, comida, pendiente).
agenda.post('/agenda/bloqueos', panel, async (c) => {
  const b = await c.req.json<{ inicio?: string; fin?: string; motivo?: string }>().catch(() => ({}) as Record<string, string>);
  const inicio = new Date(b.inicio ?? '');
  const fin = new Date(b.fin ?? '');
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime()) || fin <= inicio) return c.json({ error: 'Revisa el inicio y el fin' }, 400);
  if (fin.getTime() - inicio.getTime() > 60 * 864e5) return c.json({ error: 'Máximo 60 días por bloqueo' }, 400);
  const sb = supabaseAdmin(c.env);
  const barbero = await barberoDelPanel(sb, c.get('perfil'));
  if (!barbero) return c.json(SIN_BARBERO, 409);
  const { data, error } = await sb.from('bloqueos').insert({ barbero_id: barbero, inicio: inicio.toISOString(), fin: fin.toISOString(), motivo: (b.motivo ?? '').trim().slice(0, 80) }).select('id').single();
  if (error) return fallo(c, error);
  // Citas que quedan dentro del bloqueo: el barbero decide si las cancela.
  const { count } = await sb.from('citas').select('id', { count: 'exact', head: true }).eq('barbero_id', barbero).in('estado', ACTIVAS).lt('inicio', fin.toISOString()).gt('fin', inicio.toISOString());
  return c.json({ id: data.id, citasDentro: count ?? 0 }, 201);
});

agenda.delete('/agenda/bloqueos/:id', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Bloqueo inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const barbero = await barberoDelPanel(sb, c.get('perfil'));
  if (!barbero) return c.json(SIN_BARBERO, 409);
  const { data: quitado, error } = await sb.from('bloqueos').delete().eq('id', id).eq('barbero_id', barbero).select('inicio').maybeSingle();
  if (error) return fallo(c, error);
  if (quitado) despues(c, avisarEspera(c.env, diaEn(new Date(quitado.inicio), c.env.ZONA_HORARIA)));
  return c.json({ ok: true });
});

// Horario semanal: [{ dia, abre, cierra }] con los días que abre.
agenda.put('/agenda/horario', panel, async (c) => {
  const b = await c.req.json<{ dias?: { dia: number; abre: string; cierra: string; turnos?: string[] }[] }>().catch(() => ({ dias: undefined }));
  const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!Array.isArray(b.dias) || b.dias.some((d) => !(d.dia >= 0 && d.dia <= 6) || !hora.test(d.abre) || !hora.test(d.cierra) || d.cierra <= d.abre))
    return c.json({ error: 'Revisa las horas: cada día debe cerrar después de abrir' }, 400);
  const turnos: Record<number, string[]> = {};
  for (const d of b.dias) {
    if (!d.turnos) continue;
    const l = [...new Set(d.turnos)].sort();
    if (l.some((x) => !hora.test(x) || x < d.abre || x >= d.cierra)) return c.json({ error: 'Las horas de inicio deben quedar entre que abres y cierras' }, 400);
    if (l.length) turnos[d.dia] = l;
  }
  const sb = supabaseAdmin(c.env);
  const barbero = await barberoDelPanel(sb, c.get('perfil'));
  if (!barbero) return c.json(SIN_BARBERO, 409);
  const { error: e1 } = await sb.from('horario_semanal').delete().eq('barbero_id', barbero);
  if (e1) return fallo(c, e1);
  if (b.dias.length) {
    const { error } = await sb.from('horario_semanal').insert(b.dias.map((d) => ({ barbero_id: barbero, dia: d.dia, abre: d.abre, cierra: d.cierra })));
    if (error) return fallo(c, error);
  }
  const { error: e3 } = await sb.from('ajustes').upsert({ clave: 'turnos', valor: turnos, actualizado: new Date().toISOString() });
  if (e3) return fallo(c, e3);
  return c.json({ ok: true });
});

// Horario especial de una fecha: otro horario o cerrado (festivos, vacaciones). Solo cambia ese día.
agenda.put('/agenda/fechas/:fecha', panel, async (c) => {
  const fecha = c.req.param('fecha');
  if (!DIA.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`))) return c.json({ error: 'Fecha inválida' }, 400);
  if (fecha < hoy(c.env)) return c.json({ error: 'Ese día ya pasó' }, 400);
  const b = await c.req.json<{ cerrado?: boolean; abre?: string; cierra?: string; turnos?: string[]; motivo?: string }>().catch(() => ({}) as Record<string, never>);
  const cerrado = b.cerrado === true;
  let turnos: string[] | null = null;
  if (!cerrado) {
    if (!HORA_VALIDA.test(b.abre ?? '') || !HORA_VALIDA.test(b.cierra ?? '') || b.cierra! <= b.abre!) return c.json({ error: 'Revisa las horas: debe cerrar después de abrir' }, 400);
    if (Array.isArray(b.turnos) && b.turnos.length) {
      turnos = [...new Set(b.turnos)].sort();
      if (turnos.some((x) => typeof x !== 'string' || !HORA_VALIDA.test(x) || x < b.abre! || x >= b.cierra!)) return c.json({ error: 'Las horas de inicio deben quedar entre que abres y cierras' }, 400);
    }
  }
  const motivo = String(b.motivo ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const sb = supabaseAdmin(c.env);
  const barbero = await barberoDelPanel(sb, c.get('perfil'));
  if (!barbero) return c.json(SIN_BARBERO, 409);
  const { error } = await sb.from('horario_fechas').upsert({
    barbero_id: barbero, fecha, abre: cerrado ? null : b.abre, cierra: cerrado ? null : b.cierra, turnos, motivo,
  });
  if (error) return fallo(c, error);
  // Citas que ya estaban ese día y quedan fuera del nuevo horario: no se cancelan solas, solo se avisa.
  const { data: citas } = await sb.from('citas').select('inicio, fin').eq('barbero_id', barbero).in('estado', ACTIVAS)
    .gte('inicio', inicioDelDia(fecha, c.env.ZONA_HORARIA)).lt('inicio', inicioDelDia(sumarDias(fecha, 1), c.env.ZONA_HORARIA));
  const base = Date.parse(inicioDelDia(fecha, c.env.ZONA_HORARIA));
  const desde = cerrado ? 0 : base + aMinutos(b.abre!) * 60000;
  const hasta = cerrado ? 0 : base + aMinutos(b.cierra!) * 60000;
  const citasFuera = (citas ?? []).filter((x) => cerrado || Date.parse(x.inicio) < desde || Date.parse(x.fin) > hasta).length;
  if (!cerrado) despues(c, avisarEspera(c.env, fecha));
  return c.json({ ok: true, citasFuera });
});

// Quita el horario especial: ese día vuelve al horario de la semana.
agenda.delete('/agenda/fechas/:fecha', panel, async (c) => {
  const fecha = c.req.param('fecha');
  if (!DIA.test(fecha)) return c.json({ error: 'Fecha inválida' }, 400);
  const sb = supabaseAdmin(c.env);
  const barbero = await barberoDelPanel(sb, c.get('perfil'));
  if (!barbero) return c.json(SIN_BARBERO, 409);
  const { error } = await sb.from('horario_fechas').delete().eq('barbero_id', barbero).eq('fecha', fecha);
  if (error) return fallo(c, error);
  if (fecha >= hoy(c.env)) despues(c, avisarEspera(c.env, fecha));
  return c.json({ ok: true });
});

// Servicios: el barbero ajusta precio, duración y cuáles se ofrecen.
agenda.get('/agenda/servicios', panel, async (c) => {
  const { data, error } = await supabaseAdmin(c.env).from('servicios').select('id, nombre, descripcion, precio, duracion_min, es_paquete, activo, orden').order('orden');
  if (error) return fallo(c, error);
  return c.json(data);
});

agenda.post('/agenda/servicios', panel, async (c) => {
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}));
  const v = validarServicio(b, true);
  if ('error' in v) return c.json(v, 400);
  const { data, error } = await supabaseAdmin(c.env).from('servicios').insert({ ...v, sucursal_id: '00000000-0000-4000-8000-000000000001', orden: 100 }).select('id').single();
  if (error) return fallo(c, error);
  return c.json(data, 201);
});

agenda.patch('/agenda/servicios/:id', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Servicio inválido' }, 400);
  const v = validarServicio(await c.req.json<Record<string, unknown>>().catch(() => ({})), false);
  if ('error' in v) return c.json(v, 400);
  const { error } = await supabaseAdmin(c.env).from('servicios').update(v).eq('id', id);
  if (error) return fallo(c, error);
  return c.json({ ok: true });
});

function validarServicio(b: Record<string, unknown>, nuevo: boolean): Record<string, unknown> | { error: string } {
  const out: Record<string, unknown> = {};
  if (b.nombre !== undefined || nuevo) {
    const n = String(b.nombre ?? '').trim();
    if (n.length < 2) return { error: 'Escribe el nombre del servicio' };
    out.nombre = n.slice(0, 80);
  }
  if (b.descripcion !== undefined) out.descripcion = String(b.descripcion).trim().slice(0, 300) || null;
  if (b.precio !== undefined || nuevo) {
    const p = Number(b.precio);
    if (!(p >= 0 && p < 100000)) return { error: 'Revisa el precio' };
    out.precio = p;
  }
  if (b.duracion_min !== undefined || nuevo) {
    const d = Number(b.duracion_min);
    if (!Number.isInteger(d) || d < 5 || d > 480) return { error: 'La duración va de 5 a 480 minutos' };
    out.duracion_min = d;
  }
  if (b.activo !== undefined) out.activo = !!b.activo;
  return out;
}

// ---------------------------------------------------------------- Tareas programadas (cron cada 15 min)

const datosDe = (cita: CitaFila, dir: string): DatosCita => ({
  token: cita.token, inicio: cita.inicio, fin: cita.fin, cliente: cita.clientes.nombre, email: cita.clientes.email,
  telefono: cita.clientes.telefono, servicio: cita.servicios.nombre, precio: Number(cita.precio), direccion: dir,
});

/** Recordatorio a las citas que empiezan en las próximas 3 horas y aún no lo tienen. */
export async function enviarRecordatorios(env: Env, ahora = new Date()) {
  const sb = supabaseAdmin(env);
  const { data, error } = await sb
    .from('citas')
    .select(`${SELECT_CITA}, creado`)
    .eq('estado', 'pendiente')
    .is('recordatorio_en', null)
    .gt('inicio', new Date(ahora.getTime() + 20 * 60e3).toISOString())
    .lte('inicio', new Date(ahora.getTime() + 3 * 3600e3).toISOString());
  if (error) throw new Error(error.message);
  const dir = await direccion(sb);
  let enviados = 0;
  for (const cita of (data ?? []) as unknown as (CitaFila & { creado: string })[]) {
    // Si reservó hace menos de 3 horas o pidió no recibir avisos, basta con la confirmación.
    // Sin correo igual le llega por WhatsApp (si está configurado).
    const omitir = Date.parse(cita.inicio) - Date.parse(cita.creado) < 3 * 3600e3 || cita.clientes.sin_correos || (!cita.clientes.email && !waConfigurado(env));
    const ok = omitir ? false : await avisarRecordatorio(env, datosDe(cita, dir), Boolean(cita.clientes.email));
    if (ok || omitir) await sb.from('citas').update({ recordatorio_en: ahora.toISOString() }).eq('id', cita.id);
    if (ok) enviados++;
  }
  return enviados;
}

/** Encuesta unas 2 horas después de la cita atendida (o confirmada que no se marcó como falta). */
export async function enviarEncuestas(env: Env, ahora = new Date()) {
  const sb = supabaseAdmin(env);
  const { data, error } = await sb
    .from('citas')
    .select(SELECT_CITA)
    .in('estado', ['confirmada', 'completada'])
    .is('encuesta_en', null)
    .lt('fin', new Date(ahora.getTime() - 2 * 3600e3).toISOString())
    .gt('fin', new Date(ahora.getTime() - 48 * 3600e3).toISOString());
  if (error) throw new Error(error.message);
  const dir = await direccion(sb);
  let enviados = 0;
  for (const cita of (data ?? []) as unknown as CitaFila[]) {
    const omitir = cita.clientes.sin_correos || !cita.clientes.email;
    const ok = omitir ? false : await correoEncuesta(env, datosDe(cita, dir)).catch(() => false);
    if (ok || omitir) await sb.from('citas').update({ encuesta_en: ahora.toISOString() }).eq('id', cita.id);
    if (ok) enviados++;
  }
  return enviados;
}

/** "Ya te toca tu corte" a las 4 semanas de la última visita, sin cita futura. Máximo 20 por corrida. */
export async function enviarRegresos(env: Env) {
  const sb = supabaseAdmin(env);
  const { data, error } = await sb.rpc('clientes_para_regreso', { dias: 28 });
  if (error) throw new Error(error.message);
  let enviados = 0;
  for (const r of ((data ?? []) as { cliente_id: string; nombre: string; email: string; servicio_id: string; servicio: string; token: string }[]).slice(0, 20)) {
    const ok = await correoRegreso(env, r).catch(() => false);
    if (ok) {
      await sb.from('clientes').update({ aviso_regreso_en: new Date().toISOString() }).eq('id', r.cliente_id);
      enviados++;
    }
  }
  return enviados;
}

/** Lo que corre el cron. Encuestas y "ya te toca" solo en horario de día (10 a 20 h de la barbería). */
export async function tareasAgenda(env: Env, ahora = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: env.ZONA_HORARIA, hour: 'numeric', hourCycle: 'h23' }).format(ahora));
  const diurno = h >= 10 && h < 20;
  await liberarVencidos(supabaseAdmin(env));
  const [recordatorios, encuestas, regresos] = await Promise.all([
    enviarRecordatorios(env, ahora),
    diurno ? enviarEncuestas(env, ahora) : 0,
    diurno && h === 11 ? enviarRegresos(env) : 0,
  ]);
  return { recordatorios, encuestas, regresos };
}
