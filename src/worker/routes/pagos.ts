import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { avisarConfirmacion } from '../lib/avisos';
import { avisarEquipo, avisoCitaNueva } from '../lib/push';
import { crearPreferencia, cuentaMp, firmaValida, leerPago, montoAnticipo, mpConfigurado } from '../lib/mercadopago';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';

// Anticipo con Mercado Pago al reservar. Opcional: Snoop lo prende y elige porcentaje o monto fijo.
// Flujo: reserva → cita "pendiente" que aparta el horario → Checkout Pro → webhook → cita confirmada.
// Si no paga antes de que venza, se cancela sola y el horario vuelve a estar libre.
export const pagos = new Hono<AppEnv>();
const panel = requiere('barbero');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * para: 'todos' pide a cualquiera; 'reglas' solo a clientes nuevos (si nuevos) y a quien junte `faltas` o más
 * (plantones y cancelaciones suyas; 0 = no cuenta). La marca del cliente (siempre/nunca) gana sobre todo.
 */
export interface AjusteAnticipo { activo: boolean; tipo: 'porcentaje' | 'monto'; valor: number; minutos: number; para: 'todos' | 'reglas'; nuevos: boolean; faltas: number }

export async function leerAnticipo(sb: SupabaseClient): Promise<AjusteAnticipo> {
  const { data } = await sb.from('ajustes').select('valor').eq('clave', 'anticipo').maybeSingle();
  const v = (data?.valor ?? {}) as Partial<AjusteAnticipo>;
  return {
    activo: v.activo === true,
    tipo: v.tipo === 'monto' ? 'monto' : 'porcentaje',
    valor: Number(v.valor) > 0 ? Number(v.valor) : 50,
    minutos: Math.min(120, Math.max(10, Number(v.minutos) || 20)),
    para: v.para === 'todos' ? 'todos' : 'reglas',
    nuevos: v.nuevos !== false,
    faltas: Number.isInteger(Number(v.faltas)) && Number(v.faltas) >= 0 ? Math.min(20, Number(v.faltas)) : 2,
  };
}

export interface Historial { visitas: number; faltas: number }

/** Visitas atendidas y faltas (no llegó, o canceló él) de un cliente. Las que se liberaron por no pagar no cuentan. */
export async function historialCliente(sb: SupabaseClient, clienteId: string, sinCita?: string): Promise<Historial> {
  const { data } = await sb.from('citas').select('id, inicio, estado, cancelada_por').eq('cliente_id', clienteId).limit(500);
  const citas = (data ?? []).filter((x) => x.id !== sinCita);
  let vencidas = new Set<string>();
  const canceladas = citas.filter((x) => x.estado === 'cancelada' && x.cancelada_por === 'cliente').map((x) => x.id);
  if (canceladas.length) {
    const { data: p } = await sb.from('pagos').select('cita_id').eq('estado', 'vencido').in('cita_id', canceladas);
    vencidas = new Set((p ?? []).map((x) => x.cita_id as string));
  }
  return {
    visitas: citas.filter((x) => x.estado === 'completada' || (x.estado === 'confirmada' && Date.parse(x.inicio) < Date.now())).length,
    faltas: citas.filter((x) => x.estado === 'no_asistio' || (x.estado === 'cancelada' && x.cancelada_por === 'cliente' && !vencidas.has(x.id))).length,
  };
}

/** Decide si a este cliente se le pide anticipo. */
export function tocaAnticipo(a: AjusteAnticipo, marca: string | null | undefined, h: Historial) {
  if (marca === 'nunca') return false;
  if (marca === 'siempre' || a.para === 'todos') return true;
  if (a.nuevos && h.visitas === 0) return true;
  return a.faltas > 0 && h.faltas >= a.faltas;
}

/** Libera horarios de anticipos vencidos. Si la migración aún no existe, no hace nada. */
export async function liberarVencidos(sb: SupabaseClient) {
  await sb.rpc('liberar_anticipos_vencidos').then(() => undefined, () => undefined);
}

