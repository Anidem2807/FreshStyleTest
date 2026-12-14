import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere, esAdmin } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { notificar } from '../lib/avisos';
import { libres } from '../lib/disponibilidad';
import { logoValido } from './registro';
import { HORA_VALIDA, correoValido, sumarDias } from '../../shared/agenda';
import { aCsv } from '../../shared/csv';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { normalizarTelefono } from '../../shared/telefono';
import { planPorId } from '../../shared/planes';
import { aSlug, type Cita, type Estado, type Horario } from '../../shared/tipos';

export const panel = new Hono<AppEnv>();
panel.use('/p/*', requiere());

const soloAdmin = (rol: string) => !esAdmin(rol as never);
const NO = { error: 'Esto solo lo puede hacer quien administra el negocio' };

panel.get('/p/yo', async (c) => {
  const sb = supabaseAdmin(c.env);
  const m = c.get('miembro');
  const { data: otros } = await sb.from('miembros').select('negocio:negocios(id, nombre, slug)').eq('user_id', m.user_id!).eq('activo', true);
  return c.json({ miembro: m, negocio: c.get('negocio'), negocios: (otros ?? []).map((o) => o.negocio) });
});

// ---------- Negocio ----------
function limpiarHorario(h: unknown): Horario | null {
  if (!h || typeof h !== 'object') return null;
  const r: Horario = {};
  for (const [k, v] of Object.entries(h as Record<string, { abre: string; cierra: string }>))
    if (/^[0-6]$/.test(k) && v && HORA_VALIDA.test(v.abre) && HORA_VALIDA.test(v.cierra) && v.abre < v.cierra) r[k as keyof Horario] = { abre: v.abre, cierra: v.cierra };
  return r;
}

panel.put('/p/negocio', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const b = await c.req.json<Record<string, unknown>>();
  const cambios: Record<string, unknown> = {};
  for (const k of ['nombre', 'telefono', 'whatsapp', 'correo', 'direccion', 'descripcion'] as const)
    if (k in b) cambios[k] = String(b[k] ?? '').trim().slice(0, k === 'descripcion' ? 400 : 120) || null;
  if (cambios.nombre === null) delete cambios.nombre;
  if ('giro' in b) cambios.giro = String(b.giro);
  if ('colores' in b) {
    const col = b.colores as Record<string, string>;
    if (['primario', 'fondo', 'acento'].every((k) => /^#[0-9a-f]{6}$/i.test(col?.[k] ?? ''))) cambios.colores = { primario: col.primario, fondo: col.fondo, acento: col.acento };
  }
  if ('logo' in b && logoValido(b.logo)) cambios.logo = b.logo;
  if ('horario' in b) cambios.horario = limpiarHorario(b.horario) ?? {};
  if ('paso_reserva' in b && [10, 15, 20, 30, 60].includes(Number(b.paso_reserva))) cambios.paso_reserva = Number(b.paso_reserva);
  if ('avisos_cliente' in b) {
    const a = b.avisos_cliente as { correo: boolean; whatsapp: boolean; recordatorio_horas: number };
    cambios.avisos_cliente = { correo: !!a.correo, whatsapp: !!a.whatsapp, recordatorio_horas: Math.min(Math.max(Number(a.recordatorio_horas) || 0, 0), 48) };
  }
  if ('plan' in b && ['basico', 'pro', 'premium'].includes(String(b.plan))) cambios.plan = b.plan; // sin cobro todavía: periodo de prueba
  const { data, error } = await supabaseAdmin(c.env).from('negocios').update(cambios).eq('id', c.get('negocio').id).select('*').single();
  if (error) return c.json({ error: 'No se guardó. Intenta de nuevo.' }, 500);
  return c.json(data);
});

// ---------- Equipo ----------
panel.get('/p/equipo', async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data: miembros } = await sb.from('miembros').select('*').eq('negocio_id', c.get('negocio').id).order('orden').order('creado_en');
  const ids = (miembros ?? []).map((m) => m.id);
  const { data: ms } = ids.length ? await sb.from('miembro_servicios').select('*').in('miembro_id', ids) : { data: [] };
  return c.json((miembros ?? []).map((m) => ({ ...m, servicios: (ms ?? []).filter((x) => x.miembro_id === m.id).map((x) => x.servicio_id) })));
});

