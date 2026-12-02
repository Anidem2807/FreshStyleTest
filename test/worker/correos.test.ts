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