interface CitaNueva { id: string; token: string; cliente_id: string }
interface DatosNueva { cliente: string; email: string | null; servicio: string; precio: number }

/** Si el anticipo está activo, crea el cobro y devuelve a dónde mandar al cliente. Si algo falla, la reserva sigue normal. */
export async function iniciarAnticipo(env: Env, sb: SupabaseClient, cita: CitaNueva, d: DatosNueva) {
  if (!mpConfigurado(env)) return null;
  const a = await leerAnticipo(sb);
  if (!a.activo) return null;
  const { data: cl } = await sb.from('clientes').select('anticipo').eq('id', cita.cliente_id).maybeSingle();
  if (!tocaAnticipo(a, cl?.anticipo, await historialCliente(sb, cita.cliente_id, cita.id))) return null;
  const monto = montoAnticipo(d.precio, a);
  const vence = new Date(Date.now() + a.minutos * 60e3).toISOString();
  const { data: pago, error } = await sb.from('pagos').insert({ tipo: 'anticipo', cita_id: cita.id, monto, vence }).select('id').single();
  if (error || !pago) return null;
  try {
    const p = await crearPreferencia(env, {
      pagoId: pago.id, titulo: `Anticipo ${d.servicio} · RenewStyle`, monto, email: d.email, nombre: d.cliente, vence,
      regreso: `${env.APP_URL}/cita/${cita.token}`,
    });
    await sb.from('pagos').update({ mp_preferencia: p.id, actualizado: new Date().toISOString() }).eq('id', pago.id);
    return { url: p.url, monto, vence };
  } catch (e) {
    console.log('Mercado Pago', (e as Error).message);
    await sb.from('pagos').update({ estado: 'cancelado', actualizado: new Date().toISOString() }).eq('id', pago.id);
    return null;
  }
}

export interface PagoCita { monto: number; estado: string; vence: string | null; metodo: string | null }

/** Último anticipo de cada cita (para la página de la cita y el panel). */
export async function pagosDeCitas(sb: SupabaseClient, ids: string[]): Promise<Map<string, PagoCita>> {
  const m = new Map<string, PagoCita>();
  if (!ids.length) return m;
  const { data, error } = await sb.from('pagos').select('cita_id, monto, estado, vence, metodo, creado').eq('tipo', 'anticipo').in('cita_id', ids).order('creado');
  if (error) return m; // tabla aún sin crear
  for (const p of data ?? []) if (p.estado !== 'cancelado' || !m.has(p.cita_id)) m.set(p.cita_id, { monto: Number(p.monto), estado: p.estado, vence: p.vence, metodo: p.metodo });
  return m;
}

// Lo que necesita la reserva para avisar del anticipo antes de confirmar.
pagos.get('/anticipo', async (c) => {
  const a = await leerAnticipo(supabaseAdmin(c.env));
  c.header('Cache-Control', 'public, max-age=60');
  return c.json({ activo: a.activo && mpConfigurado(c.env), tipo: a.tipo, valor: a.valor, minutos: a.minutos, para: a.para, nuevos: a.nuevos, faltas: a.faltas });
});

pagos.get('/agenda/anticipo', panel, async (c) => {
  const cuenta = await cuentaMp(c.env).catch(() => null);
  return c.json({
    ...(await leerAnticipo(supabaseAdmin(c.env))), mercadoPago: mpConfigurado(c.env),
    cuentaMp: cuenta ? { nickname: cuenta.nickname, prueba: cuenta.prueba, pais: cuenta.site_id } : null,
  });
});

