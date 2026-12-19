import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  APP_URL: 'https://somosstyle.com', ZONA_HORARIA: 'America/Mexico_City',
  META_APP_ID: '111', WHATSAPP_CONFIG_ID: '222', WHATSAPP_APP_SECRET: 'sec', WHATSAPP_PHONE_ID: 'viejo',
} as any;
const auth = { Authorization: 'Bearer x', 'Content-Type': 'application/json' };

function simular(llamadas: { metodo: string; url: URL; cuerpo?: string }[], rol = 'admin') {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    const cuerpo = init?.body ? String(init.body) : req ? await req.clone().text() : undefined;
    llamadas.push({ metodo, url, cuerpo });
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'a1', aud: 'authenticated' });
    if (url.pathname === '/rest/v1/perfiles') return Response.json({ id: 'a1', nombre: 'Cheke', rol, sucursal_id: null, punto_venta: null, activo: true, permisos: [] });
    if (url.pathname.startsWith('/rest/v1/')) return metodo === 'GET' ? Response.json(null) : new Response(null, { status: 201 });
    if (url.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'negocio' });
    if (url.pathname.endsWith('/phone_numbers')) return Response.json({ data: [{ id: '9991234', display_phone_number: '+52 33 1234 5678', verified_name: 'Renew Style' }] });
    if (url.pathname.endsWith('/smb_app_data')) return Response.json({ messaging_product: 'whatsapp', request_id: 'r-' + JSON.parse(cuerpo!).sync_type });
    if (url.pathname.endsWith('/9991234')) return Response.json({ is_on_biz_app: true, platform_type: 'CLOUD_API', id: '9991234' });
    return Response.json({ success: true });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Alta de WhatsApp con Embedded Signup', () => {
  it('cambia el código por token, suscribe, sincroniza y no registra el número', async () => {
    const ll: { metodo: string; url: URL; cuerpo?: string }[] = [];
    simular(ll);
    const res = await app.request('/api/whatsapp/alta', { method: 'POST', headers: auth, body: JSON.stringify({ code: 'abc', waba_id: '5551234', phone_number_id: '9991234' }) }, env);
    expect(res.status).toBe(200);
    const j = await res.json<any>();
    expect(j).toMatchObject({ ok: true, phoneId: '9991234', cambiarPhoneId: true });
    expect(j.pasos.numero).toEqual({ id: '9991234', nombre: 'Renew Style', terminacion: '5678' });
    const meta = ll.filter((l) => l.url.hostname === 'graph.facebook.com');
    expect(meta[0].url.searchParams.get('client_id')).toBe('111');
    expect(meta[0].url.searchParams.get('code')).toBe('abc');
    expect(meta.some((l) => l.metodo === 'POST' && l.url.pathname.endsWith('/5551234/subscribed_apps'))).toBe(true);
    expect(meta.filter((l) => l.url.pathname.endsWith('/9991234/smb_app_data')).map((l) => JSON.parse(l.cuerpo!).sync_type)).toEqual(['smb_app_state_sync', 'history']);
    expect(meta.some((l) => l.url.pathname.endsWith('/register'))).toBe(false);
    // El token de negocio no se guarda en la base.
    const guardado = ll.filter((l) => l.url.pathname === '/rest/v1/ajustes' && l.metodo === 'POST').map((l) => l.cuerpo).join('');
    expect(guardado).toContain('9991234');
    expect(guardado).not.toContain('negocio');
  });

  it('solo el admin', async () => {
    simular([], 'vendedor');
    const res = await app.request('/api/whatsapp/alta', { method: 'POST', headers: auth, body: JSON.stringify({ code: 'abc', waba_id: '5551234' }) }, env);
    expect(res.status).toBe(403);
  });

  it('sin configuración no arranca', async () => {
    simular([]);
    const res = await app.request('/api/whatsapp/alta', { method: 'POST', headers: auth, body: '{}' }, { ...env, WHATSAPP_CONFIG_ID: undefined });
    expect(res.status).toBe(409);
  });
});
