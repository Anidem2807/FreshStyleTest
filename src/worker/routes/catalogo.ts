import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { anotar } from '../lib/bitacora';
import { ML_BASE, precioEn, type TablaPrecios } from '../../shared/precios';
import { aCsv } from '../../shared/csv';
import { filasCatalogo, MOTIVO_IMPORTACION, planearImportacion, type Genero, type PerfumeCatalogo } from '../../shared/catalogoCsv';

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

async function leerTabla(sb: ReturnType<typeof supabaseAdmin>): Promise<TablaPrecios> {
  const { data: t, error } = await sb.from('tabla_precios').select('precio_base, ml, precio');
  if (error) throw new Error(error.message);
  const tabla: TablaPrecios = {};
  for (const r of t ?? []) (tabla[Number(r.precio_base)] ??= {})[r.ml] = Number(r.precio);
  return tabla;
}

/** Solo los precios que no salen solos de la tabla general (así un cambio de tabla los sigue moviendo). */
const propiosDe = (id: string, precios: Record<number, number>, tabla: TablaPrecios) =>
  Object.entries(precios)
    .map(([ml, precio]) => ({ perfume_id: id, ml: Number(ml), precio }))
    .filter((r) => r.ml !== ML_BASE && r.precio !== precioEn({ precioBase: precios[ML_BASE], precios: {} }, r.ml, tabla));

/** Reemplaza los precios propios de varios perfumes en dos llamadas. */
async function guardarPreciosDe(sb: ReturnType<typeof supabaseAdmin>, lista: { id: string; precios: Record<number, number> }[], tabla?: TablaPrecios) {
  if (!lista.length) return;
  const t = tabla ?? (await leerTabla(sb));
  const { error: e1 } = await sb.from('precios_perfume').delete().in('perfume_id', lista.map((x) => x.id));
  if (e1) throw new Error(e1.message);
  const propios = lista.flatMap((x) => propiosDe(x.id, x.precios, t));
  if (propios.length) {
    const { error } = await sb.from('precios_perfume').insert(propios);
    if (error) throw new Error(error.message);
  }
}

const guardarPrecios = (sb: ReturnType<typeof supabaseAdmin>, id: string, precios: Record<number, number>) => guardarPreciosDe(sb, [{ id, precios }]);

const COLUMNAS = 'id, codigo, nombre, descripcion, genero, familias, imagen, mas_vendido, precio_base, activo';