pagos.put('/agenda/anticipo', requiere('admin'), async (c) => {
  const b = await c.req.json<Partial<AjusteAnticipo>>().catch(() => ({}) as Partial<AjusteAnticipo>);
  const tipo = b.tipo === 'monto' ? 'monto' : 'porcentaje';
  const valor = Number(b.valor);
  const minutos = Number(b.minutos ?? 20);
  if (tipo === 'porcentaje' && (!Number.isInteger(valor) || valor < 10 || valor > 100)) return c.json({ error: 'El porcentaje va de 10 a 100' }, 400);
  if (tipo === 'monto' && (!(valor >= 10) || valor > 5000)) return c.json({ error: 'El monto va de $10 a $5,000' }, 400);
  if (!Number.isInteger(minutos) || minutos < 10 || minutos > 120) return c.json({ error: 'El tiempo para pagar va de 10 a 120 minutos' }, 400);
  const faltas = Number(b.faltas ?? 2);
  if (!Number.isInteger(faltas) || faltas < 0 || faltas > 20) return c.json({ error: 'Las faltas van de 0 a 20' }, 400);
  const valorFinal = { activo: b.activo === true, tipo, valor, minutos, para: b.para === 'todos' ? 'todos' : 'reglas', nuevos: b.nuevos !== false, faltas };
  if (valorFinal.activo && !mpConfigurado(c.env)) return c.json({ error: 'Primero hay que conectar Mercado Pago' }, 409);
  const sb = supabaseAdmin(c.env);
  const { error } = await sb.from('ajustes').upsert({ clave: 'anticipo', valor: valorFinal, actualizado: new Date().toISOString() });
  if (error) return fallo(c, error);
  await anotar(sb, c.get('perfil'), 'anticipo.ajustar', valorFinal);
  return c.json({ ok: true });
});

