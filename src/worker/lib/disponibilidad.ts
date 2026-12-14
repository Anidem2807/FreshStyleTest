import type { SupabaseClient } from '@supabase/supabase-js';
import { horariosLibres, sumarDias, type Rango } from '../../shared/agenda';
import { inicioDelDia } from '../../shared/fechas';
import type { Horario, Miembro, Negocio } from '../../shared/tipos';

export const ANTICIPACION = 30; // minutos mínimos para reservar en línea
export const DIAS_VISIBLES = 45; // hasta cuándo se puede reservar

export function horarioDe(neg: Pick<Negocio, 'horario'>, m: Pick<Miembro, 'horario'>, dia: string) {
  const h: Horario = m.horario ?? neg.horario;
  const ds = String(new Date(`${dia}T12:00:00Z`).getUTCDay()) as keyof Horario;
  return h?.[ds] ?? null;
}

/**
 * Horarios libres por día y por miembro para un servicio de `duracion` minutos.
 * Lee citas y bloqueos del rango una sola vez. Resultado: { 'YYYY-MM-DD': { miembroId: [ISO…] } }.
 */
export async function libres(
  sb: SupabaseClient,
  neg: Pick<Negocio, 'id' | 'zona' | 'horario'> & { paso_reserva?: number },
  miembros: Pick<Miembro, 'id' | 'horario'>[],
  desde: string,
  dias: number,
  duracion: number,
  anticipacion = ANTICIPACION,
  ignorarCita?: string,
) {
  const ids = miembros.map((m) => m.id);
  const ini = inicioDelDia(desde, neg.zona);
  const fin = inicioDelDia(sumarDias(desde, dias), neg.zona);
  let qc = sb.from('citas').select('id, miembro_id, inicio, fin').eq('negocio_id', neg.id).in('miembro_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).neq('estado', 'cancelada').lt('inicio', fin).gt('fin', ini);
  if (ignorarCita) qc = qc.neq('id', ignorarCita);
  const [{ data: citas }, { data: bloqueos }] = await Promise.all([
    qc,
    sb.from('bloqueos').select('miembro_id, inicio, fin').eq('negocio_id', neg.id).lt('inicio', fin).gt('fin', ini),
  ]);
  const ocupado = new Map<string, Rango[]>(ids.map((id) => [id, []]));
  for (const c of citas ?? []) ocupado.get(c.miembro_id)?.push(c);
  for (const b of bloqueos ?? []) {
    if (b.miembro_id) ocupado.get(b.miembro_id)?.push(b);
    else for (const l of ocupado.values()) l.push(b);
  }
  const r: Record<string, Record<string, string[]>> = {};
  for (let i = 0; i < dias; i++) {
    const dia = sumarDias(desde, i);
    r[dia] = {};
    for (const m of miembros)
      r[dia][m.id] = horariosLibres({ dia, zona: neg.zona, horario: horarioDe(neg, m, dia), ocupados: ocupado.get(m.id), duracion, anticipacion, paso: neg.paso_reserva ?? 15 });
  }
  return r;
}
