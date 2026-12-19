import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { app } from '../../src/worker/index';
import { guardarCliente } from '../../src/worker/routes/clientes';
import { revisarVentas } from '../../src/worker/routes/ventas';

const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://app' } as never;
afterEach(() => vi.unstubAllGlobals());

/** Simula PostgREST: responde por tabla y guarda lo que se escribe. */
function simular(tablas: Record<string, unknown>) {
  const escrito: { metodo: string; tabla: string; cuerpo: any }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const tabla = url.pathname.replace('/rest/v1/', '');
    const metodo = init?.method ?? 'GET';
    if (metodo !== 'GET') { escrito.push({ metodo, tabla, cuerpo: init?.body ? JSON.parse(String(init.body)) : null }); return Response.json(metodo === 'POST' ? { id: 'nuevo' } : null); }
    return Response.json(tablas[tabla] ?? []);
  }));
  return escrito;
}
const sb = () => createClient('https://demo.supabase.co', 'service', { auth: { persistSession: false } });

describe('Clientes desde la reserva pública', () => {
  it('no cambia nombre ni correo de un cliente que ya existe', async () => {
    const escrito = simular({ clientes: { id: 'c1', email: 'ana@real.mx' } });
    expect(await guardarCliente(sb(), { telefono: '3312345678', nombre: 'Otro', email: 'atacante@x.mx' }, false)).toEqual({ id: 'c1' });
    expect(escrito).toEqual([]);
  });
  it('llena el correo si el cliente no tenía', async () => {
    const escrito = simular({ clientes: { id: 'c1', email: null } });
    await guardarCliente(sb(), { telefono: '3312345678', nombre: 'Ana', email: 'ana@x.mx' }, false);
    expect(escrito).toEqual([{ metodo: 'PATCH', tabla: 'clientes', cuerpo: expect.objectContaining({ email: 'ana@x.mx' }) }]);
    expect(escrito[0].cuerpo.nombre).toBeUndefined();
  });
  it('el panel del barbero sí actualiza los datos', async () => {
    const escrito = simular({ clientes: { id: 'c1', email: 'viejo@x.mx' } });
    await guardarCliente(sb(), { telefono: '3312345678', nombre: 'Ana López', email: 'nuevo@x.mx' }, true);
    expect(escrito[0].cuerpo).toMatchObject({ nombre: 'Ana López', email: 'nuevo@x.mx' });
  });
});

describe('Revisión de ventas', () => {
  const ahora = Date.parse('2026-12-19T18:00:00Z');
  const catalogo = {
    perfumes: [{ id: 'sauvage', precio_base: 160 }],
    precios_perfume: [],
    presentaciones: [{ ml: 16, descuento_relleno: 15 }],
    tabla_precios: [{ precio_base: 160, ml: 16, precio: 90 }],
  };
  const item = { perfume_id: 'sauvage', nombre: 'Sauvage', ml: 16, cantidad: 1, rellenado: false, descuento_relleno: 0 };
  it('una venta a precio de catálogo no deja nota', async () => {
    const escrito = simular(catalogo);
    await revisarVentas(sb(), { id: 'u1', nombre: 'Choko' }, [{ folio: 'A-000001', fecha: '2026-12-19T17:00:00Z', items: [{ ...item, precio_unitario: 90 }] }], ahora);
    expect(escrito).toEqual([]);
  });
  it('precio menor, relleno de más y fecha futura quedan en la bitácora', async () => {
    const escrito = simular(catalogo);
    await revisarVentas(sb(), { id: 'u1', nombre: 'Choko' }, [{ folio: 'A-000002', fecha: '2026-12-20T18:00:00Z', items: [{ ...item, precio_unitario: 50, rellenado: true, descuento_relleno: 40 }] }], ahora);
    expect(escrito).toHaveLength(1);
    expect(escrito[0]).toMatchObject({ tabla: 'bitacora', cuerpo: { accion: 'venta.revisar', detalle: { folio: 'A-000002' } } });
    expect(escrito[0].cuerpo.detalle.motivos).toEqual(['fecha en el futuro', 'Sauvage 16 ml a $50 (catálogo $90)', 'Sauvage: descuento de relleno $40 (máximo $15)']);
  });
});

describe('Encabezados y webhooks', () => {
  it('la API manda encabezados de seguridad', async () => {
    simular({});
    const res = await app.request('/api/salud', {}, env);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });
  it('webhook de WhatsApp con firma falsa no escribe nada', async () => {
    const escrito = simular({});
    const res = await app.request('/api/whatsapp/webhook', { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) }, body: '{"entry":[]}' }, { ...(env as object), WHATSAPP_APP_SECRET: 's' } as never);
    expect(res.status).toBe(401);
    expect(escrito).toEqual([]);
  });
  it('los errores de la base de datos no llegan al navegador', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'relation "servicios" does not exist', code: '42P01' }, { status: 400 })));
    const res = await app.request('/api/servicios', {}, env);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Algo falló en el servidor. Intenta de nuevo.' });
  });
});
