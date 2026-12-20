import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';
import { avisarEquipo, avisoCitaNueva, b64url, cifrar, desdeB64url, endpointValido, firmaVapid, type Vapid } from '../../src/worker/lib/push';

// Avisos al celular (Web Push): cifrado RFC 8291, firma VAPID y a quién le llega cada aviso.
const env = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://somosstyle.com', ZONA_HORARIA: 'America/Mexico_City' } as any;
const enc = new TextEncoder();
const hmac = async (k: Uint8Array, d: Uint8Array) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), d));
const unir = (...p: Uint8Array[]) => { const r = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { r.set(x, i); i += x.length; } return r; };

/** Lo que hace el navegador al recibir el aviso: descifrar con su llave privada. */
async function descifrar(body: Uint8Array, privada: CryptoKey, uaPublica: Uint8Array, auth: Uint8Array) {
  const sal = body.slice(0, 16);
  const idlen = body[20];
  const asPublica = body.slice(21, 21 + idlen);
  const as = await crypto.subtle.importKey('raw', asPublica, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: as } as any, privada, 256));
  const ikm = await hmac(await hmac(auth, ecdh), unir(enc.encode('WebPush: info\0'), uaPublica, asPublica, new Uint8Array([1])));
  const prk = await hmac(sal, ikm);
  const cek = (await hmac(prk, unir(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, unir(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const claro = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, k, body.slice(21 + idlen)));
  expect(claro[claro.length - 1]).toBe(2);
  return new TextDecoder().decode(claro.slice(0, -1));
}

async function celular() {
  const par = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const publica = new Uint8Array((await crypto.subtle.exportKey('raw', par.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { privada: par.privateKey, publica, auth, p256dh: b64url(publica), authB64: b64url(auth) };
}

async function vapid(): Promise<Vapid> {
  const par = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return { privada: (await crypto.subtle.exportKey('jwk', par.privateKey)) as JsonWebKey, publica: b64url((await crypto.subtle.exportKey('raw', par.publicKey)) as ArrayBuffer) };
}

afterEach(() => vi.unstubAllGlobals());

describe('Cifrado y firma', () => {
  it('el celular descifra el aviso', async () => {
    const c = await celular();
    const body = await cifrar('{"titulo":"Nueva cita · Juan"}', c.p256dh, c.authB64);
    expect(await descifrar(body, c.privada, c.publica, c.auth)).toBe('{"titulo":"Nueva cita · Juan"}');
  });

  it('la firma VAPID se valida con la llave pública', async () => {
    const v = await vapid();
    const h = await firmaVapid('https://fcm.googleapis.com/fcm/send/abc', v, 'https://somosstyle.com', Date.parse('2026-12-20T00:00:00Z'));
    const [, jwt, k] = h.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(v.publica);
    const [cab, datos, firma] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(desdeB64url(datos)))).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://somosstyle.com' });
    const llave = await crypto.subtle.importKey('raw', desdeB64url(v.publica), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, llave, desdeB64url(firma), enc.encode(`${cab}.${datos}`))).toBe(true);
  });

  it('solo manda a servicios de avisos de los navegadores', () => {
    expect(endpointValido('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(endpointValido('https://web.push.apple.com/QGx')).toBe(true);
    expect(endpointValido('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(endpointValido('https://wns2-bl2p.notify.windows.com/w/?token=x')).toBe(true);
    expect(endpointValido('http://fcm.googleapis.com/x')).toBe(false);
    expect(endpointValido('https://evil.com/fcm.googleapis.com')).toBe(false);
    expect(endpointValido('https://push.apple.com.evil.com/x')).toBe(false);
    expect(endpointValido('https://fcm.googleapis.com:8443/x')).toBe(false);
  });

  it('texto del aviso', () => {
    const a = avisoCitaNueva('America/Mexico_City', { cliente: 'Juan Pérez', servicio: 'Corte', inicio: '2026-12-22T16:00:00Z', barbero: 'Aarón López', token: 't1' }, 'b1');
    expect(a(true).titulo).toBe('Nueva cita · Juan Pérez');
    expect(a(true).cuerpo).toMatch(/^Corte · mar 22 de dic, 10:00\sam$/);
    expect(a(true).cuerpo).not.toContain('Aarón');
    expect(a(false).cuerpo).toMatch(/con Aarón$/);
    expect(a(true).url).toBe('/equipo/agenda?dia=2026-12-22&barbero=b1');
    expect(avisoCitaNueva('America/Mexico_City', { cliente: 'Juan', servicio: 'Corte', inicio: '2026-12-22T16:00:00Z' }, undefined, 'Cita cancelada')(true).titulo).toBe('Cita cancelada · Juan');
  });
});

const SNOOP = '11111111-0000-4000-8000-000000000001';
const AARON = '22222222-0000-4000-8000-000000000002';
const CHEKE = '33333333-0000-4000-8000-000000000003';

describe('A quién le llega', () => {
  it('al barbero de la cita y al admin que pidió todas; borra las suscripciones vencidas', async () => {
    const c = await celular();
    const v = await vapid();
    const sus = (endpoint: string, perfil_id: string, todas: boolean, rol: string) => ({ endpoint, perfil_id, todas, p256dh: c.p256dh, auth: c.authB64, perfiles: { activo: true, rol } });
    const enviados: string[] = [];
    const borrados: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const url = new URL(req ? req.url : String(input));
      const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
      if (url.hostname === 'fcm.googleapis.com') {
        enviados.push(url.pathname);
        const texto = await descifrar(new Uint8Array(init!.body as Uint8Array), c.privada, c.publica, c.auth);
        expect(JSON.parse(texto).titulo).toBe('Nueva cita · Ana');
        return new Response(null, { status: url.pathname.includes('vieja') ? 410 : 201 });
      }
      const tabla = url.pathname.replace('/rest/v1/', '');
      if (tabla === 'push_vapid') return Response.json({ publica: v.publica, privada: v.privada });
      if (tabla === 'push_suscripciones' && metodo === 'DELETE') { borrados.push(url.searchParams.get('endpoint')!); return new Response(null, { status: 204 }); }
      if (tabla === 'push_suscripciones' && metodo === 'GET')
        return Response.json([
          sus('https://fcm.googleapis.com/aaron', AARON, false, 'vendedor'),
          sus('https://fcm.googleapis.com/aaron-vieja', AARON, false, 'vendedor'),
          sus('https://fcm.googleapis.com/cheke', CHEKE, true, 'admin'),
          sus('https://fcm.googleapis.com/vendedor-todas', SNOOP, true, 'vendedor'), // "todas" sin ser admin: no
        ]);
      return new Response(null, { status: 204 });
    });
    const n = await avisarEquipo(env, (await import('../../src/worker/lib/supabase')).supabaseAdmin(env), AARON,
      avisoCitaNueva('America/Mexico_City', { cliente: 'Ana', servicio: 'Corte', inicio: '2026-12-22T16:00:00Z', barbero: 'Aarón' }));
    expect(n).toBe(2);
    expect(enviados.sort()).toEqual(['/aaron', '/aaron-vieja', '/cheke']);
    expect(borrados).toEqual(['eq.https://fcm.googleapis.com/aaron-vieja']);
  });

  it('sin la tabla todavía, no avisa y no falla', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ code: 'PGRST205', message: 'no existe' }, { status: 404 }));
    const n = await avisarEquipo(env, (await import('../../src/worker/lib/supabase')).supabaseAdmin(env), AARON, () => ({ titulo: 'x', cuerpo: 'y', url: '/' }));
    expect(n).toBe(0);
  });
});

