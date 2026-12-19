import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { anotar } from '../lib/bitacora';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { descuentoRelleno, precioEn, type Presentacion, type TablaPrecios } from '../../shared/precios';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Perfil } from '../../shared/tipos';

// Ventas de perfumería. El teléfono manda lotes (también los que guardó sin señal); repetir es seguro.
export const ventas = new Hono<AppEnv>();

ventas.post('/ventas', requiere('vendedor'), async (c) => {
  const body = await c.req.json<{ ventas?: unknown[] }>().catch(() => ({ ventas: undefined }));
  if (!Array.isArray(body.ventas) || !body.ventas.length) return c.json({ error: 'No hay ventas para registrar' }, 400);
  if (body.ventas.length > 200) return c.json({ error: 'Máximo 200 ventas por envío' }, 400);
  const { data, error } = await supabaseAdmin(c.env).rpc('registrar_ventas', {
    p_ventas: body.ventas,
    p_vendedor: c.get('perfil').id,
  });
  if (error) {
    console.error('registrar_ventas', error.message);
    return c.json({ error: 'No se pudieron registrar las ventas. Intenta de nuevo.' }, 500);
  }
  const resultados = data as { folio: string; ok: boolean; error: string | null }[];
  // El precio y la fecha los pone el teléfono (funciona sin señal). Lo que no cuadra con el catálogo
  // no se bloquea: queda en la bitácora para que el administrador lo vea en Supervisión.
  const guardadas = new Set(resultados.filter((r) => r.ok).map((r) => r.folio));
  await revisarVentas(supabaseAdmin(c.env), c.get('perfil'), (body.ventas as VentaRecibida[]).filter((v) => guardadas.has(v?.folio))).catch((e) =>
    console.error('revisar ventas', (e as Error).message),
  );
  return c.json({ resultados });
});

interface VentaRecibida {
  folio: string; fecha?: string; descuento?: number;
  items?: { perfume_id?: string | null; nombre?: string; ml?: number; rellenado?: boolean; cantidad?: number; precio_unitario?: number; descuento_relleno?: number }[];
}

/** Compara cada venta con el catálogo vigente y anota en la bitácora las que tienen precio menor o fecha rara. */
export async function revisarVentas(sb: SupabaseClient, quien: Pick<Perfil, 'id' | 'nombre'>, ventas: VentaRecibida[], ahora = Date.now()) {
  if (!ventas.length) return;
  const ids = [...new Set(ventas.flatMap((v) => (v.items ?? []).map((i) => i.perfume_id).filter((x): x is string => !!x)))];
  const [perfumes, propios, presentaciones, tabla] = await Promise.all([
    ids.length ? sb.from('perfumes').select('id, precio_base').in('id', ids) : Promise.resolve({ data: [] as { id: string; precio_base: number }[] }),
    ids.length ? sb.from('precios_perfume').select('perfume_id, ml, precio').in('perfume_id', ids) : Promise.resolve({ data: [] as { perfume_id: string; ml: number; precio: number }[] }),
    sb.from('presentaciones').select('ml, descuento_relleno'),
    sb.from('tabla_precios').select('precio_base, ml, precio'),
  ]);
  const base = new Map((perfumes.data ?? []).map((p) => [p.id, Number(p.precio_base)]));
  const precios = new Map<string, Record<number, number>>();
  for (const r of propios.data ?? []) (precios.get(r.perfume_id) ?? precios.set(r.perfume_id, {}).get(r.perfume_id)!)[r.ml] = Number(r.precio);
  const pres: Presentacion[] = (presentaciones.data ?? []).map((p) => ({ ml: p.ml, descuentoRelleno: Number(p.descuento_relleno) }));
  const tablaPrecios: TablaPrecios = {};
  for (const r of tabla.data ?? []) (tablaPrecios[Number(r.precio_base)] ??= {})[r.ml] = Number(r.precio);

  for (const v of ventas) {
    const motivos: string[] = [];
    const fecha = Date.parse(v.fecha ?? '');
    if (!Number.isFinite(fecha) || fecha > ahora + 10 * 60e3) motivos.push('fecha en el futuro');
    else if (ahora - fecha > 3 * 864e5) motivos.push('fecha de hace más de 3 días');
    for (const i of v.items ?? []) {
      if (!i.perfume_id || !base.has(i.perfume_id) || !i.ml) continue;
      const lista = precioEn({ precioBase: base.get(i.perfume_id)!, precios: precios.get(i.perfume_id) }, Number(i.ml), tablaPrecios);
      if (Number(i.precio_unitario) + 0.01 < lista) motivos.push(`${i.nombre ?? i.perfume_id} ${i.ml} ml a $${Number(i.precio_unitario)} (catálogo $${lista})`);
      const maxRelleno = i.rellenado ? descuentoRelleno(Number(i.ml), pres) : 0;
      if (Number(i.descuento_relleno ?? 0) > maxRelleno + 0.01) motivos.push(`${i.nombre ?? i.perfume_id}: descuento de relleno $${Number(i.descuento_relleno)} (máximo $${maxRelleno})`);
    }
    if (motivos.length) await anotar(sb, quien, 'venta.revisar', { folio: v.folio, motivos });
  }
}

// Ventas de un día (hora de México). El vendedor ve las suyas; el administrador, todas.
ventas.get('/ventas', requiere('vendedor'), async (c) => {
  const yo = c.get('perfil');
  const dia = c.req.query('dia') || diaEn(new Date(), c.env.ZONA_HORARIA);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return c.json({ error: 'Fecha inválida' }, 400);
  const desde = inicioDelDia(dia, c.env.ZONA_HORARIA);
  const hasta = new Date(Date.parse(desde) + 864e5).toISOString();
  let q = supabaseAdmin(c.env)
    .from('ventas')
    .select('folio, fecha, vendedor_nombre, punto_venta, productos, rellenos, descuento, total, metodo, recibido, cambio, notas, estado, venta_items(perfume_id, nombre, ml, rellenado, cantidad, precio_unitario, descuento_relleno, importe)')
    .gte('fecha', desde)
    .lt('fecha', hasta)
    .order('fecha', { ascending: false });
  if (yo.rol !== 'admin') q = q.eq('vendedor_id', yo.id);
  const { data, error } = await q;
  if (error) return fallo(c, error);
  return c.json(data);
});

// Cancelar: el vendedor solo las suyas del mismo día; el administrador cualquiera.
ventas.post('/ventas/:folio/cancelar', requiere('vendedor'), async (c) => {
  const yo = c.get('perfil');
  const sb = supabaseAdmin(c.env);
  const { data: v } = await sb.from('ventas').select('id, folio, vendedor_id, vendedor_nombre, fecha, estado, total').eq('folio', c.req.param('folio')).maybeSingle();
  if (!v) return c.json({ error: 'No encontré esa venta' }, 404);
  if (v.estado === 'cancelada') return c.json({ ok: true });
  if (yo.rol !== 'admin') {
    const hoy = Date.parse(inicioDelDia(diaEn(new Date(), c.env.ZONA_HORARIA), c.env.ZONA_HORARIA));
    if (v.vendedor_id !== yo.id || Date.parse(v.fecha) < hoy) return c.json({ error: 'Solo puedes cancelar tus ventas de hoy' }, 403);
  }
  const { error } = await sb.from('ventas').update({ estado: 'cancelada', cancelada_en: new Date().toISOString(), cancelada_por: yo.id }).eq('id', v.id);
  if (error) return fallo(c, error);
  await anotar(sb, yo, 'venta.cancelar', { folio: v.folio, total: Number(v.total), vendedor: v.vendedor_nombre });
  return c.json({ ok: true });
});
