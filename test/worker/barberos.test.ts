import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';
import { listaNombres, permisosDe } from '../../src/shared/tipos';

// Varios barberos: cada quien ve lo suyo, la reserva pública reparte entre los que tienen lugar.
const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://somosstyle.com', ZONA_HORARIA: 'America/Mexico_City' } as any;
const auth = { headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' } };

const SNOOP = { id: '11111111-0000-4000-8000-000000000001', nombre: 'Snoop', rol: 'admin', permisos: ['barbero'], activo: true, sucursal_id: null, punto_venta: 'Sucursal', creado: '2026-12-02' };
const AARON = { id: '22222222-0000-4000-8000-000000000002', nombre: 'Aarón', rol: 'vendedor', permisos: ['barbero'], activo: true, sucursal_id: null, punto_venta: 'Tianguis', creado: '2026-12-03' };
const CHOKO = { id: '33333333-0000-4000-8000-000000000003', nombre: 'Choko', rol: 'vendedor', permisos: [], activo: true, sucursal_id: null, punto_venta: 'Tianguis', creado: '2026-12-04' };
const SERVICIO = { id: '44444444-0000-4000-8000-000000000004', nombre: 'Corte', precio: 150, duracion_min: 45, barberos: null };

/** Simula Supabase. `yo` es quien inicia sesión; `citas` son las citas activas por barbero. */
function simular(yo: typeof SNOOP, extra: { citas?: Record<string, { id: string; inicio: string; fin: string }[]>; cita?: unknown; pedidas?: string[] } = {}) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    const q = url.searchParams;
    if (url.pathname === '/auth/v1/user') return Response.json({ id: yo.id, aud: 'authenticated' });
    const tabla = url.pathname.replace('/rest/v1/', '');
    const barbero = q.get('barbero_id')?.replace('eq.', '');
    if (tabla === 'perfiles') return Response.json(q.get('activo') ? [SNOOP, AARON, CHOKO] : yo);
    if (tabla === 'servicios') return Response.json(SERVICIO);
    // Los dos abren de 10 a 19 todos los días, con horas cada 45 min.
    if (tabla === 'horario_semanal') {
      if (barbero) extra.pedidas?.push(barbero);
      return Response.json([0, 1, 2, 3, 4, 5, 6].map((dia) => ({ dia, abre: '10:00:00', cierra: '19:00:00', turnos: null })));
    }
    if (tabla === 'citas' && q.get('id')) return Response.json(extra.cita ?? null);
    if (tabla === 'citas') return Response.json(barbero ? extra.citas?.[barbero] ?? [] : []);
    if (metodo !== 'GET') return new Response(null, { status: 204 });
    return Response.json([]);
  });
}
afterEach(() => vi.unstubAllGlobals());

describe('Quién atiende citas', () => {
  it('un vendedor con "Atiende citas" también abre la agenda', () => {
    expect(permisosDe(AARON as any)).toEqual(expect.arrayContaining(['pos', 'agenda']));
    expect(permisosDe(CHOKO as any)).not.toContain('agenda');
  });
  it('nombres en una frase', () => {
    expect(listaNombres(['Snoop'])).toBe('Snoop');
    expect(listaNombres(['Snoop', 'Aarón', 'Beto'])).toBe('Snoop, Aarón y Beto');
  });
});

describe('Agenda por barbero', () => {
  it('un barbero solo ve su agenda aunque pida la de otro', async () => {
    const pedidas: string[] = [];
    simular(AARON, { pedidas });
    const res = await app.request(`/api/agenda/panel?desde=2026-12-21&barbero=${SNOOP.id}`, auth, env);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.barbero).toBe(AARON.id);
    expect(body.barberos).toEqual([{ id: AARON.id, nombre: 'Aarón' }]);
    expect(pedidas).not.toContain(SNOOP.id);
  });
  it('el administrador cambia a la agenda de otro barbero y ve a todos', async () => {
    simular(SNOOP);
    const body: any = await (await app.request(`/api/agenda/panel?desde=2026-12-21&barbero=${AARON.id}`, auth, env)).json();
    expect(body.barbero).toBe(AARON.id);
    expect(body.barberos.map((b: any) => b.nombre)).toEqual(['Snoop', 'Aarón']);
  });
  it('alguien sin "Atiende citas" no entra a la agenda', async () => {
    simular(CHOKO as any);
    expect((await app.request('/api/agenda/panel', auth, env)).status).toBe(403);
  });
  it('un barbero no puede cambiar la cita de otro', async () => {
    const id = '55555555-0000-4000-8000-000000000005';
    simular(AARON, { cita: { id, barbero_id: SNOOP.id, estado: 'confirmada', inicio: '2026-12-21T17:00:00Z', fin: '2026-12-21T17:45:00Z', precio: 150, servicios: { nombre: 'Corte' }, clientes: { nombre: 'Luis' } } });
    const res = await app.request(`/api/agenda/citas/${id}`, { ...auth, method: 'PATCH', body: JSON.stringify({ estado: 'cancelada' }) }, env);
    expect(res.status).toBe(403);
  });
  it('solo el administrador cambia precios y servicios', async () => {
    simular(AARON);
    const res = await app.request(`/api/agenda/servicios/${SERVICIO.id}`, { ...auth, method: 'PATCH', body: JSON.stringify({ precio: 1 }) }, env);
    expect(res.status).toBe(403);
  });
});

describe('Reserva con varios barberos', () => {
  const dia = '2027-01-11'; // lunes, lejos de "hoy"
  it('"el primero con lugar" junta las horas y le toca a quien tiene más lugar', async () => {
    // Snoop ya tiene la cita de las 10:00; Aarón está libre todo el día.
    simular(SNOOP, { citas: { [SNOOP.id]: [{ id: 'c1', inicio: '2027-01-11T16:00:00.000Z', fin: '2027-01-11T16:45:00.000Z' }] } });
    const body: any = await (await app.request(`/api/agenda/horarios?servicio=${SERVICIO.id}&dia=${dia}`, {}, env)).json();
    expect(body.horarios[0]).toBe('2027-01-11T16:00:00.000Z'); // 10:00 libre con Aarón
    expect(body.quien['2027-01-11T16:00:00.000Z']).toBe('Aarón');
    expect(body.quien['2027-01-11T17:00:00.000Z']).toBe('Aarón'); // Aarón tiene más lugar ese día
  });
  it('con un barbero elegido solo da sus horas', async () => {
    simular(SNOOP, { citas: { [SNOOP.id]: [{ id: 'c1', inicio: '2027-01-11T16:00:00.000Z', fin: '2027-01-11T16:45:00.000Z' }] } });
    const body: any = await (await app.request(`/api/agenda/horarios?servicio=${SERVICIO.id}&dia=${dia}&barbero=${SNOOP.id}`, {}, env)).json();
    expect(body.horarios).not.toContain('2027-01-11T16:00:00.000Z');
    expect(Object.values(body.quien).every((n) => n === 'Snoop')).toBe(true);
  });
  it('la lista de días dice quiénes hacen el servicio', async () => {
    simular(SNOOP);
    const body: any = await (await app.request(`/api/agenda/dias?servicio=${SERVICIO.id}`, {}, env)).json();
    expect(body.barberos.map((b: any) => b.nombre)).toEqual(['Snoop', 'Aarón']);
    expect(body.dias.length).toBe(50);
  });
});
