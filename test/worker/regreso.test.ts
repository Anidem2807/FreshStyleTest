import { afterEach, describe, expect, it, vi } from 'vitest';
import { enviarRegresos } from '../../src/worker/routes/agenda';

const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's', APP_URL: 'https://somosstyle.com', ZONA_HORARIA: 'America/Mexico_City', RESEND_API_KEY: 're', CORREO_REMITENTE: 'x@x.mx', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '1' } as any;
const BASE = { cliente_id: 'c1', nombre: 'Ana López', email: 'ana@x.mx', telefono: '3312345678', pidio_whatsapp: true, servicio_id: 's1', servicio: 'Corte', ultima: '2026-12-22T18:00:00Z', token: 'tk' };
const AHORA = new Date('2027-01-12T18:30:00Z');

function simular(fila: object, op: { wa?: number; sinMigracion?: boolean } = {}) {
  const v = { wa: [] as any[], correos: 0, marcas: 0, dias: [] as number[] };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (i: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(i as RequestInfo, init); const u = new URL(req.url);
    if (u.host === 'graph.facebook.com') { v.wa.push(await req.json()); return Response.json({}, { status: op.wa ?? 200 }); }
    if (u.host === 'api.resend.com') { v.correos++; return Response.json({ id: 'x' }); }
    if (u.pathname.includes('/rpc/')) {
      if (op.sinMigracion && u.pathname.endsWith('regresos_pendientes')) return Response.json({ message: 'no existe' }, { status: 404 });
      v.dias.push(((await req.json()) as any).dias); return Response.json([fila]);
    }
    v.marcas++; return new Response(null, { status: 204 });
  });
  return v;
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Recordatorio de regreso a los 21 días', () => {
  it('a quien lo pidió le llega por WhatsApp y no se duplica por correo', async () => {
    const v = simular(BASE);
    expect(await enviarRegresos(env, AHORA)).toBe(1);
    expect(v.dias).toEqual([21]);
    expect(v.wa[0].template.name).toBe('recordatorio_solicitado');
    expect(v.wa[0].template.components[0].parameters.map((p: any) => p.text)).toEqual(['Ana', 'Corte', expect.stringMatching(/22 de diciembre/), '21']);
    expect(v.wa[0].template.components[1].parameters[0].text).toBe('s1');
    expect([v.correos, v.marcas]).toEqual([0, 1]);
  });
  it('si Meta no lo envía, sale por correo', async () => {
    const v = simular(BASE, { wa: 400 });
    expect(await enviarRegresos(env, AHORA)).toBe(1);
    expect([v.wa.length, v.correos, v.marcas]).toEqual([1, 1, 1]);
  });
  it('a quien no lo pidió nunca se le manda WhatsApp', async () => {
    const v = simular({ ...BASE, pidio_whatsapp: false });
    await enviarRegresos(env, AHORA);
    expect([v.wa.length, v.correos]).toEqual([0, 1]);
  });
  it('sin la migración sigue por correo, a los 21 días', async () => {
    const { pidio_whatsapp: _, telefono: __, ...vieja } = BASE;
    const v = simular(vieja, { sinMigracion: true });
    expect(await enviarRegresos(env, AHORA)).toBe(1);
    expect([v.wa.length, v.correos, v.dias]).toEqual([0, 1, [21]]);
  });
});
