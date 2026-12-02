import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  APP_URL: 'https://snoopstyle.jep.digital', ZONA_HORARIA: 'America/Mexico_City',
} as any;
const auth = { Authorization: 'Bearer x' };
const futuro = new Date(Date.now() + 2 * 864e5).toISOString();

function simular(insertados: any[] = []) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'b1', aud: 'authenticated' });
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (tabla === 'perfiles') return Response.json({ id: 'b1', nombre: 'Snoop', rol: 'barbero', sucursal_id: null, punto_venta: 'Sucursal', activo: true, permisos: [] });
    if (metodo === 'POST' && tabla === 'clientes') {
      const b = JSON.parse(String(init?.body ?? (req ? await req.text() : '{}')));
      if (b.telefono === '3300000000') return Response.json({ code: '23505', message: 'duplicate' }, { status: 409 });
      insertados.push(b);
      return Response.json({ id: 'nuevo' }, { status: 201 });
    }
    if (metodo !== 'GET') return new Response(null, { status: 204 });
    if (tabla === 'clientes') return Response.json([
      { id: 'c1', nombre: 'Luis Martínez', telefono: '3312345678', email: null, anticipo: null, sin_correos: false, creado: '2026-11-01T00:00:00Z' },
      { id: 'c2', nombre: 'Pedro', telefono: '3398765432', email: 'p@x.mx', anticipo: 'siempre', sin_correos: false, creado: '2026-11-01T00:00:00Z' },
    ]);
    if (tabla === 'citas') return Response.json([
      { id: 'a1', cliente_id: 'c1', inicio: '2026-11-10T17:00:00Z', estado: 'completada', precio: 150, cancelada_por: null },
      { id: 'a2', cliente_id: 'c1', inicio: '2026-11-20T17:00:00Z', estado: 'completada', precio: 200, cancelada_por: null },
      { id: 'a3', cliente_id: 'c1', inicio: futuro, estado: 'confirmada', precio: 150, cancelada_por: null },
      { id: 'a4', cliente_id: 'c2', inicio: '2026-11-21T17:00:00Z', estado: 'no_asistio', precio: 150, cancelada_por: null },
      { id: 'a5', cliente_id: 'c2', inicio: '2026-11-22T17:00:00Z', estado: 'cancelada', precio: 150, cancelada_por: 'cliente' },
    ]);
    if (tabla === 'pagos') return Response.json([{ cita_id: 'a5' }]); // a5 se liberó por no pagar: no es falta
    return Response.json([]);
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Directorio de clientes', () => {
  it('lista con visitas, faltas, gasto y próxima cita', async () => {
    simular();
    const res = await app.request('/api/agenda/clientes', { headers: auth }, env);
    expect(res.status).toBe(200);
    const { clientes }: any = await res.json();
    expect(clientes.find((c: any) => c.id === 'c1')).toMatchObject({ visitas: 2, faltas: 0, gastado: 350, ultima: '2026-11-20T17:00:00Z', proxima: futuro });
    expect(clientes.find((c: any) => c.id === 'c2')).toMatchObject({ visitas: 0, faltas: 1, anticipo: 'siempre' });
  });

  it('exporta CSV (la ruta no choca con la ficha /:id)', async () => {
    simular();
    const res = await app.request('/api/agenda/clientes/exportar', { headers: auth }, env);
    expect(res.status).toBe(200);
    const t = await res.text();
    expect(t).toContain('Luis Martínez');
    expect(t).toContain('Siempre');
  });

  it('alta valida teléfono y avisa si ya existe', async () => {
    const ins: any[] = [];
    simular(ins);
    const post = (b: unknown) => app.request('/api/agenda/clientes', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(b) }, env);
    expect((await post({ nombre: 'Ana', telefono: '123' })).status).toBe(400);
    expect((await post({ nombre: 'Ana', telefono: '33 0000 0000' })).status).toBe(409);
    expect((await post({ nombre: '  Ana   López ', telefono: '+52 1 33 1111 2222', email: 'ANA@X.MX' })).status).toBe(201);
    expect(ins[0]).toMatchObject({ nombre: 'Ana López', telefono: '3311112222', email: 'ana@x.mx' });
  });

  it('sin sesión no se ve', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ msg: 'bad jwt' }, { status: 401 }));
    expect((await app.request('/api/agenda/clientes', { headers: auth }, env)).status).toBe(401);
  });
});
