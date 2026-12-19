import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv } from '../env';
import { conPermiso, requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { supabaseAdmin } from '../lib/supabase';

// Inventario en ml: existencias, entradas (compras), conteo cíclico y alerta de existencia baja.
// Contar lo puede hacer el administrador o quien tenga el permiso extra 'inventario'.
export const inventario = new Hono<AppEnv>();
const contar = [requiere(), conPermiso('inventario')] as const;

async function minimo(sb: SupabaseClient) {
  const { data } = await sb.from('ajustes').select('valor').eq('clave', 'existencia_minima_ml').maybeSingle();
  const n = Number(data?.valor);
  return Number.isFinite(n) && n >= 0 ? n : 60;
}

/** Perfumes con inventario controlado que ya están en o por debajo del mínimo. */
export async function porAgotarse(sb: SupabaseClient) {
  const [m, { data }] = await Promise.all([minimo(sb), sb.from('existencias').select('perfume_id, ml, perfumes!inner(activo)').eq('perfumes.activo', true)]);
  return (data ?? []).filter((r) => Number(r.ml) <= m).length;
}

inventario.get('/inventario', ...contar, async (c) => {
  const sb = supabaseAdmin(c.env);
  const [p, e, k, m, u] = await Promise.all([
    sb.from('perfumes').select('id, codigo, nombre, imagen').eq('activo', true).order('codigo'),
    sb.from('existencias').select('perfume_id, ml'),
    sb.from('conteos_inventario').select('id, perfume_id, esperado_ml, contado_ml, diferencia_ml, motivo, usuario_nombre, creado').order('creado', { ascending: false }).limit(60),
    minimo(sb),
    // Último conteo por perfume, para el conteo cíclico (lo más viejo se cuenta primero).
    sb.from('conteos_inventario').select('perfume_id, creado').order('creado', { ascending: false }).limit(5000),
  ]);
  const error = p.error || e.error || k.error || u.error;
  if (error) return c.json({ error: error.message }, 500);
  const ml = new Map((e.data ?? []).map((r) => [r.perfume_id, Number(r.ml)]));
  const ultimo = new Map<string, string>();
  for (const r of u.data ?? []) if (!ultimo.has(r.perfume_id)) ultimo.set(r.perfume_id, r.creado);
  return c.json({
    minimo: m,
    perfumes: (p.data ?? []).map((x) => ({ ...x, ml: ml.get(x.id) ?? null, contado: ultimo.get(x.id) ?? null })),
    conteos: (k.data ?? []).map((x) => ({ ...x, esperado_ml: x.esperado_ml === null ? null : Number(x.esperado_ml), contado_ml: Number(x.contado_ml), diferencia_ml: Number(x.diferencia_ml) })),
  });
});

inventario.get('/inventario/alertas', ...contar, async (c) => c.json({ porAgotarse: await porAgotarse(supabaseAdmin(c.env)) }));

// Conteo físico: lo contado manda; la diferencia queda como ajuste con motivo y quién contó.
inventario.post('/inventario/conteos', ...contar, async (c) => {
  const b = await c.req.json<{ perfume_id?: string; contado_ml?: number; motivo?: string }>().catch(() => ({}) as Record<string, never>);
  const contado = Number(b.contado_ml);
  if (!b.perfume_id || !(contado >= 0 && contado < 1e6)) return c.json({ error: 'Escribe cuántos ml contaste' }, 400);
  const motivo = String(b.motivo ?? '').trim().slice(0, 120);
  const sb = supabaseAdmin(c.env);
  const yo = c.get('perfil');
  const { data, error } = await sb.rpc('registrar_conteo', { p_perfume: b.perfume_id, p_contado: contado, p_motivo: motivo, p_usuario: yo.id });
  if (error) return c.json({ error: error.message }, error.message.includes('No existe') ? 404 : 500);
  const fila = data as { diferencia_ml: number; esperado_ml: number | null };
  await anotar(sb, yo, 'inventario.conteo', { perfume_id: b.perfume_id, esperado_ml: fila.esperado_ml, contado_ml: contado, diferencia_ml: Number(fila.diferencia_ml), motivo });
  return c.json(fila, 201);
});

// Entrada de mercancía (compra de perfume a granel). Solo el administrador.
inventario.post('/inventario/entradas', requiere('admin'), async (c) => {
  const b = await c.req.json<{ perfume_id?: string; ml?: number; nota?: string }>().catch(() => ({}) as Record<string, never>);
  const ml = Number(b.ml);
  if (!b.perfume_id || !(ml > 0 && ml < 1e6)) return c.json({ error: 'Escribe cuántos ml entraron' }, 400);
  const sb = supabaseAdmin(c.env);
  const yo = c.get('perfil');
  const nota = String(b.nota ?? '').trim().slice(0, 120);
  const { error } = await sb.from('movimientos_inventario').insert({ perfume_id: b.perfume_id, ml, tipo: 'compra', nota, usuario_id: yo.id });
  if (error) return c.json({ error: error.code === '23503' ? 'No existe ese perfume' : error.message }, error.code === '23503' ? 404 : 500);
  await anotar(sb, yo, 'inventario.entrada', { perfume_id: b.perfume_id, ml, nota });
  return c.json({ ok: true }, 201);
});

inventario.put('/inventario/minimo', requiere('admin'), async (c) => {
  const { ml } = await c.req.json<{ ml?: number }>().catch(() => ({ ml: undefined }));
  const n = Number(ml);
  if (!(n >= 0 && n <= 5000)) return c.json({ error: 'El mínimo va de 0 a 5000 ml' }, 400);
  const sb = supabaseAdmin(c.env);
  const { error } = await sb.from('ajustes').upsert({ clave: 'existencia_minima_ml', valor: n, actualizado: new Date().toISOString() });
  if (error) return c.json({ error: error.message }, 500);
  await anotar(sb, c.get('perfil'), 'inventario.minimo', { ml: n });
  return c.json({ ok: true });
});
