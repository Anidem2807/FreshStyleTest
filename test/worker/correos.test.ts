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
  it('lleva la hora apartada, hasta cuándo se guarda, el enlace del turno y el de salir de la lista', async () => {
    const { correoEspera } = await import('../../src/worker/lib/correos');
    const enviados: { subject: string; html: string; to: string[] }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: RequestInit) => { enviados.push(JSON.parse(String(init.body))); return new Response('{}'); }) as typeof fetch;
    try {
      const env = { RESEND_API_KEY: 're_x', CORREO_REMITENTE: 'citas@x', APP_URL: 'https://app', ZONA_HORARIA: 'America/Mexico_City' } as never;
      const ok = await correoEspera(env, 'a@x.mx', { nombre: '<b>Ana', servicio: 'Corte', barbero: 'Aarón', inicio: '2027-01-04T17:00:00Z', vence: '2027-01-04T15:45:00Z', oferta: 'of', lista: 'tk' });
      expect(ok).toBe(true);
      expect(enviados[0].to).toEqual(['a@x.mx']);
      expect(enviados[0].html).toContain('https://app/lugar/of');
      expect(enviados[0].html).toContain('espera=tk');
      expect(enviados[0].html).toContain('Corte con Aarón');
      expect(enviados[0].html).toMatch(/hasta las <b>9:45.*de hoy/);
      expect(enviados[0].html).not.toContain('<b>Ana');
      expect(enviados[0].subject).toMatch(/Lunes, 4 de enero/);
    } finally {
      globalThis.fetch = original;
    }
  });
});
