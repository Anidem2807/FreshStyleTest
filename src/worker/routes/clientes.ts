import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { supabaseAdmin } from '../lib/supabase';
import { correoValido } from '../../shared/agenda';
import { aCsv } from '../../shared/csv';
import { normalizarTelefono } from '../../shared/telefono';

// Directorio de clientes de la barbería: lista buscable con visitas, faltas y gasto; alta y exportación.
// La ficha, notas, lealtad y marca de anticipo viven en /agenda/clientes/:id (agenda.ts).
export const clientes = new Hono<AppEnv>();
const panel = requiere('barbero');

export interface ClienteLista {
  id: string; nombre: string; telefono: string; email: string | null; anticipo: string | null; sin_correos: boolean; creado: string;
  visitas: number; faltas: number; gastado: number; ultima: string | null; proxima: string | null;
}

async function paginas<T>(consulta: (a: number, z: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const filas: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await consulta(i, i + 999);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if (!data || data.length < 1000 || filas.length >= 50000) return filas;
  }
}

export async function listaClientes(sb: SupabaseClient): Promise<ClienteLista[]> {
  type Cl = { id: string; nombre: string; telefono: string; email: string | null; anticipo?: string | null; sin_correos: boolean; creado: string };
  type Ci = { id: string; cliente_id: string; inicio: string; estado: string; precio: number; cancelada_por: string | null };
  const [cls, cis, venc] = await Promise.all([
    paginas<Cl>((a, z) => sb.from('clientes').select('*').order('nombre').range(a, z)),
    paginas<Ci>((a, z) => sb.from('citas').select('id, cliente_id, inicio, estado, precio, cancelada_por').order('inicio').range(a, z)),
    sb.from('pagos').select('cita_id').eq('estado', 'vencido').then((r) => new Set((r.data ?? []).map((x) => x.cita_id as string)), () => new Set<string>()),
  ]);
  const ahora = Date.now();
  const por = new Map<string, Ci[]>();
  for (const c of cis) (por.get(c.cliente_id) ?? por.set(c.cliente_id, []).get(c.cliente_id)!).push(c);
  return cls.map((cl) => {
    const l = por.get(cl.id) ?? [];
    const atendidas = l.filter((x) => x.estado === 'completada' || (x.estado === 'confirmada' && Date.parse(x.inicio) < ahora));
    const futuras = l.filter((x) => ['pendiente', 'confirmada'].includes(x.estado) && Date.parse(x.inicio) >= ahora);
    return {
      id: cl.id, nombre: cl.nombre, telefono: cl.telefono, email: cl.email, anticipo: cl.anticipo ?? null, sin_correos: cl.sin_correos, creado: cl.creado,
      visitas: atendidas.length,
      faltas: l.filter((x) => x.estado === 'no_asistio' || (x.estado === 'cancelada' && x.cancelada_por === 'cliente' && !venc.has(x.id))).length,
      gastado: Math.round(atendidas.reduce((n, x) => n + Number(x.precio), 0) * 100) / 100,
      ultima: atendidas.at(-1)?.inicio ?? null,
      proxima: futuras[0]?.inicio ?? null,
    };
  });
}

clientes.get('/agenda/clientes', panel, async (c) => {
  try {
    return c.json({ clientes: await listaClientes(supabaseAdmin(c.env)) });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});

clientes.get('/agenda/clientes/exportar', panel, async (c) => {
  const sb = supabaseAdmin(c.env);
  let lista: ClienteLista[];
  try {
    lista = await listaClientes(sb);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
  const dia = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: c.env.ZONA_HORARIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)) : '');
  const ANT: Record<string, string> = { siempre: 'Siempre', nunca: 'Nunca' };
  const filas = [
    ['Nombre', 'Teléfono', 'Correo', 'Visitas', 'Faltas', 'Gastado', 'Última visita', 'Próxima cita', 'Anticipo', 'Sin correos', 'Cliente desde'],
    ...lista.map((x) => [x.nombre, x.telefono, x.email ?? '', x.visitas, x.faltas, x.gastado, dia(x.ultima), dia(x.proxima), x.anticipo ? ANT[x.anticipo] : 'Según reglas', x.sin_correos ? 'Sí' : '', dia(x.creado)]),
  ];
  await anotar(sb, c.get('perfil'), 'clientes.exportar', { filas: lista.length });
  return new Response(aCsv(filas), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="somosstyle-clientes.csv"', 'Cache-Control': 'no-store' },
  });
});