panel.post('/p/equipo', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const neg = c.get('negocio');
  const sb = supabaseAdmin(c.env);
  const { count } = await sb.from('miembros').select('id', { count: 'exact', head: true }).eq('negocio_id', neg.id).eq('activo', true).eq('atiende', true);
  const limite = planPorId(neg.plan).limites.profesionales;
  if ((count ?? 0) >= limite) return c.json({ error: `Tu plan permite ${limite} profesionales. Cambia de plan en Ajustes para agregar más.` }, 402);
  const b = await c.req.json<{ nombre: string }>();
  const nombre = String(b.nombre ?? '').trim().slice(0, 60);
  if (nombre.length < 2) return c.json({ error: 'Escribe el nombre' }, 400);
  const { data, error } = await sb.from('miembros').insert({ negocio_id: neg.id, nombre, rol: 'profesional', color: neg.colores.acento, slug: aSlug(nombre).slice(0, 32) || null, orden: 99 }).select('*').single();
  if (error) return c.json({ error: error.code === '23505' ? 'Ya hay alguien con ese enlace; cambia el nombre.' : 'No se guardó' }, 400);
  return c.json({ ...data, servicios: [] });
});

panel.put('/p/equipo/:id', async (c) => {
  const yo = c.get('miembro');
  const id = c.req.param('id');
  const propio = id === yo.id;
  if (!propio && soloAdmin(yo.rol)) return c.json(NO, 403);
  const b = await c.req.json<Record<string, unknown>>();
  const sb = supabaseAdmin(c.env);
  const cambios: Record<string, unknown> = {};
  for (const k of ['nombre', 'bio'] as const) if (k in b) cambios[k] = String(b[k] ?? '').trim().slice(0, k === 'bio' ? 300 : 60) || null;
  if (cambios.nombre === null) delete cambios.nombre;
  if ('correo' in b) {
    const e = String(b.correo ?? '').trim().toLowerCase();
    if (e && !correoValido(e)) return c.json({ error: 'Revisa el correo' }, 400);
    cambios.correo = e || null;
  }
  if ('telefono' in b) cambios.telefono = normalizarTelefono(String(b.telefono ?? '')) ?? null;
  if ('color' in b && /^#[0-9a-f]{6}$/i.test(String(b.color))) cambios.color = b.color;
  if ('slug' in b) cambios.slug = aSlug(String(b.slug ?? '')).slice(0, 32) || null;
  if ('horario' in b) cambios.horario = b.horario === null ? null : limpiarHorario(b.horario);
  if ('avisos' in b && typeof b.avisos === 'object') {
    const a = b.avisos as Record<string, Record<string, boolean>>;
    cambios.avisos = Object.fromEntries(['nueva', 'confirmada', 'cancelada', 'resumen'].map((ev) => [ev, { correo: !!a?.[ev]?.correo, whatsapp: !!a?.[ev]?.whatsapp }]));
  }
  if (!soloAdmin(yo.rol)) {
    if ('atiende' in b) cambios.atiende = !!b.atiende;
    if ('activo' in b && !propio) cambios.activo = !!b.activo;
    if ('rol' in b && ['admin', 'profesional'].includes(String(b.rol)) && !propio) cambios.rol = b.rol;
    if ('orden' in b) cambios.orden = Number(b.orden) || 0;
  }
  const { data, error } = await sb.from('miembros').update(cambios).eq('id', id).eq('negocio_id', c.get('negocio').id).select('*').single();
  if (error) return c.json({ error: error.code === '23505' ? 'Ese enlace ya lo usa otra persona del equipo' : 'No se guardó' }, 400);
  if (Array.isArray(b.servicios) && !soloAdmin(yo.rol)) {
    const { data: validos } = await sb.from('servicios').select('id').eq('negocio_id', c.get('negocio').id).in('id', b.servicios as string[]);
    await sb.from('miembro_servicios').delete().eq('miembro_id', id);
    if (validos?.length) await sb.from('miembro_servicios').insert(validos.map((s) => ({ miembro_id: id, servicio_id: s.id })));
  }
  return c.json(data);
});

/** Crea la cuenta de acceso de alguien del equipo con una contraseña temporal (se muestra una sola vez). */
panel.post('/p/equipo/:id/acceso', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const sb = supabaseAdmin(c.env);
  const neg = c.get('negocio');
  const { data: m } = await sb.from('miembros').select('*').eq('id', c.req.param('id')).eq('negocio_id', neg.id).single();
  if (!m) return c.json({ error: 'No encontrado' }, 404);
  if (m.user_id) return c.json({ error: 'Ya tiene cuenta' }, 409);
  const correo = neg.demo ? `${m.slug || 'equipo'}-${crypto.randomUUID().slice(0, 4)}@demo.softservice.mx` : m.correo;
  if (!correo) return c.json({ error: 'Primero escribe su correo' }, 400);
  const password = `${crypto.randomUUID().slice(0, 4)}-${crypto.randomUUID().slice(0, 4)}`;
  const { data: u, error } = await sb.auth.admin.createUser({ email: correo, password, email_confirm: true, user_metadata: { nombre: m.nombre, demo: neg.demo || undefined } });
  if (error || !u.user) return c.json({ error: /already|registered|exists/i.test(error?.message ?? '') ? 'Ese correo ya tiene cuenta en Soft Service' : 'No se pudo crear la cuenta' }, 409);
  await sb.from('miembros').update({ user_id: u.user.id, correo }).eq('id', m.id);
  return c.json({ correo, password });
});

