import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { anotar } from '../lib/bitacora';
import { ML_BASE, precioEn, type TablaPrecios } from '../../shared/precios';

// Administración del catálogo de perfumes (solo administrador). Nunca se borra: se desactiva, por el historial.
export const catalogoAdmin = new Hono<AppEnv>();
const admin = requiere('admin');
const GENEROS = ['Hombre', 'Mujer', 'Unisex'];
export const FAMILIAS = ['Dulce', 'Fresco', 'Amaderado', 'Floral', 'Nocturno', 'Cítrico', 'Oriental', 'Frutal'];

export const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'perfume';

interface Entrada { codigo?: number; nombre?: string; genero?: string; familias?: string[]; descripcion?: string; mas_vendido?: boolean; activo?: boolean; precios?: Record<string, number> }

function validar(b: Entrada, nuevo: boolean): { error: string } | { campos: Record<string, unknown>; precios?: Record<number, number> } {
  const campos: Record<string, unknown> = {};
  if (b.nombre !== undefined || nuevo) {
    const n = String(b.nombre ?? '').trim().replace(/\s+/g, ' ');
    if (n.length < 2) return { error: 'Escribe el nombre del perfume' };
    campos.nombre = n.slice(0, 100);
  }
  if (b.genero !== undefined || nuevo) {
    if (!GENEROS.includes(String(b.genero))) return { error: 'Elige Hombre, Mujer o Unisex' };
    campos.genero = b.genero;
  }
  if (b.familias !== undefined) {
    if (!Array.isArray(b.familias)) return { error: 'Familias inválidas' };
    campos.familias = [...new Set(b.familias.map((f) => String(f).trim()).filter(Boolean))].slice(0, 6);
  }
  if (b.codigo !== undefined && !nuevo) {
    const n = Number(b.codigo);
    if (!Number.isInteger(n) || n < 1 || n > 99999) return { error: 'El número debe ser entero y positivo' };
    campos.codigo = n;
  }
  if (b.descripcion !== undefined) campos.descripcion = String(b.descripcion).trim().slice(0, 600);
  if (b.mas_vendido !== undefined) campos.mas_vendido = !!b.mas_vendido;
  if (b.activo !== undefined) campos.activo = !!b.activo;
  let precios: Record<number, number> | undefined;
  if (b.precios !== undefined || nuevo) {
    precios = {};
    for (const [ml, v] of Object.entries(b.precios ?? {})) {
      const n = Number(v);
      if (!(n >= 0 && n < 100000)) return { error: `Revisa el precio de ${ml} ml` };
      precios[Number(ml)] = n;
    }
    if (!(precios[ML_BASE] > 0)) return { error: `Escribe el precio de ${ML_BASE} ml` };
    campos.precio_base = precios[ML_BASE];
  }
  return { campos, precios };
}

/** Guarda solo los precios que no salen solos de la tabla general (así un cambio de tabla los sigue moviendo). */
async function guardarPrecios(sb: ReturnType<typeof supabaseAdmin>, id: string, precios: Record<number, number>) {
  const { data: t } = await sb.from('tabla_precios').select('precio_base, ml, precio');
  const tabla: TablaPrecios = {};
  for (const r of t ?? []) (tabla[Number(r.precio_base)] ??= {})[r.ml] = Number(r.precio);
  const base = precios[ML_BASE];
  const propios = Object.entries(precios)
    .map(([ml, precio]) => ({ perfume_id: id, ml: Number(ml), precio }))
    .filter((r) => r.ml !== ML_BASE && r.precio !== precioEn({ precioBase: base, precios: {} }, r.ml, tabla));
  const { error: e1 } = await sb.from('precios_perfume').delete().eq('perfume_id', id);
  if (e1) throw new Error(e1.message);
  if (propios.length) {
    const { error } = await sb.from('precios_perfume').insert(propios);
    if (error) throw new Error(error.message);
  }
}