/** Valida nombre, teléfono y correo de un alta o edición. Devuelve el cambio o un error. */
export function datosCliente(b: { nombre?: unknown; telefono?: unknown; email?: unknown }, parcial: boolean) {
  const cambio: Record<string, unknown> = {};
  if (b.nombre !== undefined || !parcial) {
    const nombre = String(b.nombre ?? '').trim().replace(/\s+/g, ' ');
    if (nombre.length < 2 || nombre.length > 80) return { error: 'Escribe el nombre del cliente' };
    cambio.nombre = nombre;
  }
  if (b.telefono !== undefined || !parcial) {
    const tel = normalizarTelefono(String(b.telefono ?? ''));
    if (!tel) return { error: 'El teléfono debe tener 10 dígitos' };
    cambio.telefono = tel;
  }
  if (b.email !== undefined) {
    const email = String(b.email ?? '').trim().toLowerCase();
    if (email && !correoValido(email)) return { error: 'Ese correo no parece válido' };
    cambio.email = email || null;
  }
  return { cambio };
}

clientes.post('/agenda/clientes', panel, async (c) => {
  const b = await c.req.json<{ nombre?: string; telefono?: string; email?: string; notas?: string }>().catch(() => ({}) as Record<string, string>);
  const r = datosCliente(b, false);
  if ('error' in r) return c.json({ error: r.error }, 400);
  const sb = supabaseAdmin(c.env);
  const { data, error } = await sb.from('clientes')
    .insert({ ...r.cambio, notas: String(b.notas ?? '').trim().slice(0, 1000) }).select('id').single();
  if (error) return c.json({ error: error.code === '23505' ? 'Ya hay un cliente con ese teléfono' : error.message }, error.code === '23505' ? 409 : 500);
  await anotar(sb, c.get('perfil'), 'clientes.alta', { id: data.id });
  return c.json({ id: data.id }, 201);
});

/**
 * Busca al cliente por teléfono o lo crea. Desde la reserva pública (sobrescribir = false) no se cambian
 * el nombre ni el correo de un cliente que ya existe: si no, cualquiera que sepa su teléfono podría poner su
 * propio correo y recibir los recordatorios (con el enlace para cancelar) de las citas de esa persona.
 * Solo se llena el correo si el cliente aún no tenía. El barbero sí puede corregir datos desde el panel.
 */
export async function guardarCliente(sb: SupabaseClient, d: { telefono: string; nombre: string; email: string | null }, sobrescribir: boolean): Promise<{ id: string }> {
  const ahora = new Date().toISOString();
  const { data: existe, error: e0 } = await sb.from('clientes').select('id, email').eq('telefono', d.telefono).maybeSingle();
  if (e0) throw new Error(e0.message);
  if (existe) {
    const cambio = sobrescribir ? { nombre: d.nombre, ...(d.email ? { email: d.email } : {}) } : !existe.email && d.email ? { email: d.email } : null;
    if (cambio) {
      const { error } = await sb.from('clientes').update({ ...cambio, actualizado: ahora }).eq('id', existe.id);
      if (error) throw new Error(error.message);
    }
    return { id: existe.id };
  }
  const { data, error } = await sb.from('clientes').insert({ telefono: d.telefono, nombre: d.nombre, email: d.email, actualizado: ahora }).select('id').single();
  if (error?.code === '23505') return guardarCliente(sb, d, false); // lo creó otra reserva al mismo tiempo
  if (error) throw new Error(error.message);
  return data;
}