// Volver a intentar el pago desde la página de la cita (si cerró Mercado Pago o le rechazaron la tarjeta).
pagos.post('/citas/token/:token/pagar', async (c) => {
  const token = c.req.param('token');
  if (!UUID.test(token)) return c.json({ error: 'Enlace inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  await liberarVencidos(sb);
  const { data: cita } = await sb.from('citas').select('id, token, estado, precio, servicios(nombre), clientes(nombre, email)').eq('token', token).maybeSingle();
  if (!cita) return c.json({ error: 'No encontramos esa cita' }, 404);
  const { data: pago } = await sb.from('pagos').select('id, monto, vence, estado').eq('cita_id', cita.id).eq('tipo', 'anticipo').eq('estado', 'pendiente').maybeSingle();
  if (!pago || cita.estado !== 'pendiente') return c.json({ error: 'Esta cita ya no tiene un anticipo por pagar' }, 409);
  const s = cita.servicios as unknown as { nombre: string };
  const cl = cita.clientes as unknown as { nombre: string; email: string | null };
  try {
    const p = await crearPreferencia(c.env, { pagoId: pago.id, titulo: `Anticipo ${s.nombre} · RenewStyle`, monto: Number(pago.monto), email: cl.email, nombre: cl.nombre, vence: pago.vence, regreso: `${c.env.APP_URL}/cita/${cita.token}` });
    await sb.from('pagos').update({ mp_preferencia: p.id, actualizado: new Date().toISOString() }).eq('id', pago.id);
    return c.json({ url: p.url });
  } catch (e) {
    return fallo(c, e as Error, 502);
  }
});

const ESTADO_MP: Record<string, string> = {
  approved: 'aprobado', authorized: 'pendiente', in_process: 'pendiente', in_mediation: 'pendiente', pending: 'pendiente',
  rejected: 'pendiente', cancelled: 'pendiente', refunded: 'reembolsado', charged_back: 'reembolsado',
};

/** Aplica un pago de Mercado Pago a nuestro registro. Idempotente: el mismo aviso puede llegar varias veces. */
export async function aplicarPago(env: Env, sb: SupabaseClient, mpId: string) {
  const p = await leerPago(env, mpId);
  if (!p.external_reference || !UUID.test(p.external_reference)) return 'sin-referencia';
  const { data: pago } = await sb.from('pagos').select('id, cita_id, monto, estado').eq('id', p.external_reference).maybeSingle();
  if (!pago) return 'desconocido';
  let estado = ESTADO_MP[p.status] ?? pago.estado;
  if (estado === 'aprobado' && Number(p.transaction_amount) + 0.001 < Number(pago.monto)) estado = pago.estado; // monto incompleto: no cuenta
  if (pago.estado === 'vencido' && estado === 'pendiente') estado = 'vencido';
  await sb.from('pagos').update({
    estado, mp_pago: String(p.id), mp_estado: p.status, metodo: p.payment_type_id ?? p.payment_method_id ?? null,
    ...(estado === 'aprobado' ? { pagado_en: p.date_approved ?? new Date().toISOString() } : {}), actualizado: new Date().toISOString(),
  }).eq('id', pago.id);

  if (estado === 'aprobado' && pago.estado !== 'aprobado' && pago.cita_id) {
    // Confirma la cita. Si se había liberado por tiempo y el hueco sigue libre, la recupera.
    const { data: cita } = await sb.from('citas')
      .select('id, token, inicio, fin, estado, precio, correo_confirmacion_en, barbero_id, servicios(nombre), clientes(nombre, email, telefono), barbero:perfiles!citas_barbero_id_fkey(nombre)').eq('id', pago.cita_id).maybeSingle();
    if (cita && ['pendiente', 'cancelada'].includes(cita.estado)) {
      const { error } = await sb.from('citas').update({ estado: 'confirmada', cancelada_por: null }).eq('id', cita.id);
      if (!error && !cita.correo_confirmacion_en) {
        const s = cita.servicios as unknown as { nombre: string };
        const cl = cita.clientes as unknown as { nombre: string; email: string | null; telefono: string };
        const { data: suc } = await sb.from('sucursales').select('direccion').limit(1).maybeSingle();
        const { alguno: ok } = await avisarConfirmacion(env, { confirmada: true, token: cita.token, inicio: cita.inicio, fin: cita.fin, cliente: cl.nombre, email: cl.email, telefono: cl.telefono, servicio: s.nombre, precio: Number(cita.precio), direccion: suc?.direccion ?? 'Renew Style', barbero: (cita.barbero as unknown as { nombre: string } | null)?.nombre ?? null });
        if (ok) await sb.from('citas').update({ correo_confirmacion_en: new Date().toISOString() }).eq('id', cita.id);
        // Ya pagó el anticipo: ahora sí es cita nueva para el barbero.
        await avisarEquipo(env, sb, cita.barbero_id, avisoCitaNueva(env.ZONA_HORARIA, { cliente: cl.nombre, servicio: s.nombre, inicio: cita.inicio, token: cita.token, barbero: (cita.barbero as unknown as { nombre: string } | null)?.nombre ?? null }, cita.barbero_id)).catch((e) => console.error('aviso al celular', e));
      }
    }
  }
  return estado;
}

// Aviso de Mercado Pago. Solo se cree lo que dice la API de Mercado Pago, nunca el cuerpo del aviso.
pagos.post('/mercadopago/webhook', async (c) => {
  if (!mpConfigurado(c.env)) return c.json({ ok: true });
  const cuerpo = await c.req.json<{ type?: string; action?: string; data?: { id?: string | number } }>().catch(() => ({}) as Record<string, never>);
  const tipo = c.req.query('type') ?? c.req.query('topic') ?? cuerpo.type;
  const dataId = String(c.req.query('data.id') ?? c.req.query('id') ?? cuerpo.data?.id ?? '');
  if (tipo !== 'payment' || !/^\d+$/.test(dataId)) return c.json({ ok: true }); // otros avisos no nos interesan
  if (c.env.MP_WEBHOOK_SECRET && !(await firmaValida(c.env.MP_WEBHOOK_SECRET, c.req.header('x-signature'), c.req.header('x-request-id'), dataId)))
    return c.json({ error: 'Firma inválida' }, 401);
  try {
    const estado = await aplicarPago(c.env, supabaseAdmin(c.env), dataId);
    return c.json({ ok: true, estado });
  } catch (e) {
    console.log('Webhook Mercado Pago', (e as Error).message);
    return c.json({ error: 'Reintenta' }, 500); // Mercado Pago reintenta solo
  }
});
