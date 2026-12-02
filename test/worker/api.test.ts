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
