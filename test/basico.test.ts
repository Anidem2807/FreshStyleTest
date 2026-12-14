import { describe, expect, it } from 'vitest';
import { GIROS, giroPorId } from '../src/shared/giros';
import { PLANES } from '../src/shared/planes';
import { aSlug, slugValido } from '../src/shared/tipos';
import { horariosLibres } from '../src/shared/agenda';
import { textoSobre } from '../src/web/tema';

describe('catálogos', () => {
  it('cada giro trae servicios válidos y colores hex', () => {
    for (const g of GIROS) {
      expect(g.servicios.length).toBeGreaterThan(0);
      for (const s of g.servicios) expect(s.duracion).toBeGreaterThanOrEqual(5);
      for (const c of Object.values(g.colores)) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(giroPorId('no-existe').id).toBe('otro');
  });
  it('planes ordenados por precio', () => {
    expect(PLANES.map((p) => p.precio)).toEqual([...PLANES.map((p) => p.precio)].sort((a, b) => a - b));
  });
});

describe('slugs', () => {
  it('quita acentos y espacios', () => {
    expect(aSlug('Barbería Zapopan #1')).toBe('barberia-zapopan-1');
    expect(slugValido('barberia-zapopan-1')).toBe(true);
    expect(slugValido('-mal')).toBe(false);
  });
});

describe('agenda', () => {
  it('respeta citas ocupadas', () => {
    const l = horariosLibres({ dia: '2030-01-07', horario: { abre: '10:00', cierra: '12:00' }, duracion: 60, ocupados: [{ inicio: '2030-01-07T16:00:00.000Z', fin: '2030-01-07T17:00:00.000Z' }], ahora: new Date('2030-01-01'), paso: 60 });
    expect(l).toEqual(['2030-01-07T17:00:00.000Z']);
  });
});

describe('contraste', () => {
  it('texto blanco sobre café, oscuro sobre beige', () => {
    expect(textoSobre('#5b4636')).toBe('#ffffff');
    expect(textoSobre('#f6efe6')).toBe('#1d1a17');
  });
});