// ---------- Servicios ----------
panel.get('/p/servicios', async (c) => {
  const { data } = await supabaseAdmin(c.env).from('servicios').select('*').eq('negocio_id', c.get('negocio').id).order('categoria').order('orden').order('nombre');
  return c.json((data ?? []).map((s) => ({ ...s, precio: Number(s.precio) })));
});

function datosServicio(b: Record<string, unknown>) {
  const nombre = String(b.nombre ?? '').trim().slice(0, 80);
  const duracion = Math.round(Number(b.duracion));
  const precio = Number(b.precio);
  if (nombre.length < 2) return 'Escribe el nombre del servicio';
  if (!(duracion >= 5 && duracion <= 600)) return 'La duración va de 5 a 600 minutos';
  if (!(precio >= 0)) return 'Revisa el precio';
  return { nombre, duracion, precio, categoria: String(b.categoria ?? '').trim().slice(0, 40) || 'General', descripcion: String(b.descripcion ?? '').trim().slice(0, 300) || null, activo: b.activo !== false };
}

panel.post('/p/servicios', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const b = await c.req.json<Record<string, unknown> & { profesionales?: string[] }>();
  const d = datosServicio(b);
  if (typeof d === 'string') return c.json({ error: d }, 400);
  const sb = supabaseAdmin(c.env);
  const neg = c.get('negocio');
  const { data, error } = await sb.from('servicios').insert({ ...d, negocio_id: neg.id }).select('*').single();
  if (error || !data) return c.json({ error: 'No se guardó' }, 500);
  // Por defecto lo hace todo el equipo que atiende.
  const { data: equipo } = await sb.from('miembros').select('id').eq('negocio_id', neg.id).eq('atiende', true).eq('activo', true);
  const ids = (equipo ?? []).map((m) => m.id).filter((id) => !b.profesionales || b.profesionales.includes(id));
  if (ids.length) await sb.from('miembro_servicios').insert(ids.map((id) => ({ miembro_id: id, servicio_id: data.id })));
  return c.json(data);
});