describe('Activar avisos', () => {
  const PERFIL = (rol: string) => ({ id: AARON, nombre: 'Aarón', rol, permisos: ['barbero'], activo: true, sucursal_id: null, punto_venta: 'x' });
  function simular(rol: string, guardado: unknown[]) {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const url = new URL(req ? req.url : String(input));
      if (url.pathname === '/auth/v1/user') return Response.json({ id: AARON, aud: 'authenticated' });
      const tabla = url.pathname.replace('/rest/v1/', '');
      if (tabla === 'perfiles') return Response.json(PERFIL(rol));
      if (tabla === 'push_suscripciones') { guardado.push(JSON.parse(String(init?.body ?? (req ? await req.text() : '{}')))); return new Response(null, { status: 201 }); }
      return Response.json([]);
    });
  }
  const cuerpo = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) }, todas: true };
  const req = { method: 'POST', headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) };

  it('un barbero no admin solo recibe las suyas aunque pida todas', async () => {
    const guardado: any[] = [];
    simular('vendedor', guardado);
    const res = await app.request('/api/avisos/suscripcion', req, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ activa: true, todas: false });
    expect(guardado[0]).toMatchObject({ perfil_id: AARON, todas: false, endpoint: cuerpo.endpoint });
  });

  it('un admin puede pedir las de todos', async () => {
    const guardado: any[] = [];
    simular('admin', guardado);
    const res = await app.request('/api/avisos/suscripcion', req, env);
    expect(await res.json()).toEqual({ activa: true, todas: true });
  });

  it('rechaza direcciones que no son de un navegador', async () => {
    simular('admin', []);
    const res = await app.request('/api/avisos/suscripcion', { ...req, body: JSON.stringify({ ...cuerpo, endpoint: 'https://mi-servidor.com/x' }) }, env);
    expect(res.status).toBe(400);
  });
});
