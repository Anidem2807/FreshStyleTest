import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

// Precios especiales por fecha: el 24 el corte cuesta otro precio, lo pone solo el administrador.
const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://somosstyle.com', ZONA_HORARIA: 'America/Mexico_City' } as any;
const auth = { headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' } };
const SNOOP = { id: '11111111-0000-4000-8000-000000000001', nombre: 'Snoop', rol: 'admin', permisos: ['barbero'], activo: true, sucursal_id: null, punto_venta: 'Sucursal', creado: '2026-12-02' };
const AARON = { id: '22222222-0000-4000-8000-000000000002', nombre: 'Aarón', rol: 'vendedor', permisos: ['barbero'], activo: true, sucursal_id: null, punto_venta: 'Tianguis', creado: '2026-12-03' };
const SERVICIO = { id: '44444444-0000-4000-8000-000000000004', nombre: 'Corte caballero', precio: 150, duracion_min: 45, barberos: null };

function simular(yo: typeof SNOOP, dia: string, escritos: { tabla: string; metodo: string; cuerpo: unknown }[] = []) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    if (url.pathname === '/auth/v1/user') return Response.json({ id: yo.id, aud: 'authenticated' });
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (metodo !== 'GET') { escritos.push({ tabla, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : null }); return new Response(null, { status: 204 }); }
    if (tabla === 'perfiles') return Response.json(url.searchParams.get('activo') ? [SNOOP] : yo);
    if (tabla === 'servicios') return Response.json(SERVICIO);
    if (tabla === 'horario_semanal') return Response.json([0, 1, 2, 3, 4, 5, 6].map((d) => ({ dia: d, abre: '10:00:00', cierra: '19:00:00', turnos: null })));
    if (tabla === 'precios_fecha') return Response.json([{ fecha: dia, servicio_id: SERVICIO.id, precio: 200 }]);
    return Response.json([]);
  });
}
afterEach(() => vi.unstubAllGlobals());

const enDias = (n: number) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

describe('Precios especiales por fecha', () => {
  it('la reserva muestra el precio especial solo ese día', async () => {
    const dia = enDias(3);
    simular(SNOOP, dia);
    const body: any = await (await app.request(`/api/agenda/dias?servicio=${SERVICIO.id}`, {}, env)).json();
    expect(body.dias.find((d: any) => d.dia === dia).precio).toBe(200);
    expect(body.dias.filter((d: any) => d.precio !== undefined)).toHaveLength(1);
  });
  it('solo el administrador cambia los precios de un día', async () => {
    simular(AARON, enDias(3));
    const res = await app.request(`/api/agenda/precios/${enDias(3)}`, { ...auth, method: 'PUT', body: JSON.stringify({ precios: { [SERVICIO.id]: 1 } }) }, env);
    expect(res.status).toBe(403);
  });
  it('el administrador reemplaza los precios de ese día', async () => {
    const escritos: { tabla: string; metodo: string; cuerpo: unknown }[] = [];
    simular(SNOOP, enDias(3), escritos);
    const res = await app.request(`/api/agenda/precios/${enDias(3)}`, { ...auth, method: 'PUT', body: JSON.stringify({ precios: { [SERVICIO.id]: 200 } }) }, env);
    expect(res.status).toBe(200);
    expect(escritos.map((e) => e.metodo)).toEqual(['DELETE', 'POST']);
    expect(escritos[1].cuerpo).toEqual([{ fecha: enDias(3), servicio_id: SERVICIO.id, precio: 200 }]);
  });
  it('rechaza precios inválidos', async () => {
    simular(SNOOP, enDias(3));
    const res = await app.request(`/api/agenda/precios/${enDias(3)}`, { ...auth, method: 'PUT', body: JSON.stringify({ precios: { [SERVICIO.id]: -5 } }) }, env);
    expect(res.status).toBe(400);
  });
});
