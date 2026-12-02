import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

// Simula las respuestas de Supabase (PostgREST y Auth) para probar las rutas del Worker sin red.
const env = {
  SUPABASE_URL: 'https://demo.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  APP_URL: 'https://snoopstyle.jep.digital',
} as any;

const tablas: Record<string, unknown> = {
  perfumes: [{ id: '1-million', codigo: 1, nombre: '1 Million', descripcion: '', genero: 'Hombre', familias: ['Dulce'], imagen: '/img/1-million.webp', mas_vendido: false, precio_base: '160.00' }],
  precios_perfume: [{ perfume_id: '1-million', ml: 16, precio: '95.00' }],
  presentaciones: [{ ml: 16, descuento_relleno: '15.00' }, { ml: 60, descuento_relleno: '30.00' }],
  tabla_precios: [{ precio_base: '160.00', ml: 16, precio: '90.00' }],
  existencias: [{ perfume_id: '1-million', ml: '968.00' }],
};

function simular(usuario?: { id: string; perfil: unknown }) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/auth/v1/user')
      return usuario ? Response.json({ id: usuario.id, aud: 'authenticated' }) : Response.json({ msg: 'bad jwt' }, { status: 401 });
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (tabla === 'perfiles') return Response.json(usuario?.perfil ?? null);
    return Response.json(tablas[tabla] ?? []);
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('API pública', () => {
  it('catálogo junta precios propios, existencias y tabla', async () => {
    simular();
    const res = await app.request('/api/catalogo', {}, env);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.perfumes[0]).toMatchObject({ codigo: 1, precio_base: 160, precios: { 16: 95 }, existencia_ml: 968 });
    expect(body.presentaciones).toEqual([{ ml: 16, descuentoRelleno: 15 }, { ml: 60, descuentoRelleno: 30 }]);
    expect(body.tabla).toEqual({ 160: { 16: 90 } });
  });
});

describe('API del equipo', () => {
  it('sin token pide iniciar sesión', async () => {
    simular();
    expect((await app.request('/api/yo', {}, env)).status).toBe(401);
  });
  it('token inválido responde 401', async () => {
    simular();
    expect((await app.request('/api/yo', { headers: { Authorization: 'Bearer x' } }, env)).status).toBe(401);
  });
  it('cuenta inactiva responde 403', async () => {
    simular({ id: 'u1', perfil: { id: 'u1', nombre: 'Choko', rol: 'vendedor', sucursal_id: null, punto_venta: 'Tianguis', activo: false } });
    expect((await app.request('/api/yo', { headers: { Authorization: 'Bearer x' } }, env)).status).toBe(403);
  });
  it('un vendedor no puede administrar usuarios', async () => {
    simular({ id: 'u1', perfil: { id: 'u1', nombre: 'Choko', rol: 'vendedor', sucursal_id: null, punto_venta: 'Tianguis', activo: true } });
    expect((await app.request('/api/usuarios', { headers: { Authorization: 'Bearer x' } }, env)).status).toBe(403);
    const yo: any = await (await app.request('/api/yo', { headers: { Authorization: 'Bearer x' } }, env)).json();
    expect(yo).toEqual({ id: 'u1', nombre: 'Choko', rol: 'vendedor', sucursal_id: null, punto_venta: 'Tianguis', permisos: [] });
  });
});

import { slug } from '../../src/worker/routes/catalogo';
describe('catálogo', () => {
  it('id estable desde el nombre', () => {
    expect(slug('Sauvage Elixir (Dior)')).toBe('sauvage-elixir-dior');
    expect(slug('L’Immensité – Louis Vuitton')).toBe('l-immensite-louis-vuitton');
    expect(slug('  ')).toBe('perfume');
  });
});