panel.put('/p/servicios/:id', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const d = datosServicio(await c.req.json());
  if (typeof d === 'string') return c.json({ error: d }, 400);
  const { data, error } = await supabaseAdmin(c.env).from('servicios').update(d).eq('id', c.req.param('id')).eq('negocio_id', c.get('negocio').id).select('*').single();
  if (error) return c.json({ error: 'No se guardó' }, 500);
  return c.json(data);
});

panel.delete('/p/servicios/:id', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  // Las citas guardan el nombre y precio, así que el historial no se pierde.
  await supabaseAdmin(c.env).from('servicios').delete().eq('id', c.req.param('id')).eq('negocio_id', c.get('negocio').id);
  return c.json({ ok: true });
});

// ---------- Agenda ----------
panel.get('/p/citas', async (c) => {
  const neg = c.get('negocio');
  const yo = c.get('miembro');
  const desde = c.req.query('desde') ?? diaEn(new Date(), neg.zona);
  const dias = Math.min(Math.max(Number(c.req.query('dias')) || 1, 1), 42);
  const sb = supabaseAdmin(c.env);
  let q = sb.from('citas').select('*').eq('negocio_id', neg.id).gte('inicio', inicioDelDia(desde, neg.zona)).lt('inicio', inicioDelDia(sumarDias(desde, dias), neg.zona)).order('inicio');
  // Un profesional ve solo su agenda.
  if (soloAdmin(yo.rol)) q = q.eq('miembro_id', yo.id);
  else if (c.req.query('miembro')) q = q.eq('miembro_id', c.req.query('miembro')!);
  let qb = sb.from('bloqueos').select('*').eq('negocio_id', neg.id).lt('inicio', inicioDelDia(sumarDias(desde, dias), neg.zona)).gt('fin', inicioDelDia(desde, neg.zona));
  if (soloAdmin(yo.rol)) qb = qb.or(`miembro_id.eq.${yo.id},miembro_id.is.null`);
  const [{ data: citas }, { data: bloqueos }] = await Promise.all([q, qb]);
  return c.json({ citas: (citas ?? []).map((x) => ({ ...x, precio: Number(x.precio) })), bloqueos: bloqueos ?? [] });
});

/** Horarios libres para agendar desde el panel (anticipación 0). */
panel.get('/p/libres', async (c) => {
  const neg = c.get('negocio');
  const sb = supabaseAdmin(c.env);
  const { data: serv } = await sb.from('servicios').select('duracion').eq('id', c.req.query('servicio') ?? '').eq('negocio_id', neg.id).maybeSingle();
  const { data: m } = await sb.from('miembros').select('id, horario').eq('id', c.req.query('miembro') ?? '').eq('negocio_id', neg.id).maybeSingle();
  const dia = c.req.query('dia') ?? diaEn(new Date(), neg.zona);
  if (!serv || !m) return c.json({ libres: [] });
  const r = await libres(sb, { ...neg, paso_reserva: 15 }, [m], dia, 1, serv.duracion, 0, c.req.query('ignorar'));
  return c.json({ libres: r[dia]?.[m.id] ?? [] });
});

/** ¿Esa persona ya tiene otra cita activa que se cruce con [ini, fin)? Devuelve la que choca. */
async function choque(sb: ReturnType<typeof supabaseAdmin>, negocioId: string, miembroId: string, ini: Date, fin: Date, ignorar?: string) {
  let q = sb.from('citas').select('id, cliente, inicio').eq('negocio_id', negocioId).eq('miembro_id', miembroId).in('estado', ['pendiente', 'confirmada']).lt('inicio', fin.toISOString()).gt('fin', ini.toISOString()).limit(1);
  if (ignorar) q = q.neq('id', ignorar);
  const { data } = await q;
  return data?.[0] ?? null;
}

