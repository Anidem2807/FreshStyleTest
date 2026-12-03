import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/worker/index';
import { firmaMetaValida, limpiar, respuestasDe, waConfirmacion, waRecordatorio } from '../../src/worker/lib/whatsapp';
import { avisarRecordatorio } from '../../src/worker/lib/avisos';

const base = { APP_URL: 'https://app', ZONA_HORARIA: 'America/Mexico_City', CORREO_REMITENTE: 'citas@x' };
const conWa = { ...base, WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_ID: '123' } as never;
const TOKEN = '0b9f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const cita = { token: TOKEN, inicio: '2027-01-04T17:00:00Z', fin: '2027-01-04T17:45:00Z', cliente: 'Ana López', email: 'a@x.mx', telefono: '3312345678', servicio: 'Corte', precio: 150, direccion: 'Calle 1\nCentro' };

async function firmar(secreto: string, cuerpo: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 'sha256=' + [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(cuerpo)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

afterEach(() => vi.unstubAllGlobals());

describe('WhatsApp', () => {
  it('sin token no llama a Meta y no falla', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await waConfirmacion(base as never, cita)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('confirmación: plantilla es_MX al 52 + 10 dígitos, parámetros limpios y token en el botón', async () => {
    const f = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', f);
    expect(await waConfirmacion(conWa, cita)).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v23.0/123/messages');
    const b = JSON.parse(String(init.body));
    expect(b.to).toBe('523312345678');
    expect(b.template).toMatchObject({ name: 'cita_agendada', language: { code: 'es_MX' } });
    const [cuerpo, boton] = b.template.components;
    expect(cuerpo.parameters.map((p: { text: string }) => p.text)).toEqual(['Ana', expect.stringMatching(/^Lunes, 4 de enero/), expect.stringMatching(/^11:00/), 'Corte', 'Calle 1 Centro']);
    expect(boton).toMatchObject({ sub_type: 'url', index: '0', parameters: [{ text: TOKEN }] });
  });

  it('recordatorio con botones; si WhatsApp falla, sale el correo', async () => {
    const llamadas: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit) => {
      llamadas.push(u);
      if (u.includes('graph.facebook.com')) {
        const b = JSON.parse(String(init.body));
        expect(b.template.components.slice(1).map((x: { parameters: { payload: string }[] }) => x.parameters[0].payload)).toEqual([`confirmar:${TOKEN}`, `cancelar:${TOKEN}`]);
        return new Response('{"error":{}}', { status: 400 });
      }
      return new Response('{}');
    }));
    expect(await avisarRecordatorio({ ...(conWa as object), RESEND_API_KEY: 're' } as never, cita)).toBe(true);
    expect(llamadas.map((u) => new URL(u).host)).toEqual(['graph.facebook.com', 'api.resend.com']);
  });

  it('recordatorio por WhatsApp no manda también correo', async () => {
    const f = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', f);
    expect(await waRecordatorio(conWa, cita)).toBe(true);
    expect(await avisarRecordatorio({ ...(conWa as object), RESEND_API_KEY: 're' } as never, cita)).toBe(true);
    expect(f).toHaveBeenCalledTimes(2); // una por cada llamada, ninguna a Resend
  });

  it('limpia parámetros que Meta rechazaría', () => {
    expect(limpiar('a\n\tb     c')).toBe('a b c');
    expect(limpiar('   ')).toBe('-');
  });

  it('lee los botones tocados y descarta lo demás', () => {
    const cuerpo = { entry: [{ changes: [{ value: { messages: [
      { from: '5213312345678', type: 'button', button: { payload: `confirmar:${TOKEN}`, text: 'Confirmar' } },
      { from: '5213312345678', type: 'text', text: { body: 'hola' } },
      { from: '5213312345678', type: 'button', button: { payload: 'otra cosa' } },
      { from: '523312345678', type: 'interactive', interactive: { button_reply: { id: `cancelar:${TOKEN}` } } },
    ] } }] }] };
    expect(respuestasDe(cuerpo)).toEqual([
      { de: '5213312345678', accion: 'confirmar', token: TOKEN },
      { de: '523312345678', accion: 'cancelar', token: TOKEN },
    ]);
    expect(respuestasDe(null)).toEqual([]);
  });

  it('firma de Meta: acepta la buena y rechaza alterada', async () => {
    const cuerpo = '{"entry":[]}';
    const f = await firmar('secreto', cuerpo);
    expect(await firmaMetaValida('secreto', cuerpo, f)).toBe(true);
    expect(await firmaMetaValida('secreto', cuerpo + ' ', f)).toBe(false);
    expect(await firmaMetaValida('secreto', cuerpo, undefined)).toBe(false);
  });

  it('webhook: verificación con la palabra correcta y rechazo sin firma', async () => {
    const env = { ...base, WHATSAPP_VERIFY_TOKEN: 'palabra', WHATSAPP_APP_SECRET: 'secreto' } as never;
    const ok = await app.request('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=palabra&hub.challenge=42', {}, env);
    expect(await ok.text()).toBe('42');
    const mal = await app.request('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=otra&hub.challenge=42', {}, env);
    expect(mal.status).toBe(403);
    const sinFirma = await app.request('/api/whatsapp/webhook', { method: 'POST', body: '{}' }, env);
    expect(sinFirma.status).toBe(401);
    // Sin configurar: responde 200 y no hace nada.
    const nada = await app.request('/api/whatsapp/webhook', { method: 'POST', body: '{}' }, base as never);
    expect(nada.status).toBe(200);
  });
});