/** Todo el catálogo como lo necesitan la exportación y la importación. */
async function catalogoCompleto(sb: ReturnType<typeof supabaseAdmin>) {
  const [p, pr, e, pres, tabla] = await Promise.all([
    sb.from('perfumes').select(COLUMNAS).order('codigo'),
    sb.from('precios_perfume').select('perfume_id, ml, precio'),
    sb.from('existencias').select('perfume_id, ml'),
    sb.from('presentaciones').select('ml').eq('activo', true).order('orden'),
    leerTabla(sb),
  ]);
  const error = p.error || pr.error || e.error || pres.error;
  if (error) throw new Error(error.message);
  const propios = new Map<string, Record<number, number>>();
  for (const r of pr.data ?? []) (propios.get(r.perfume_id) ?? propios.set(r.perfume_id, {}).get(r.perfume_id)!)[r.ml] = Number(r.precio);
  const ml = new Map((e.data ?? []).map((r) => [r.perfume_id, Number(r.ml)]));
  const filas = p.data ?? [];
  const perfumes: PerfumeCatalogo[] = filas.map((x) => ({
    id: x.id, codigo: x.codigo, nombre: x.nombre, descripcion: x.descripcion ?? '', genero: x.genero as Genero, familias: x.familias ?? [],
    mas_vendido: !!x.mas_vendido, activo: x.activo !== false, precio_base: Number(x.precio_base), precios: propios.get(x.id) ?? {}, ml: ml.get(x.id) ?? null,
  }));
  const mls = (pres.data ?? []).map((r) => Number(r.ml));
  return { perfumes, filas, mls: mls.length ? mls : [16, 25, 35, 60], tabla };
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

// ---------------------------------------------------------------- Exportar e importar (CSV para Sheets o Excel)

catalogoAdmin.get('/admin/perfumes/exportar', admin, async (c) => {
  const sb = supabaseAdmin(c.env);
  let cat;
  try { cat = await catalogoCompleto(sb); } catch (e) { return c.json({ error: (e as Error).message }, 500); }
  const hoy = new Date().toISOString().slice(0, 10);
  await anotar(sb, c.get('perfil'), 'catalogo.exportar', { perfumes: cat.perfumes.length });
  return new Response(aCsv(filasCatalogo(cat.perfumes, cat.mls, cat.tabla)), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="somosstyle-catalogo-${hoy}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
});

// Con aplicar=false devuelve la vista previa; con aplicar=true vuelve a planear con el mismo archivo y guarda.
// Pocas llamadas a Supabase sin importar cuántas filas traiga (el plan gratis de Workers limita las subpeticiones).
catalogoAdmin.post('/admin/perfumes/importar', admin, async (c) => {
  const b = await c.req.json<{ csv?: string; aplicar?: boolean }>().catch(() => ({}) as { csv?: string; aplicar?: boolean });
  const texto = String(b.csv ?? '');
  if (!texto.trim()) return c.json({ error: 'Elige un archivo CSV' }, 400);
  if (texto.length > 1_000_000) return c.json({ error: 'El archivo es muy grande (máximo 1 MB)' }, 400);
  const sb = supabaseAdmin(c.env);
  let cat;
  try { cat = await catalogoCompleto(sb); } catch (e) { return c.json({ error: (e as Error).message }, 500); }
  const plan = planearImportacion(texto, cat.perfumes, cat.mls, cat.tabla);
  if (plan.filas > 3000) return c.json({ error: 'Máximo 3000 perfumes por archivo' }, 400);
  if (!b.aplicar) return c.json({ plan });

  const yo = c.get('perfil');
  const ahora = new Date().toISOString();
  try {
    // 1. Cambios a perfumes existentes: una sola llamada con la fila completa.
    const actual = new Map(cat.filas.map((f) => [f.id, f]));
    const conCampos = plan.cambios.filter((x) => Object.keys(x.campos).length || x.precios);
    if (conCampos.length) {
      const filas = conCampos.map((x) => ({
        ...actual.get(x.id)!, ...x.campos, ...(x.precios ? { precio_base: x.precios[ML_BASE] } : {}), actualizado: ahora,
      }));
      const { error } = await sb.from('perfumes').upsert(filas, { onConflict: 'id' });
      if (error) throw new Error(error.code === '23505' ? 'Dos perfumes quedarían con el mismo número' : error.message);
    }
    // 2. Altas: id desde el nombre sin chocar con los existentes.
    const ids = new Set(cat.perfumes.map((p) => p.id));
    const altas = plan.altas.map((a) => {
      const base = slug(a.nombre);
      let id = base;
      for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
      ids.add(id);
      return { ...a, id };
    });
    for (const grupo of [altas.filter((a) => a.codigo !== undefined), altas.filter((a) => a.codigo === undefined)]) {
      if (!grupo.length) continue;
      const { error } = await sb.from('perfumes').insert(grupo.map((a) => ({
        id: a.id, ...a.campos, precio_base: a.precios[ML_BASE], ...(a.codigo !== undefined ? { codigo: a.codigo } : {}),
      })));
      if (error) throw new Error(error.code === '23505' ? 'Un perfume nuevo choca con un número que ya existe' : error.message);
    }
    // 3. Precios propios.
    await guardarPreciosDe(sb, [...conCampos.filter((x) => x.precios).map((x) => ({ id: x.id, precios: x.precios! })), ...altas.map((a) => ({ id: a.id, precios: a.precios }))], cat.tabla);
    // 4. Existencias: cada diferencia queda como conteo con ajuste, igual que un conteo físico.
    const conteos = [
      ...plan.conteos.map((k) => ({ perfume_id: k.id, esperado: k.esperado, contado: k.contado })),
      ...altas.filter((a) => a.ml !== undefined).map((a) => ({ perfume_id: a.id, esperado: null, contado: a.ml! })),
    ];
    if (conteos.length) {
      const { error } = await sb.from('conteos_inventario').insert(conteos.map((k) => ({
        perfume_id: k.perfume_id, esperado_ml: k.esperado, contado_ml: k.contado, diferencia_ml: k.contado - (k.esperado ?? 0),
        motivo: MOTIVO_IMPORTACION, usuario_id: yo.id, usuario_nombre: yo.nombre ?? '—',
      })));
      if (error) throw new Error(error.message);
      const { error: e2 } = await sb.from('movimientos_inventario').insert(conteos.map((k) => ({
        perfume_id: k.perfume_id, ml: k.contado - (k.esperado ?? 0), tipo: 'ajuste', nota: `Conteo: ${MOTIVO_IMPORTACION}`, usuario_id: yo.id,
      })));
      if (e2) throw new Error(e2.message);
    }
    await anotar(sb, yo, 'catalogo.importar', {
      altas: altas.map((a) => a.id), cambios: plan.cambios.map((x) => ({ id: x.id, detalles: x.detalles })), conteos: conteos.length, omitidas: plan.errores.length,
    });
    return c.json({ altas: altas.length, cambios: plan.cambios.length, conteos: conteos.length, omitidas: plan.errores.length });
  } catch (e) {
    return c.json({ error: `${(e as Error).message}. Revisa el catálogo: lo anterior a este paso sí se guardó.` }, 500);
  }
});