/** Clientes que ya vinieron, para autocompletar al agendar desde el mostrador. */
panel.get('/p/clientes', async (c) => {
  const q = (c.req.query('q') ?? '').trim().replace(/[%,()]/g, '');
  if (q.length < 2) return c.json([]);
  const digitos = q.replace(/\D/g, '');
  let consulta = supabaseAdmin(c.env).from('citas').select('cliente, telefono, correo, inicio').eq('negocio_id', c.get('negocio').id).order('inicio', { ascending: false }).limit(60);
  consulta = digitos.length >= 3 ? consulta.ilike('telefono', `%${digitos}%`) : consulta.ilike('cliente', `%${q}%`);
  const { data } = await consulta;
  const vistos = new Map<string, { cliente: string; telefono: string | null; correo: string | null; ultima: string; visitas: number }>();
  for (const x of data ?? []) {
    const k = x.telefono || x.cliente.toLowerCase();
    const v = vistos.get(k);
    if (v) v.visitas++;
    else vistos.set(k, { cliente: x.cliente, telefono: x.telefono, correo: x.correo, ultima: x.inicio, visitas: 1 });
  }
  return c.json([...vistos.values()].slice(0, 6));
});

panel.post('/p/citas', async (c) => {
  const neg = c.get('negocio');
  const yo = c.get('miembro');
  const b = await c.req.json<{ miembro: string; servicio: string; inicio?: string; ahora?: boolean; forzar?: boolean; cliente: string; telefono?: string; correo?: string; notas?: string; avisar?: boolean }>();
  if (soloAdmin(yo.rol) && b.miembro !== yo.id) return c.json({ error: 'Solo puedes agendar en tu propia agenda' }, 403);
  const sb = supabaseAdmin(c.env);
  const { data: serv } = await sb.from('servicios').select('*').eq('id', b.servicio).eq('negocio_id', neg.id).maybeSingle();
  const { data: m } = await sb.from('miembros').select('id').eq('id', b.miembro).eq('negocio_id', neg.id).maybeSingle();
  if (!serv || !m) return c.json({ error: 'Elige servicio y profesional' }, 400);
  // "Atender ahora": cliente sin cita que llega al mostrador.
  const cliente = String(b.cliente ?? '').trim().slice(0, 80) || (b.ahora ? 'Cliente sin cita' : '');
  if (cliente.length < 2) return c.json({ error: 'Escribe el nombre del cliente' }, 400);
  const inicio = b.ahora ? new Date(Math.floor(Date.now() / 300000) * 300000) : new Date(b.inicio ?? '');
  if (Number.isNaN(inicio.getTime())) return c.json({ error: 'Elige la hora' }, 400);
  const fin = new Date(inicio.getTime() + serv.duracion * 60000);
  if (!b.forzar && !b.ahora) {
    const otra = await choque(sb, neg.id, m.id, inicio, fin);
    if (otra) return c.json({ error: `Se cruza con la cita de ${otra.cliente}`, choque: true }, 409);
  }
  const correo = String(b.correo ?? '').trim().toLowerCase() || null;
  if (correo && !correoValido(correo)) return c.json({ error: 'Revisa el correo' }, 400);
  const { data: cita, error } = await sb
    .from('citas')
    .insert({ negocio_id: neg.id, miembro_id: m.id, servicio_id: serv.id, servicio: serv.nombre, precio: serv.precio, inicio: inicio.toISOString(), fin: fin.toISOString(), cliente, telefono: normalizarTelefono(b.telefono ?? '') , correo, notas: b.notas?.slice(0, 300) || null, origen: 'negocio', estado: 'confirmada' })
    .select('*')
    .single();
  if (error || !cita) return c.json({ error: 'No se guardó' }, 500);
  if (b.avisar !== false && !b.ahora) c.executionCtx.waitUntil(notificar(c.env, sb, neg, cita as Cita, 'nueva').catch(console.error));
  return c.json(cita);
});

