import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

// Cambiar la hora o la duración de una cita agendada desde el panel.
const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://somosstyle.com', ZONA_HORARIA: 'America/Mexico_City' } as any;
const auth = { headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' } };
const SNOOP = { id: '11111111-0000-4000-8000-000000000001', nombre: 'Snoop', rol: 'admin', permisos: ['barbero'], activo: true, sucursal_id: null, punto_venta: 'Sucursal', creado: '2026-12-02' };
const AARON = { ...SNOOP, id: '22222222-0000-4000-8000-000000000002', nombre: 'Aarón', rol: 'vendedor' };
const ID = '55555555-0000-4000-8000-000000000005';
const CITA = { id: ID, token: 't', barbero_id: SNOOP.id, servicio_id: 's', cliente_id: 'c', estado: 'confirmada', inicio: '2027-01-11T16:00:00.000Z', fin: '2027-01-11T17:30:00.000Z', precio: 250, notas: '', origen: 'panel', servicios: { nombre: 'Corte y barba', duracion_min: 90 }, clientes: { nombre: 'Luis', telefono: '3312345678', email: null } };

function simular(yo: typeof SNOOP, o: { cita?: unknown; choque?: boolean; cambios?: any[] } = {}) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    if (url.pathname === '/auth/v1/user') return Response.json({ id: yo.id, aud: 'authenticated' });
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (tabla === 'perfiles') return Response.json(yo);
    if (tabla === 'citas' && metodo === 'PATCH') {
      if (o.choque) return Response.json({ code: '23P01', message: 'conflicting key value violates exclusion constraint' }, { status: 409 });
      o.cambios?.push(JSON.parse(String(init?.body ?? (req ? await req.text() : '{}'))));
      return new Response(null, { status: 204 });
    }
    if (tabla === 'citas') return Response.json(o.cita ?? null);
    if (tabla === 'servicios') return Response.json(url.searchParams.get('id') === 'eq.66666666-0000-4000-8000-000000000006' ? { id: '66666666-0000-4000-8000-000000000006', nombre: 'Corte', precio: 150, duracion_min: 45 } : null);
    if (tabla === 'bloqueos') return new Response('[]', { headers: { 'content-range': '0-0/0' } });
    return Response.json([]);
  });
}
afterEach(() => vi.unstubAllGlobals());
const cambiar = (cuerpo: unknown) => app.request(`/api/agenda/citas/${ID}/horario`, { ...auth, method: 'PATCH', body: JSON.stringify(cuerpo) }, env);

describe('Cambiar hora o duración de una cita', () => {
  it('acorta de 1 h 30 min a 45 min sin mover la hora', async () => {
    const cambios: any[] = [];
    simular(SNOOP, { cita: CITA, cambios });
    const res = await cambiar({ inicio: CITA.inicio, duracion_min: 45 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, movida: false });
    expect(cambios[0]).toEqual({ inicio: CITA.inicio, fin: '2027-01-11T16:45:00.000Z' });
  });
  it('al mover la hora se vuelve a mandar el recordatorio', async () => {
    const cambios: any[] = [];
    simular(SNOOP, { cita: CITA, cambios });
    const res = await cambiar({ inicio: '2027-01-11T18:00:00.000Z', duracion_min: 90 });
    expect(await res.json()).toMatchObject({ movida: true });
    expect(cambios[0]).toEqual({ inicio: '2027-01-11T18:00:00.000Z', fin: '2027-01-11T19:30:00.000Z', recordatorio_en: null });
  });
  it('cambia el servicio y toma su precio', async () => {
    const cambios: any[] = [];
    simular(SNOOP, { cita: CITA, cambios });
    const res = await cambiar({ inicio: CITA.inicio, duracion_min: 45, servicio_id: '66666666-0000-4000-8000-000000000006' });
    expect(await res.json()).toMatchObject({ ok: true, precio: 150 });
    expect(cambios[0]).toMatchObject({ servicio_id: '66666666-0000-4000-8000-000000000006', precio: 150, fin: '2027-01-11T16:45:00.000Z' });
  });
  it('no acepta un servicio que no existe o no se ofrece', async () => {
    simular(SNOOP, { cita: CITA });
    expect((await cambiar({ inicio: CITA.inicio, duracion_min: 45, servicio_id: '77777777-0000-4000-8000-000000000007' })).status).toBe(400);
  });
  it('si se encima con otra cita lo dice', async () => {
    simular(SNOOP, { cita: CITA, choque: true });
    const res = await cambiar({ inicio: CITA.inicio, duracion_min: 120 });
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).error).toMatch(/encima/);
  });
  it('rechaza duraciones sin sentido y citas ya cerradas o de otro barbero', async () => {
    simular(SNOOP, { cita: CITA });
    expect((await cambiar({ inicio: CITA.inicio, duracion_min: 0 })).status).toBe(400);
    simular(SNOOP, { cita: { ...CITA, estado: 'cancelada' } });
    expect((await cambiar({ inicio: CITA.inicio, duracion_min: 45 })).status).toBe(409);
    simular(AARON, { cita: CITA });
    expect((await cambiar({ inicio: CITA.inicio, duracion_min: 45 })).status).toBe(403);
  });
});
