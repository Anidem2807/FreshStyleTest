import type { Env } from '../env';
import { supabaseAdmin } from './supabase';
import { diaEn } from '../../shared/fechas';

// Respaldo diario a Cloudflare R2 (bucket ligado como RESPALDOS). Ver docs/RESPALDOS.md.
//   tablas/AAAA-MM-DD.json.gz  todas las tablas + la lista de cuentas del equipo, comprimido; se guardan DIAS_TABLAS días
//   fotos/<bucket>/<archivo>   copia de las fotos de Storage (perfumes y portafolio); se copian solo las nuevas y no se borran
export const DIAS_TABLAS = 30;
export const BUCKETS_FOTOS = ['perfumes', 'portafolio'];
// El plan gratis de Workers permite 50 peticiones externas por ejecución: las fotos que no quepan se copian al día siguiente.
export const FOTOS_POR_DIA = 25;

export async function respaldar(env: Env, ahora = new Date()) {
  if (!env.RESPALDOS) return { ok: false, motivo: 'sin bucket RESPALDOS' };
  const r2 = env.RESPALDOS;
  const sb = supabaseAdmin(env);
  const dia = diaEn(ahora, env.ZONA_HORARIA);

  // 1) Tablas: una sola llamada a la función respaldo_tablas() (migración 20261219010000_respaldo.sql).
  const { data: tablas, error } = await sb.rpc('respaldo_tablas');
  if (error) throw new Error(`respaldo_tablas: ${error.message}`);

  // 2) Cuentas del equipo (auth.users). Supabase no entrega contraseñas: al restaurar, cada quien la vuelve a poner.
  const { data: cuentas, error: e2 } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (e2) throw new Error(`usuarios: ${e2.message}`);
  const usuarios = cuentas.users.map((u) => ({
    id: u.id, email: u.email, phone: u.phone, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at,
    user_metadata: u.user_metadata, app_metadata: u.app_metadata,
  }));

  const contenido = JSON.stringify({ version: 1, creado: ahora.toISOString(), tablas, usuarios });
  const gz = await new Response(new Blob([contenido]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  await r2.put(`tablas/${dia}.json.gz`, gz, {
    httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' },
    customMetadata: { filas: String(Object.values(tablas as Record<string, unknown[]>).reduce((n, f) => n + f.length, 0)) },
  });

  // 3) Borra respaldos de tablas con más de DIAS_TABLAS días.
  const limite = diaEn(new Date(ahora.getTime() - DIAS_TABLAS * 864e5), env.ZONA_HORARIA);
  const viejos: string[] = [];
  let cursor: string | undefined;
  do {
    const l = await r2.list({ prefix: 'tablas/', cursor });
    for (const o of l.objects) if (o.key.slice(7, 17) < limite) viejos.push(o.key);
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  if (viejos.length) await r2.delete(viejos);

  // 4) Fotos nuevas de Storage (los nombres no se repiten: cada foto nueva lleva un nombre único).
  let copiadas = 0, pendientes = 0;
  for (const bucket of BUCKETS_FOTOS) {
    const ya = new Set<string>();
    let c: string | undefined;
    do {
      const l = await r2.list({ prefix: `fotos/${bucket}/`, cursor: c });
      for (const o of l.objects) ya.add(o.key);
      c = l.truncated ? l.cursor : undefined;
    } while (c);
    for (let desde = 0; ; desde += 1000) {
      const { data: archivos, error: e3 } = await sb.storage.from(bucket).list('', { limit: 1000, offset: desde });
      if (e3) throw new Error(`storage ${bucket}: ${e3.message}`);
      for (const a of archivos ?? []) {
        if (!a.id) continue; // carpeta
        const clave = `fotos/${bucket}/${a.name}`;
        if (ya.has(clave)) continue;
        if (copiadas >= FOTOS_POR_DIA) { pendientes++; continue; }
        const { data: blob, error: e4 } = await sb.storage.from(bucket).download(a.name);
        if (e4 || !blob) throw new Error(`foto ${clave}: ${e4?.message ?? 'vacía'}`);
        await r2.put(clave, await blob.arrayBuffer(), { httpMetadata: { contentType: blob.type || 'application/octet-stream' } });
        copiadas++;
      }
      if (!archivos || archivos.length < 1000) break;
    }
  }

  return { ok: true, dia, tablas: Object.keys(tablas as object).length, usuarios: usuarios.length, borrados: viejos.length, fotos: copiadas, fotosPendientes: pendientes };
}
