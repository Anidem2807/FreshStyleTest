import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';
import { firmaValida, montoAnticipo } from '../../src/worker/lib/mercadopago';
import { tocaAnticipo, type AjusteAnticipo } from '../../src/worker/routes/pagos';

const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  APP_URL: 'https://snoopstyle.jep.digital', ZONA_HORARIA: 'America/Mexico_City',
  MP_ACCESS_TOKEN: 'APP_USR-prueba', MP_WEBHOOK_SECRET: 'secreto-de-prueba',
} as any;

async function firmar(secreto: string, manifiesto: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(manifiesto)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

afterEach(() => vi.unstubAllGlobals());

describe('Mercado Pago', () => {
  it('monto del anticipo: porcentaje o fijo, nunca más que el precio ni menos de $10', () => {
    expect(montoAnticipo(150, { tipo: 'porcentaje', valor: 50 })).toBe(75);
    expect(montoAnticipo(150, { tipo: 'monto', valor: 100 })).toBe(100);
    expect(montoAnticipo(150, { tipo: 'monto', valor: 400 })).toBe(150);
    expect(montoAnticipo(15, { tipo: 'porcentaje', valor: 10 })).toBe(10);
  });

  it('a quién se le pide: nuevos, con faltas, todos, y la marca del cliente gana', () => {
    const reglas: AjusteAnticipo = { activo: true, tipo: 'porcentaje', valor: 50, minutos: 20, para: 'reglas', nuevos: true, faltas: 2 };
    expect(tocaAnticipo(reglas, null, { visitas: 0, faltas: 0 })).toBe(true); // nuevo
    expect(tocaAnticipo(reglas, null, { visitas: 3, faltas: 1 })).toBe(false); // conocido y cumplido
    expect(tocaAnticipo(reglas, null, { visitas: 3, faltas: 2 })).toBe(true); // ya juntó faltas
    expect(tocaAnticipo({ ...reglas, nuevos: false }, null, { visitas: 0, faltas: 0 })).toBe(false);
    expect(tocaAnticipo({ ...reglas, faltas: 0 }, null, { visitas: 3, faltas: 9 })).toBe(false);
    expect(tocaAnticipo(reglas, 'nunca', { visitas: 0, faltas: 5 })).toBe(false);
    expect(tocaAnticipo(reglas, 'siempre', { visitas: 9, faltas: 0 })).toBe(true);
    expect(tocaAnticipo({ ...reglas, para: 'todos' }, null, { visitas: 9, faltas: 0 })).toBe(true);
  });

  it('firma del webhook: acepta la buena, rechaza alterada o vieja', async () => {
    const ts = String(Date.now());
    const v1 = await firmar('s3cr3t', `id:123456;request-id:req-1;ts:${ts};`);
    expect(await firmaValida('s3cr3t', `ts=${ts},v1=${v1}`, 'req-1', '123456')).toBe(true);
    expect(await firmaValida('s3cr3t', `ts=${ts},v1=${v1}`, 'req-2', '123456')).toBe(false);
    expect(await firmaValida('otro', `ts=${ts},v1=${v1}`, 'req-1', '123456')).toBe(false);
    expect(await firmaValida('s3cr3t', undefined, 'req-1', '123456')).toBe(false);
    const viejo = String(Date.now() - 60 * 60e3);
    expect(await firmaValida('s3cr3t', `ts=${viejo},v1=${await firmar('s3cr3t', `id:123456;request-id:req-1;ts:${viejo};`)}`, 'req-1', '123456')).toBe(false);
  });

  it('webhook sin firma válida responde 401 y no toca nada', async () => {
    const llamadas: string[] = [];
    vi.stubGlobal('fetch', async (i: RequestInfo | URL) => { llamadas.push(String(i instanceof Request ? i.url : i)); return Response.json({}); });
    const res = await app.request('/api/mercadopago/webhook?type=payment&data.id=99', { method: 'POST', body: '{}', headers: { 'x-signature': 'ts=1,v1=abc' } }, env);
    expect(res.status).toBe(401);
    expect(llamadas).toEqual([]);
  });

  it('webhook con pago aprobado confirma la cita', async () => {
    const pagoId = '9b1d2c3e-0000-4000-8000-000000000001';
    const cambios: { tabla: string; body: any }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const url = new URL(req ? req.url : String(input));
      const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
      if (url.hostname === 'api.mercadopago.com')
        return Response.json({ id: 99, status: 'approved', external_reference: pagoId, transaction_amount: 75, payment_type_id: 'credit_card', date_approved: '2026-12-02T18:00:00Z' });
      const tabla = url.pathname.replace('/rest/v1/', '');
      if (metodo === 'PATCH') { cambios.push({ tabla, body: JSON.parse(String(init?.body ?? (req ? await req.text() : '{}'))) }); return new Response(null, { status: 204 }); }
      if (tabla === 'pagos') return Response.json({ id: pagoId, cita_id: 'c1', monto: '75.00', estado: 'pendiente' });
      if (tabla === 'citas') return Response.json({ id: 'c1', token: 't', inicio: '2026-12-03T17:00:00Z', fin: '2026-12-03T17:45:00Z', estado: 'pendiente', precio: 150, correo_confirmacion_en: null, servicios: { nombre: 'Corte' }, clientes: { nombre: 'Luis', email: null } });
      if (tabla === 'sucursales') return Response.json({ direccion: 'Marina Mazatlán 892' });
      return Response.json([]);
    });
    const ts = String(Date.now());
    const v1 = await firmar(env.MP_WEBHOOK_SECRET, `id:99;request-id:r1;ts:${ts};`);
    const res = await app.request('/api/mercadopago/webhook?type=payment&data.id=99', { method: 'POST', body: JSON.stringify({ type: 'payment', data: { id: '99' } }), headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'r1' } }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ estado: 'aprobado' });
    expect(cambios.find((x) => x.tabla === 'pagos')?.body).toMatchObject({ estado: 'aprobado', mp_pago: '99', metodo: 'credit_card' });
    expect(cambios.find((x) => x.tabla === 'citas')?.body).toMatchObject({ estado: 'confirmada' });
  });

  it('al marcar Atendido registra el anticipo y el resto con su método y propina', async () => {
    const citaId = '5f0c1a2b-0000-4000-8000-0000000000c1';
    const insertados: any[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const url = new URL(req ? req.url : String(input));
      const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
      if (url.pathname === '/auth/v1/user') return Response.json({ id: 'b1', aud: 'authenticated' });
      const tabla = url.pathname.replace('/rest/v1/', '');
      if (tabla === 'perfiles') return Response.json({ id: 'b1', nombre: 'Snoop', rol: 'barbero', sucursal_id: null, punto_venta: 'Sucursal', activo: true, permisos: [] });
      if (tabla === 'cobros' && metodo === 'POST') { insertados.push(...JSON.parse(String(init?.body ?? (req ? await req.text() : '[]')))); return new Response(null, { status: 201 }); }
      if (metodo !== 'GET') return new Response(null, { status: 204 });
      if (tabla === 'citas') return Response.json({ id: citaId, token: 't', inicio: '2026-12-02T17:00:00Z', fin: '2026-12-02T17:45:00Z', estado: 'confirmada', precio: 150, notas: '', origen: 'web', servicio_id: 's1', cliente_id: 'c1', barbero_id: 'b1', servicios: { nombre: 'Corte', duracion_min: 45 }, clientes: { nombre: 'Luis', telefono: '3312345678', email: null, sin_correos: false } });
      if (tabla === 'pagos') return Response.json({ monto: '75.00' });
      return Response.json([]);
    });
    const res = await app.request(`/api/agenda/citas/${citaId}`, { method: 'PATCH', headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' }, body: JSON.stringify({ estado: 'completada', cobro: { metodo: 'Tarjeta', propina: 20 } }) }, env);
    expect(res.status).toBe(200);
    expect(insertados).toEqual([
      expect.objectContaining({ cita_id: citaId, monto: 75, metodo: 'Mercado Pago' }),
      expect.objectContaining({ cita_id: citaId, monto: 75, propina: 20, metodo: 'Tarjeta' }),
    ]);
  });
});
