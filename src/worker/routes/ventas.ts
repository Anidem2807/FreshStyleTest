import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { anotar } from '../lib/bitacora';
import { diaEn, inicioDelDia } from '../../shared/fechas';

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
  if (error) return c.json({ error: error.message }, 500);
  return c.json({ resultados: data as { folio: string; ok: boolean; error: string | null }[] });
});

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
  if (error) return c.json({ error: error.message }, 500);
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
  if (error) return c.json({ error: error.message }, 500);
  await anotar(sb, yo, 'venta.cancelar', { folio: v.folio, total: Number(v.total), vendedor: v.vendedor_nombre });
  return c.json({ ok: true });
});