panel.put('/p/citas/:id', async (c) => {
  const neg = c.get('negocio');
  const yo = c.get('miembro');
  const sb = supabaseAdmin(c.env);
  const { data: cita } = await sb.from('citas').select('*').eq('id', c.req.param('id')).eq('negocio_id', neg.id).maybeSingle();
  if (!cita) return c.json({ error: 'No encontrada' }, 404);
  if (soloAdmin(yo.rol) && cita.miembro_id !== yo.id) return c.json({ error: 'No es de tu agenda' }, 403);
  const b = await c.req.json<{ estado?: Estado; metodo?: string; propina?: number; notas?: string; inicio?: string; miembro?: string; forzar?: boolean }>();
  const cambios: Record<string, unknown> = {};
  if (b.estado && ['pendiente', 'confirmada', 'atendida', 'cancelada', 'falta'].includes(b.estado)) cambios.estado = b.estado;
  if (typeof b.notas === 'string') cambios.notas = b.notas.slice(0, 300) || null;
  if (b.inicio) {
    const ini = new Date(b.inicio);
    if (Number.isNaN(ini.getTime())) return c.json({ error: 'Hora no válida' }, 400);
    cambios.inicio = ini.toISOString();
    cambios.fin = new Date(ini.getTime() + (Date.parse(cita.fin) - Date.parse(cita.inicio))).toISOString();
    cambios.recordatorio_en = null;
  }
  if (b.miembro && b.miembro !== cita.miembro_id) {
    if (soloAdmin(yo.rol)) return c.json({ error: 'Solo puedes mover citas dentro de tu agenda' }, 403);
    const { data: m } = await sb.from('miembros').select('id').eq('id', b.miembro).eq('negocio_id', neg.id).eq('activo', true).maybeSingle();
    if (!m) return c.json({ error: 'Profesional no válido' }, 400);
    cambios.miembro_id = m.id;
  }
  if ((cambios.inicio || cambios.miembro_id) && !b.forzar) {
    const ini = new Date(String(cambios.inicio ?? cita.inicio));
    const fin = new Date(String(cambios.fin ?? cita.fin));
    const otra = await choque(sb, neg.id, String(cambios.miembro_id ?? cita.miembro_id), ini, fin, cita.id);
    if (otra) return c.json({ error: `Se cruza con la cita de ${otra.cliente}`, choque: true }, 409);
  }
  const { data, error } = await sb.from('citas').update(cambios).eq('id', cita.id).select('*').single();
  if (error) return c.json({ error: 'No se guardó' }, 500);
  // Atendida: se registra el cobro en finanzas (una sola vez por cita).
  if (cambios.estado === 'atendida' && cita.estado !== 'atendida') {
    const monto = Number(cita.precio) + Math.max(Number(b.propina) || 0, 0);
    if (monto > 0)
      await sb.from('movimientos').insert({ negocio_id: neg.id, tipo: 'ingreso', concepto: `${cita.servicio} · ${cita.cliente}`, categoria: 'Servicios', monto, metodo: ['efectivo', 'tarjeta', 'transferencia', 'otro'].includes(String(b.metodo)) ? b.metodo : 'efectivo', fecha: diaEn(new Date(cita.inicio), neg.zona), cita_id: cita.id, miembro_id: cita.miembro_id });
  }
  if (cambios.estado === 'cancelada' && cita.estado !== 'cancelada') c.executionCtx.waitUntil(notificar(c.env, sb, neg, data as Cita, 'cancelada').catch(console.error));
  return c.json(data);
});

panel.post('/p/bloqueos', async (c) => {
  const yo = c.get('miembro');
  const b = await c.req.json<{ miembro: string | null; inicio: string; fin: string; motivo?: string }>();
  if (soloAdmin(yo.rol) && b.miembro !== yo.id) return c.json({ error: 'Solo puedes bloquear tu propio horario' }, 403);
  const ini = new Date(b.inicio);
  const fin = new Date(b.fin);
  if (Number.isNaN(ini.getTime()) || Number.isNaN(fin.getTime()) || fin <= ini) return c.json({ error: 'Revisa las horas' }, 400);
  const { data, error } = await supabaseAdmin(c.env).from('bloqueos').insert({ negocio_id: c.get('negocio').id, miembro_id: b.miembro || null, inicio: ini.toISOString(), fin: fin.toISOString(), motivo: b.motivo?.slice(0, 80) || null }).select('*').single();
  if (error) return c.json({ error: 'No se guardó' }, 500);
  return c.json(data);
});

