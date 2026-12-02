import { describe, expect, it } from 'vitest';
import { aCsv, mesSiguiente } from '../src/shared/csv';

describe('csv para Sheets', () => {
  it('lleva BOM, comillas cuando hace falta y bloquea fórmulas', () => {
    const t = aCsv([['Nombre', 'Total'], ['Paco, "el bueno"', 160], ['=HYPERLINK("x")', null], ['Línea\nnueva', -5]]);
    expect(t.startsWith('﻿')).toBe(true);
    const lineas = t.slice(1).split('\r\n');
    expect(lineas[1]).toBe('"Paco, ""el bueno""",160');
    expect(lineas[2]).toBe(`"'=HYPERLINK(""x"")",`);
    expect(t).toContain('"Línea\nnueva",-5');
  });
  it('mes siguiente cruza el año', () => {
    expect(mesSiguiente('2026-12')).toBe('2027-01');
    expect(mesSiguiente('2027-01')).toBe('2027-02');
  });
});
