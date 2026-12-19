import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

// Exportar e importar el catálogo con Supabase simulado: se revisa qué se le manda a PostgREST.
const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://x' } as any;
const auth = { headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' } };
const tablas: Record<string, unknown> = {
  perfumes: [
    { id: '1-million', codigo: 1, nombre: '1 Million', descripcion: '', genero: 'Hombre', familias: ['Dulce'], imagen: '/img/1.webp', mas_vendido: false, precio_base: '160.00', activo: true },
    { id: 'good-girl', codigo: 2, nombre: 'Good Girl', descripcion: '', genero: 'Mujer', familias: [], imagen: null, mas_vendido: true, precio_base: '180.00', activo: true },
  ],
  precios_perfume: [{ perfume_id: '1-million', ml: 16, precio: '95.00' }],
  presentaciones: [{ ml: 16 }, { ml: 35 }, { ml: 60 }],
  tabla_precios: [{ precio_base: '160.00', ml: 16, precio: '90.00' }, { precio_base: '160.00', ml: 60, precio: '250.00' }, { precio_base: '180.00', ml: 16, precio: '100.00' }, { precio_base: '180.00', ml: 60, precio: '280.00' }],
  existencias: [{ perfume_id: '1-million', ml: '500.00' }],
};

function simular(rol = 'admin') {
  const escrituras: { metodo: string; tabla: string; query: string; cuerpo: any }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'a1', aud: 'authenticated' });
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (tabla === 'perfiles') return Response.json({ id: 'a1', nombre: 'Cheke', rol, sucursal_id: null, punto_venta: 'Sucursal', activo: true });
    if (req.method !== 'GET') {
      const texto = await req.text();
      escrituras.push({ metodo: req.method, tabla, query: url.search, cuerpo: texto ? JSON.parse(texto) : null });
      return new Response(null, { status: 201 });
    }
    return Response.json(tablas[tabla] ?? []);
  });
  return escrituras;
}
afterEach(() => vi.unstubAllGlobals());

describe('catálogo en CSV', () => {
  it('solo el administrador exporta', async () => {
    simular('vendedor');
    expect((await app.request('/api/admin/perfumes/exportar', auth, env)).status).toBe(403);
  });

  it('exporta precios efectivos, venta y existencia', async () => {
    simular();
    const res = await app.request('/api/admin/perfumes/exportar', auth, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toMatch(/somosstyle-catalogo-\d{4}-\d{2}-\d{2}\.csv/);
    const lineas = (await res.text()).replace(/^\uFEFF/, '').split('\r\n');
    expect(lineas[0]).toBe('Número,Nombre,Para,Familias,Precio 16 ml,Precio 35 ml,Precio 60 ml,En venta,Más vendido,Existencia ml,Descripción,ID');
    expect(lineas[1]).toBe('1,1 Million,Hombre,Dulce,95,160,250,Sí,No,500,,1-million');
    expect(lineas[2]).toBe('2,Good Girl,Mujer,,100,180,280,Sí,Sí,,,good-girl');
  });

  it('la vista previa no escribe nada', async () => {
    const escrituras = simular();
    const csv = 'Número,Nombre,Precio 35 ml\n2,,200\n,Nuevo,160';
    const res = await app.request('/api/admin/perfumes/importar', { ...auth, method: 'POST', body: JSON.stringify({ csv }) }, env);
    expect(res.status).toBe(200);
    const { plan }: any = await res.json();
    expect(plan.cambios).toHaveLength(1);
    expect(plan.altas).toHaveLength(1);
    expect(escrituras.filter((e) => e.tabla !== 'bitacora')).toEqual([]);
  });

  it('aplicar guarda cambios, altas, precios y conteos en pocas llamadas', async () => {
    const escrituras = simular();
    const csv = 'Número,Nombre,Precio 35 ml,En venta,Existencia ml\n2,,200,No,\n1,,,,480\n,Nuevo Uno,160,,100';
    const res = await app.request('/api/admin/perfumes/importar', { ...auth, method: 'POST', body: JSON.stringify({ csv, aplicar: true }) }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ altas: 1, cambios: 1, conteos: 2, omitidas: 0 });
    const de = (tabla: string, metodo: string) => escrituras.filter((e) => e.tabla === tabla && e.metodo === metodo);
    const [upsert] = de('perfumes', 'POST').filter((e) => e.query.includes('on_conflict'));
    expect(upsert.cuerpo).toEqual([expect.objectContaining({ id: 'good-girl', activo: false, precio_base: 200, nombre: 'Good Girl', mas_vendido: true })]);
    const [alta] = de('perfumes', 'POST').filter((e) => !e.query.includes('on_conflict'));
    expect(alta.cuerpo).toEqual([expect.objectContaining({ id: 'nuevo-uno', nombre: 'Nuevo Uno', genero: 'Unisex', precio_base: 160, activo: true })]);
    expect(de('precios_perfume', 'DELETE')[0].query).toContain('good-girl');
    // good-girl a $200 no está en la tabla: sus otros tamaños se guardan como precio propio.
    expect(de('precios_perfume', 'POST')[0].cuerpo).toEqual(expect.arrayContaining([{ perfume_id: 'good-girl', ml: 16, precio: 100 }]));
    expect(de('conteos_inventario', 'POST')[0].cuerpo).toEqual([
      expect.objectContaining({ perfume_id: '1-million', esperado_ml: 500, contado_ml: 480, diferencia_ml: -20, usuario_nombre: 'Cheke' }),
      expect.objectContaining({ perfume_id: 'nuevo-uno', esperado_ml: null, contado_ml: 100, diferencia_ml: 100 }),
    ]);
    expect(de('movimientos_inventario', 'POST')[0].cuerpo.map((m: any) => [m.perfume_id, m.ml, m.tipo])).toEqual([['1-million', -20, 'ajuste'], ['nuevo-uno', 100, 'ajuste']]);
    expect(escrituras.length).toBeLessThan(12);
  });
});