panel.delete('/p/bloqueos/:id', async (c) => {
  const yo = c.get('miembro');
  let q = supabaseAdmin(c.env).from('bloqueos').delete().eq('id', c.req.param('id')).eq('negocio_id', c.get('negocio').id);
  if (soloAdmin(yo.rol)) q = q.eq('miembro_id', yo.id);
  await q;
  return c.json({ ok: true });
});

// ---------- Finanzas ----------
panel.get('/p/finanzas', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const neg = c.get('negocio');
  const mes = /^\d{4}-\d{2}$/.test(c.req.query('mes') ?? '') ? c.req.query('mes')! : diaEn(new Date(), neg.zona).slice(0, 7);
  const [a, m] = mes.split('-').map(Number);
  const fin = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`;
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('movimientos').select('*').eq('negocio_id', neg.id).gte('fecha', `${mes}-01`).lt('fecha', fin).order('fecha', { ascending: false }).order('creado_en', { ascending: false });
  const movs = (data ?? []).map((x) => ({ ...x, monto: Number(x.monto) }));
  if (c.req.query('formato') === 'csv') {
    const { data: equipo } = await sb.from('miembros').select('id, nombre').eq('negocio_id', neg.id);
    const nombre = new Map((equipo ?? []).map((e) => [e.id, e.nombre]));
    const csv = aCsv([['Fecha', 'Tipo', 'Concepto', 'Categoría', 'Método', 'Profesional', 'Monto'], ...movs.map((x) => [x.fecha, x.tipo, x.concepto, x.categoria, x.metodo, nombre.get(x.miembro_id) ?? '', x.tipo === 'gasto' ? -x.monto : x.monto])]);
    return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${neg.slug}-${mes}.csv"` } });
  }
  return c.json({ mes, movimientos: movs });
});

panel.post('/p/movimientos', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  const b = await c.req.json<{ tipo: string; concepto: string; categoria?: string; monto: number; metodo?: string; fecha?: string }>();
  const monto = Number(b.monto);
  if (!['ingreso', 'gasto'].includes(b.tipo) || !(monto > 0) || String(b.concepto ?? '').trim().length < 2) return c.json({ error: 'Escribe concepto y monto' }, 400);
  const { data, error } = await supabaseAdmin(c.env)
    .from('movimientos')
    .insert({ negocio_id: c.get('negocio').id, tipo: b.tipo, concepto: b.concepto.trim().slice(0, 120), categoria: b.categoria?.trim().slice(0, 40) || 'General', monto, metodo: ['efectivo', 'tarjeta', 'transferencia', 'otro'].includes(String(b.metodo)) ? b.metodo : 'efectivo', fecha: /^\d{4}-\d{2}-\d{2}$/.test(b.fecha ?? '') ? b.fecha : diaEn(new Date(), c.get('negocio').zona) })
    .select('*')
    .single();
  if (error) return c.json({ error: 'No se guardó' }, 500);
  return c.json(data);
});

panel.delete('/p/movimientos/:id', async (c) => {
  if (soloAdmin(c.get('miembro').rol)) return c.json(NO, 403);
  await supabaseAdmin(c.env).from('movimientos').delete().eq('id', c.req.param('id')).eq('negocio_id', c.get('negocio').id);
  return c.json({ ok: true });
});

// ---------- Bandeja de avisos ----------
panel.get('/p/avisos', async (c) => {
  const yo = c.get('miembro');
  let q = supabaseAdmin(c.env).from('avisos').select('*').eq('negocio_id', c.get('negocio').id).order('creado_en', { ascending: false }).limit(60);
  if (soloAdmin(yo.rol)) q = q.in('para', [yo.nombre]);
  const { data } = await q;
  return c.json(data ?? []);
});
