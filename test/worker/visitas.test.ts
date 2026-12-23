import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ZONA_HORARIA: 'America/Mexico_City' } as any;

function simular(rol: string, filas: unknown[] = []) {
  const sumas: any[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input as RequestInfo, init);
    const { pathname } = new URL(req.url);
    if (pathname === '/auth/v1/user') return Response.json({ id: 'u1', aud: 'authenticated' });
    if (pathname.endsWith('/perfiles')) return Response.json({ id: 'u1', nombre: 'X', rol, activo: true, permisos: [] });
    if (pathname.endsWith('/rpc/sumar_visita')) { sumas.push(await req.json()); return new Response(null, { status: 204 }); }
    if (pathname.endsWith('/visitas')) return Response.json(filas);
    return Response.json([]);
  });
  return sumas;
}
const post = (json: unknown) => app.request('/api/visitas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }, env);
const get = () => app.request('/api/visitas', { headers: { Authorization: 'Bearer x' } }, env);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Contador de visitas', () => {
  it('suma con el día de México, no el de UTC', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T01:40:00Z'), toFake: ['Date'] });
    const sumas = simular('admin');
    expect((await post({ pagina: 'catalogo', nueva: true })).status).toBe(200);
    expect(sumas).toEqual([{ p_dia: '2026-12-22', p_pagina: 'catalogo', p_nueva: true }]);
  });
  it('rechaza páginas desconocidas sin escribir', async () => {
    const sumas = simular('admin');
    expect((await post({ pagina: 'otra' })).status).toBe(400);
    expect((await post(null)).status).toBe(400);
    expect(sumas).toEqual([]);
  });
  it('separa hoy, 7 días y mes, también cuando la semana empieza el mes pasado', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-03T18:00:00Z'), toFake: ['Date'] });
    simular('admin', [
      { dia: '2026-12-28', visitas: 10, personas: 5 }, { dia: '2027-01-01', visitas: 3, personas: 2 }, { dia: '2027-01-03', visitas: 4, personas: 1 },
    ]);
    expect(await (await get()).json()).toEqual({ hoy: { visitas: 4, personas: 1 }, semana: { visitas: 17, personas: 8 }, mes: { visitas: 7, personas: 3 } });
  });
  it('solo el administrador lo ve', async () => {
    simular('vendedor');
    expect((await get()).status).toBe(403);
  });
});
