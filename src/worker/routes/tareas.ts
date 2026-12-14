import type { Env } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { notificar } from '../lib/avisos';
import { limpiarDemos } from './registro';
import type { Cita, Negocio } from '../../shared/tipos';

/** Recordatorios: citas que empiezan dentro de las horas que eligió cada negocio y aún no se recordaron. */
export async function recordatorios(env: Env) {
  const sb = supabaseAdmin(env);
  const ahora = Date.now();
  const { data } = await sb
    .from('citas')
    .select('*, negocio:negocios(*)')
    .in('estado', ['pendiente'])
    .is('recordatorio_en', null)
    .gt('inicio', new Date(ahora).toISOString())
    .lt('inicio', new Date(ahora + 48 * 3600e3).toISOString())
    .limit(200);
  let n = 0;
  for (const fila of data ?? []) {
    const { negocio, ...cita } = fila as Cita & { negocio: Negocio };
    const horas = negocio.avisos_cliente?.recordatorio_horas ?? 0;
    if (!horas || Date.parse(cita.inicio) - ahora > horas * 3600e3) continue;
    // Se marca antes de enviar para no mandar dos veces si el cron se empalma.
    const { data: marcada } = await sb.from('citas').update({ recordatorio_en: new Date().toISOString() }).eq('id', cita.id).is('recordatorio_en', null).select('id');
    if (!marcada?.length) continue;
    await notificar(env, sb, negocio, cita as Cita, 'recordatorio', { equipo: false }).catch(console.error);
    n++;
  }
  return n;
}

const TABLAS = ['negocios', 'miembros', 'servicios', 'miembro_servicios', 'citas', 'bloqueos', 'movimientos'];

/** Respaldo diario a R2 (si el Worker tiene el bucket RESPALDOS). Un JSON por tabla y día; se guardan 30 días. */
export async function respaldar(env: Env) {
  if (!env.RESPALDOS) return 'sin bucket';
  const sb = supabaseAdmin(env);
  const dia = new Date().toISOString().slice(0, 10);
  for (const t of TABLAS) {
    const filas: unknown[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await sb.from(t).select('*').range(desde, desde + 999);
      if (error) throw error;
      filas.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    await env.RESPALDOS.put(`respaldos/${dia}/${t}.json`, JSON.stringify(filas), { httpMetadata: { contentType: 'application/json' } });
  }
  const viejo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const lista = await env.RESPALDOS.list({ prefix: 'respaldos/' });
  const borrar = lista.objects.filter((o) => o.key.slice(10, 20) < viejo).map((o) => o.key);
  if (borrar.length) await env.RESPALDOS.delete(borrar);
  return `ok ${dia}`;
}

export async function tareas(env: Env, cron: string) {
  const r: Record<string, unknown> = {};
  if (cron === '0 9 * * *') r.respaldo = await respaldar(env).catch((e) => `error ${e}`);
  r.recordatorios = await recordatorios(env).catch((e) => `error ${e}`);
  r.demosBorradas = await limpiarDemos(env).catch((e) => `error ${e}`);
  return r;
}
