import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ZONA_HORARIA: 'America/Mexico_City' } as any;

function simular(rol: string) {
  const rangos: Record<string, string[]> = {};
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(new Request(input as RequestInfo, init).url);
    const tabla = pathname.split('/').pop()!;
    if (pathname === '/auth/v1/user') return Response.json({ id: 'u1', aud: 'authenticated' });
    if (tabla === 'perfiles') return Response.json({ id: 'u1', nombre: 'X', rol, activo: true, permisos: [] });
    rangos[tabla] = [...searchParams.getAll('inicio'), ...searchParams.getAll('fecha')];
    if (tabla === 'ventas') return Response.json([{ folio: 'V1', total: 999, metodo: 'Efectivo', estado: 'pagada' }]);
    if (tabla === 'citas') return Response.json([{ id: 'a', precio: 250 }, { id: 'b', precio: 180 }]);
    if (tabla === 'cobros') return Response.json([
      { cita_id: 'a', monto: 100, propina: 0, metodo: 'Mercado Pago' },
      { cita_id: 'a', monto: 150, propina: 30, metodo: 'Efectivo' },
    ]);
    return Response.json([]);
  });
  return rangos;
}
const get = () => app.request('/api/finanzas/hoy', { headers: { Authorization: 'Bearer x' } }, env);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Ingresos de hoy de la barbería', () => {
  it('suma cobros, propinas y citas atendidas sin cobro, sin mezclar perfumes, con el día de México', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T04:30:00Z'), toFake: ['Date'] });
    const rangos = simular('admin');
    expect(await (await get()).json()).toEqual({ dia: '2026-12-22', barberia: 460, cortes: 2, propinas: 30 });
    const dia = ['gte.2026-12-22T06:00:00.000Z', 'lt.2026-12-23T06:00:00.000Z'];
    expect(rangos.citas).toEqual(dia);
    expect(rangos.cobros).toEqual(dia);
  });
  it('solo el administrador los ve', async () => {
    simular('barbero');
    expect((await get()).status).toBe(403);
  });
});
