import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';

const base = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  APP_URL: 'https://snoopstyle.jep.digital', ZONA_HORARIA: 'America/Mexico_City',
} as any;
const conCaptcha = { ...base, TURNSTILE_SITE_KEY: 'sitio', TURNSTILE_SECRET_KEY: 'secreto' };

let verificaciones: FormData[] = [];
function simular(exito: boolean | 'caido') {
  verificaciones = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('siteverify')) {
      verificaciones.push(init!.body as FormData);
      if (exito === 'caido') throw new Error('sin red');
      return Response.json({ success: exito });
    }
    return Response.json([]); // Supabase: nada (el servicio no existe → 400 de la ruta)
  });
}
afterEach(() => vi.unstubAllGlobals());

const enviar = (env: any, headers: Record<string, string> = {}) =>
  app.request('/api/lista-espera', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' }, env);

describe('Captcha Turnstile', () => {
  it('sin llaves no pide nada', async () => {
    simular(false);
    expect((await enviar(base)).status).toBe(400); // pasa directo a validar los datos
    expect(verificaciones).toHaveLength(0);
  });

  it('con llaves rechaza sin token o con token inválido', async () => {
    simular(false);
    expect((await enviar(conCaptcha)).status).toBe(403);
    expect(verificaciones).toHaveLength(0);
    const r = await enviar(conCaptcha, { 'X-Captcha': 'malo', 'CF-Connecting-IP': '1.2.3.4' });
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ captcha: true });
    expect(verificaciones[0].get('secret')).toBe('secreto');
    expect(verificaciones[0].get('remoteip')).toBe('1.2.3.4');
  });

  it('con token válido deja pasar, también en /citas', async () => {
    simular(true);
    expect((await enviar(conCaptcha, { 'X-Captcha': 'bueno' })).status).toBe(400);
    const citas = await app.request('/api/citas', { method: 'POST', headers: { 'X-Captcha': 'bueno' }, body: '{"sitio":"x"}' }, conCaptcha);
    expect(citas.status).toBe(200);
  });

  it('si Cloudflare no responde, no bloquea la reserva', async () => {
    simular('caido');
    expect((await enviar(conCaptcha, { 'X-Captcha': 'x' })).status).toBe(400);
  });

  it('/config solo da la llave del sitio cuando el Worker puede validar', async () => {
    simular(true);
    expect(await (await app.request('/api/config', {}, base)).json()).toMatchObject({ captchaSitio: null, captchaEntrar: null });
    expect(await (await app.request('/api/config', {}, { ...base, TURNSTILE_SITE_KEY: 'sitio' })).json()).toMatchObject({ captchaSitio: null, captchaEntrar: 'sitio' });
    expect(await (await app.request('/api/config', {}, conCaptcha)).json()).toMatchObject({ captchaSitio: 'sitio' });
  });
});
