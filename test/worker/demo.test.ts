import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  APP_URL: 'https://snoopstyle.jep.digital', ZONA_HORARIA: 'America/Mexico_City',
} as any;
const auth = { Authorization: 'Bearer x' };

function simular(rol: string, log: string[]) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'a1', aud: 'authenticated' });
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (tabla === 'perfiles' && metodo === 'GET' && url.searchParams.get('id')) return Response.json({ id: 'a1', nombre: 'Cheke', rol, sucursal_id: null, punto_venta: 'Sucursal', activo: true, permisos: [] });
    log.push(`${metodo} ${tabla} ${decodeURIComponent(url.search)}`);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (metodo === 'POST') return Response.json(Array.isArray(body) ? body.map((b: any, i: number) => ({ id: `n${i}`, ...b })) : { id: 'n1', ...body }, { status: 201 });
    if (metodo === 'DELETE') return new Response(null, { status: 204 });
    if (tabla === 'perfumes') return Response.json([{ id: '1-million', nombre: '1 Million', precio_base: '160.00' }]);
    if (tabla === 'tabla_precios') return Response.json([{ precio_base: '160.00', ml: 16, precio: '90.00' }]);
    if (url.search.includes('count')) return new Response(null, { status: 200, headers: { 'content-range': '0-0/0' } });
    return Response.json([]);
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Datos de prueba', () => {
  it('solo el administrador', async () => {
    simular('vendedor', []);
    expect((await app.request('/api/demo', { method: 'POST', headers: auth }, env)).status).toBe(403);
    expect((await app.request('/api/demo', { method: 'DELETE', headers: auth }, env)).status).toBe(403);
  });

  it('cargar crea clientes, ventas con folio DEMO y gastos marcados', async () => {
    const log: string[] = [];
    simular('admin', log);
    const res = await app.request('/api/demo', { method: 'POST', headers: auth }, env);
    expect(res.status).toBe(200);
    expect(log.some((l) => l.startsWith('POST clientes'))).toBe(true);
    expect(log.some((l) => l.startsWith('POST gastos'))).toBe(true);
  });

  it('borrar solo toca lo marcado', async () => {
    const log: string[] = [];
    simular('admin', log);
    const res = await app.request('/api/demo', { method: 'DELETE', headers: auth }, env);
    expect(res.status).toBe(200);
    const borra = log.filter((l) => l.startsWith('DELETE'));
    expect(borra.some((l) => l.includes('cobros') && l.includes('[demo]'))).toBe(true);
    expect(borra.some((l) => l.includes('gastos') && l.includes('[demo]'))).toBe(true);
    expect(borra.every((l) => /\[demo\]|in\.\(|DEMO-|330000/.test(l))).toBe(true);
  });
});
