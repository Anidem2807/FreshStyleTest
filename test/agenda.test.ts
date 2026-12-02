import { describe, expect, it } from 'vitest';
import { horariosLibres, sumarDias, diaSemana } from '../src/shared/agenda';

// 2027-01-04 es lunes. México: UTC−6 todo el año.
const LUNES = '2027-01-04';
const H = { abre: '10:00:00', cierra: '19:00:00' };
const antes = new Date('2027-01-01T00:00:00Z');
const hora = (iso: string) => new Date(Date.parse(iso) - 6 * 3600e3).toISOString().slice(11, 16);

describe('horarios libres', () => {
  it('cada 15 min y el servicio cabe antes de cerrar', () => {
    const l = horariosLibres({ dia: LUNES, horario: H, duracion: 45, ahora: antes });
    expect(hora(l[0])).toBe('10:00');
    expect(hora(l[1])).toBe('10:15');
    expect(hora(l.at(-1)!)).toBe('18:15');
  });

  it('día cerrado no tiene horarios', () => {
    expect(horariosLibres({ dia: LUNES, horario: null, duracion: 45, ahora: antes })).toEqual([]);
  });

  it('respeta citas y bloqueos (Snoop aparta su comida con un bloqueo)', () => {
    const l = horariosLibres({
      dia: LUNES, horario: H, duracion: 45, ahora: antes,
      ocupados: [
        { inicio: '2027-01-04T17:00:00Z', fin: '2027-01-04T17:45:00Z' }, // cita 11:00–11:45
        { inicio: '2027-01-04T20:00:00Z', fin: '2027-01-04T21:00:00Z' }, // comida 14:00–15:00
      ],
    }).map(hora);
    expect(l).toContain('10:15'); // termina 11:00 justo
    expect(l).not.toContain('10:30'); // chocaría con la cita
    expect(l).toContain('11:45');
    expect(l).not.toContain('13:30');
    expect(l).toContain('13:15');
    expect(l).toContain('15:00');
  });

  it('un bloqueo de varios días cierra todo el día', () => {
    expect(horariosLibres({ dia: LUNES, horario: H, duracion: 45, ahora: antes, ocupados: [{ inicio: '2027-01-03T06:00:00Z', fin: '2027-01-06T06:00:00Z' }] })).toEqual([]);
  });

  it('no deja reservar con menos de una hora', () => {
    const l = horariosLibres({ dia: LUNES, horario: H, duracion: 45, ahora: new Date('2027-01-04T17:05:00Z') }).map(hora); // 11:05
    expect(l[0]).toBe('12:15');
  });

  it('descansos fijos por día', () => {
    const l = horariosLibres({ dia: LUNES, horario: H, duracion: 30, ahora: antes, descansos: [{ dia: 1, inicio: '14:00', fin: '15:00' }] }).map(hora);
    expect(l).not.toContain('14:00');
    expect(l).toContain('13:30');
  });

  it('fechas', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(diaSemana(LUNES)).toBe(1);
  });
});


describe('horas fijas de inicio', () => {
  it('sin lista: una cada hora desde que abre, y el servicio debe caber antes de cerrar', async () => {
    const { turnosDelDia } = await import('../src/shared/agenda');
    const t = turnosDelDia(H);
    expect(t[0]).toBe('10:00');
    expect(t.at(-1)).toBe('18:00');
    const l = horariosLibres({ dia: LUNES, horario: H, duracion: 90, ahora: antes, turnos: t });
    expect(l.map(hora)).toEqual(['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00']);
  });
  it('con lista: solo esas horas, sin las ocupadas ni fuera del horario', () => {
    const ocupada = { inicio: '2027-01-04T17:00:00Z', fin: '2027-01-04T18:30:00Z' }; // 11:00 a 12:30
    const l = horariosLibres({ dia: LUNES, horario: H, duracion: 45, ahora: antes, turnos: ['12:00', '10:00', '11:00', '13:30', '20:00'], ocupados: [ocupada] });
    expect(l.map(hora)).toEqual(['10:00', '13:30']);
  });
});