describe('Permisos extra y finanzas', () => {
  const vendedor = (permisos: string[]) => ({ id: 'u2', perfil: { id: 'u2', nombre: 'Choko', rol: 'vendedor', sucursal_id: null, punto_venta: 'Tianguis', activo: true, permisos } });
  const auth = { headers: { Authorization: 'Bearer x' } };
  it('inventario solo con el permiso extra', async () => {
    simular(vendedor([]));
    expect((await app.request('/api/inventario', auth, env)).status).toBe(403);
    simular(vendedor(['inventario']));
    const res = await app.request('/api/inventario', auth, env);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.perfumes[0]).toMatchObject({ id: '1-million', ml: 968 });
    expect(body.minimo).toBe(60);
  });
  it('con permiso de inventario no puede registrar entradas ni ver finanzas', async () => {
    simular(vendedor(['inventario']));
    expect((await app.request('/api/inventario/entradas', { ...auth, method: 'POST', body: '{}' }, env)).status).toBe(403);
    expect((await app.request('/api/finanzas', auth, env)).status).toBe(403);
    expect((await app.request('/api/finanzas/exportar?tipo=ventas&desde=2026-12-01&hasta=2026-12-31', auth, env)).status).toBe(403);
  });
  it('el administrador exporta CSV listo para Sheets', async () => {
    simular({ id: 'a1', perfil: { id: 'a1', nombre: 'Snoop', rol: 'admin', sucursal_id: null, punto_venta: 'Sucursal', activo: true } });
    tablas.ventas = [{ folio: 'FS-1', fecha: '2026-12-01T18:00:00Z', vendedor_nombre: 'Choko', punto_venta: 'Tianguis', productos: 160, rellenos: 0, descuento: 0, total: 160, metodo: 'Efectivo', estado: 'pagada', origen: 'pos', notas: '' }];
    const res = await app.request('/api/finanzas/exportar?tipo=ventas&desde=2026-12-01&hasta=2026-12-31', auth, { ...env, ZONA_HORARIA: 'America/Mexico_City' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/csv');
    const t = await res.text();
    expect(t).toContain('Fecha,Hora,Folio,Vendedor');
    expect(t).toContain('2026-12-01,12:00,FS-1,Choko,Tianguis,160,0,0,160,Efectivo,pagada,pos,');
    delete tablas.ventas;
  });
  it('finanzas por rango de fechas libre', async () => {
    simular({ id: 'a1', perfil: { id: 'a1', nombre: 'Snoop', rol: 'admin', sucursal_id: null, punto_venta: 'Sucursal', activo: true } });
    const venta = (folio: string, fecha: string, total: number) => ({ folio, fecha, vendedor_nombre: 'Choko', punto_venta: 'Tianguis', productos: total, rellenos: 0, descuento: 0, total, metodo: 'Efectivo', estado: 'pagada', origen: 'pos', notas: '' });
    tablas.ventas = [venta('FS-1', '2026-11-10T18:00:00Z', 100), venta('FS-2', '2026-11-28T18:00:00Z', 200), venta('FS-3', '2026-12-01T18:00:00Z', 300)];
    const e = { ...env, ZONA_HORARIA: 'America/Mexico_City' };
    const res = await app.request('/api/finanzas?desde=2026-11-25&hasta=2026-12-01', auth, e);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body).toMatchObject({ desde: '2026-11-25', hasta: '2026-12-01', mes: '2026-12' });
    expect(body.resumen.perfumeria).toBe(500);
    expect(body.resumen.ventas).toBe(2);
    expect(body.tendencia.at(-2)).toMatchObject({ mes: '2026-11', perfumeria: 300 });
    expect((await app.request('/api/finanzas?desde=2026-12-05&hasta=2026-12-01', auth, e)).status).toBe(400);
    expect((await app.request('/api/finanzas?desde=2026-12-05', auth, e)).status).toBe(400);
    delete tablas.ventas;
  });
});

describe('Administrador que también es barbero', () => {
  it('al hacer administrador a un barbero conserva su lado de barbero', async () => {
    const admin = { id: 'a1', nombre: 'Cheke', rol: 'admin', sucursal_id: null, punto_venta: 'Sucursal', activo: true, permisos: [] };
    let enviado: any = null;
    let horarioInicial = false;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
      if (url.pathname === '/auth/v1/user') return Response.json({ id: 'a1', aud: 'authenticated' });
      if (url.pathname.startsWith('/auth/v1/admin/users/')) return Response.json({ id: 's1' });
      if (url.pathname === '/rest/v1/perfiles' && metodo === 'PATCH') { enviado = JSON.parse(String(init?.body ?? (req ? await req.text() : ''))); return new Response(null, { status: 204 }); }
      if (url.pathname === '/rest/v1/perfiles' && url.searchParams.get('id') === 'eq.5a1b2c3d-0000-4000-8000-000000000001') return Response.json({ rol: 'barbero', permisos: [] });
      if (url.pathname === '/rest/v1/perfiles') return Response.json(admin);
      if (url.pathname === '/rest/v1/horario_semanal') return new Response(null, { status: 200, headers: { 'Content-Range': '0-5/6' } });
      if (url.pathname === '/rest/v1/rpc/horario_inicial') { horarioInicial = true; return Response.json(null); }
      return Response.json([]);
    });
    const res = await app.request('/api/usuarios/5a1b2c3d-0000-4000-8000-000000000001', { method: 'PATCH', headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' }, body: JSON.stringify({ rol: 'admin' }) }, env);
    expect(res.status).toBe(200);
    expect(enviado).toMatchObject({ rol: 'admin', permisos: ['barbero'] });
    expect(horarioInicial).toBe(false); // ya tenía horario: no se toca
  });
});