catalogoAdmin.get('/admin/perfumes', admin, async (c) => {
  const sb = supabaseAdmin(c.env);
  const [p, pr] = await Promise.all([
    sb.from('perfumes').select('id, codigo, nombre, descripcion, genero, familias, imagen, mas_vendido, precio_base, activo').order('codigo'),
    sb.from('precios_perfume').select('perfume_id, ml, precio'),
  ]);
  if (p.error || pr.error) return c.json({ error: (p.error || pr.error)!.message }, 500);
  const propios = new Map<string, Record<number, number>>();
  for (const r of pr.data) (propios.get(r.perfume_id) ?? propios.set(r.perfume_id, {}).get(r.perfume_id)!)[r.ml] = Number(r.precio);
  return c.json({ perfumes: p.data.map((x) => ({ ...x, precio_base: Number(x.precio_base), precios: propios.get(x.id) ?? {} })), familias: FAMILIAS });
});

catalogoAdmin.post('/admin/perfumes', admin, async (c) => {
  const v = validar(await c.req.json<Entrada>().catch(() => ({})), true);
  if ('error' in v) return c.json(v, 400);
  const sb = supabaseAdmin(c.env);
  const base = slug(String(v.campos.nombre));
  const { data: usados } = await sb.from('perfumes').select('id').like('id', `${base}%`);
  const ids = new Set((usados ?? []).map((r) => r.id));
  let id = base;
  for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
  const { data, error } = await sb.from('perfumes').insert({ id, ...v.campos }).select('id, codigo').single();
  if (error) return c.json({ error: error.message }, 500);
  await guardarPrecios(sb, id, v.precios!);
  await anotar(sb, c.get('perfil'), 'catalogo.agregar', { perfume_id: id, nombre: v.campos.nombre, precios: v.precios });
  return c.json(data, 201);
});

catalogoAdmin.patch('/admin/perfumes/:id', admin, async (c) => {
  const id = c.req.param('id');
  const v = validar(await c.req.json<Entrada>().catch(() => ({})), false);
  if ('error' in v) return c.json(v, 400);
  const sb = supabaseAdmin(c.env);
  const { data, error } = await sb.from('perfumes').update({ ...v.campos, actualizado: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
  if (error) return c.json({ error: error.code === '23505' ? 'Ese número ya lo tiene otro perfume' : error.message }, error.code === '23505' ? 409 : 500);
  if (!data) return c.json({ error: 'No encontramos ese perfume' }, 404);
  if (v.precios) await guardarPrecios(sb, id, v.precios);
  await anotar(sb, c.get('perfil'), 'catalogo.editar', { perfume_id: id, ...v.campos, ...(v.precios ? { precios: v.precios } : {}) });
  return c.json({ ok: true });
});

// Foto: el teléfono la reduce a WebP antes de enviarla; aquí se guarda en Storage.
catalogoAdmin.post('/admin/perfumes/:id/foto', admin, async (c) => {
  const id = c.req.param('id');
  const tipo = c.req.header('Content-Type') ?? '';
  if (!['image/webp', 'image/jpeg', 'image/png'].includes(tipo)) return c.json({ error: 'Sube una imagen JPG, PNG o WebP' }, 400);
  const cuerpo = await c.req.arrayBuffer();
  if (!cuerpo.byteLength || cuerpo.byteLength > 2 * 1024 * 1024) return c.json({ error: 'La foto debe pesar menos de 2 MB' }, 400);
  const sb = supabaseAdmin(c.env);
  const ruta = `${id}-${Date.now()}.${tipo.split('/')[1]}`;
  const { error } = await sb.storage.from('perfumes').upload(ruta, cuerpo, { contentType: tipo, cacheControl: '31536000', upsert: false });
  if (error) return c.json({ error: error.message }, 500);
  const url = sb.storage.from('perfumes').getPublicUrl(ruta).data.publicUrl;
  const { error: e2 } = await sb.from('perfumes').update({ imagen: url, actualizado: new Date().toISOString() }).eq('id', id);
  if (e2) return c.json({ error: e2.message }, 500);
  return c.json({ imagen: url });
});
