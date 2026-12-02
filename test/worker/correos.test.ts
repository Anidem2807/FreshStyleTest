import { describe, expect, it } from 'vitest';
import { enlaceCalendario, fechaLarga } from '../../src/worker/lib/correos';

describe('correos', () => {
  it('fecha legible en México y enlace a calendario', () => {
    const f = fechaLarga('2027-01-04T17:00:00Z', 'America/Mexico_City');
    expect(f.fecha).toMatch(/^Lunes, 4 de enero/);
    expect(f.hora).toMatch(/^11:00/);
    const url = enlaceCalendario({ token: 't', inicio: '2027-01-04T17:00:00.000Z', fin: '2027-01-04T17:45:00.000Z', cliente: 'Ana', email: null, servicio: 'Corte', precio: 150, direccion: 'X' });
    expect(url).toContain('dates=20270104T170000Z%2F20270104T174500Z');
  });
});

describe('correo de lista de espera', () => {
  it('lleva el servicio y el día para reservar, y el enlace para salir de la lista', async () => {
    const { correoEspera } = await import('../../src/worker/lib/correos');
    const enviados: { subject: string; html: string; to: string[] }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: RequestInit) => { enviados.push(JSON.parse(String(init.body))); return new Response('{}'); }) as typeof fetch;
    try {
      const env = { RESEND_API_KEY: 're_x', CORREO_REMITENTE: 'citas@x', APP_URL: 'https://app', ZONA_HORARIA: 'America/Mexico_City' } as never;
      const ok = await correoEspera(env, { nombre: 'Ana <b>', email: 'a@x.mx', dia: '2027-01-04', servicio: 'Corte', servicio_id: 's1', token: 'tk', primera: '2027-01-04T17:00:00Z' });
      expect(ok).toBe(true);
      expect(enviados[0].html).toContain('https://app/reservar?servicio=s1&amp;dia=2027-01-04'.replace('&amp;', '&'));
      expect(enviados[0].html).toContain('espera=tk');
      expect(enviados[0].html).not.toContain('<b>,');
      expect(enviados[0].subject).toMatch(/Lunes, 4 de enero/);
    } finally {
      globalThis.fetch = original;
    }
  });
});
