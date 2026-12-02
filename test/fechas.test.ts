import { describe, expect, it } from 'vitest';
import { diaEn, inicioDelDia } from '../src/shared/fechas';

describe('fechas en México', () => {
  it('el día empieza a las 06:00 UTC (México no tiene horario de verano desde 2022)', () => {
    expect(inicioDelDia('2026-12-02')).toBe('2026-12-02T06:00:00.000Z');
    expect(inicioDelDia('2026-07-15')).toBe('2026-07-15T06:00:00.000Z');
  });
  it('las 20:00 de México ya son el día siguiente en UTC, pero siguen siendo hoy', () => {
    expect(diaEn(new Date('2026-12-03T02:00:00Z'))).toBe('2026-12-02');
  });
});
