import { describe, expect, it } from 'vitest';
import { diaInicial, diasVecinos } from '../src/web/agenda/util';
import { espaciosLibres, turnosLibres, horarioDeFecha, horariosLibres, separacionTurnos, sumarDias, diaSemana, turnosDeFecha } from '../src/shared/agenda';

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

describe('horario especial por fecha', () => {
  // 24 dic 2026 es jueves (4). Los jueves normales: 10 a 19, una cada 45 min.
  const semanal = new Map([[4, { abre: '10:00', cierra: '19:00' }]]);
  const turnos = { 4: ['10:00', '10:45', '11:30'] };

  it('gana sobre el horario de la semana solo ese día', () => {
    const esp = new Map([['2026-12-24', { fecha: '2026-12-24', abre: '08:00', cierra: '17:00' }]]);
    expect(horarioDeFecha('2026-12-24', semanal, esp)).toEqual({ abre: '08:00', cierra: '17:00' });
    expect(horarioDeFecha('2026-12-31', semanal, esp)).toEqual({ abre: '10:00', cierra: '19:00' });
  });

  it('cerrado no ofrece horas', () => {
    const esp = new Map([['2026-12-24', { fecha: '2026-12-24', abre: null, cierra: null }]]);
    expect(horarioDeFecha('2026-12-24', semanal, esp)).toBeNull();
    expect(turnosDeFecha('2026-12-24', semanal, turnos, esp)).toEqual([]);
    expect(horariosLibres({ dia: '2026-12-24', horario: horarioDeFecha('2026-12-24', semanal, esp), duracion: 30, ahora: new Date('2026-12-01T00:00:00Z'), turnos: [] })).toEqual([]);
  });

  it('sin horas propias usa la misma separación que su día de la semana desde que abre', () => {
    const esp = new Map([['2026-12-24', { fecha: '2026-12-24', abre: '08:00', cierra: '10:00' }]]);
    expect(turnosDeFecha('2026-12-24', semanal, turnos, esp)).toEqual(['08:00', '08:45', '09:30']);
    expect(turnosDeFecha('2026-12-31', semanal, turnos, esp)).toEqual(['10:00', '10:45', '11:30']);
  });

  it('respeta las horas propias del día especial', () => {
    const esp = new Map([['2026-12-24', { fecha: '2026-12-24', abre: '08:00', cierra: '17:00', turnos: ['09:00', '08:00'] }]]);
    expect(turnosDeFecha('2026-12-24', semanal, turnos, esp)).toEqual(['08:00', '09:00']);
  });

  it('abre un día que normalmente está cerrado', () => {
    const esp = new Map([['2026-12-27', { fecha: '2026-12-27', abre: '10:00', cierra: '14:00' }]]); // domingo
    expect(horarioDeFecha('2026-12-27', semanal, esp)).toEqual({ abre: '10:00', cierra: '14:00' });
    expect(separacionTurnos(undefined)).toBe(60);
  });
});

describe('espacios libres del día', () => {
  const r = (a: string, b: string) => ({ inicio: `${LUNES}T${a}:00-06:00`, fin: `${LUNES}T${b}:00-06:00` });
  const ver = (l: { inicio: string; fin: string }[]) => l.map((x) => `${hora(x.inicio)}-${hora(x.fin)}`);

  it('huecos entre citas y bloqueos, dentro del horario', () => {
    const l = espaciosLibres({ dia: LUNES, horario: H, ahora: antes, ocupados: [r('11:00', '11:45'), r('14:00', '15:00'), r('11:45', '12:30'), r('18:30', '20:00')] });
    expect(ver(l)).toEqual(['10:00-11:00', '12:30-14:00', '15:00-18:30']);
  });

  it('día sin citas es un solo espacio; cerrado no tiene', () => {
    expect(ver(espaciosLibres({ dia: LUNES, horario: H, ahora: antes }))).toEqual(['10:00-19:00']);
    expect(espaciosLibres({ dia: LUNES, horario: null, ahora: antes })).toEqual([]);
  });

  it('hoy empieza en la hora actual y omite huecos muy cortos', () => {
    const ahora = new Date(`${LUNES}T12:03:00-06:00`);
    const l = espaciosLibres({ dia: LUNES, horario: H, ahora, ocupados: [r('11:00', '13:00'), r('13:10', '14:00'), r('16:00', '17:00')] });
    expect(ver(l)).toEqual(['14:00-16:00', '17:00-19:00']);
    expect(espaciosLibres({ dia: LUNES, horario: H, ahora: new Date(`${LUNES}T20:00:00-06:00`) })).toEqual([]);
  });

  it('cita que cruza la apertura o un bloqueo de todo el día', () => {
    expect(ver(espaciosLibres({ dia: LUNES, horario: H, ahora: antes, ocupados: [r('09:30', '10:30')] }))).toEqual(['10:30-19:00']);
    expect(espaciosLibres({ dia: LUNES, horario: H, ahora: antes, ocupados: [{ inicio: `${LUNES}T00:00:00-06:00`, fin: '2027-01-05T00:00:00-06:00' }] })).toEqual([]);
  });
});

describe('turnos libres de 45 min', () => {
  const r = (a: string, b: string) => ({ inicio: `${LUNES}T${a}:00-06:00`, fin: `${LUNES}T${b}:00-06:00` });
  const ver = (l: { inicio: string }[]) => l.map((x) => hora(x.inicio));
  const turnos = ['10:00', '10:45', '11:30', '12:15', '13:00', '13:45', '14:30', '15:15', '16:00', '16:45', '17:30', '18:15'];

  it('un renglón por cada turno libre', () => {
    const l = turnosLibres({ dia: LUNES, horario: H, ahora: antes, turnos, ocupados: [r('10:45', '11:30'), r('13:00', '15:15')] });
    expect(ver(l)).toEqual(['10:00', '11:30', '12:15', '15:15', '16:00', '16:45', '17:30', '18:15']);
    expect(hora(l[0].fin)).toBe('10:45');
  });

  it('sin horas fijas, cada 45 min desde que abre', () => {
    expect(ver(turnosLibres({ dia: LUNES, horario: H, ahora: antes })).slice(0, 3)).toEqual(['10:00', '10:45', '11:30']);
  });

  it('hueco a deshora donde no cabe ninguna hora fija', () => {
    const l = turnosLibres({ dia: LUNES, horario: H, ahora: antes, turnos, ocupados: [r('10:00', '11:15'), r('12:00', '19:00')] });
    expect(ver(l)).toEqual(['11:15']);
  });

  it('hoy no muestra turnos que ya empezaron', () => {
    const l = turnosLibres({ dia: LUNES, horario: H, ahora: new Date(`${LUNES}T17:40:00-06:00`), turnos });
    expect(ver(l)).toEqual(['18:15']);
  });
});

describe('día de la reserva en línea', () => {
  const dias = [
    { dia: '2026-12-22', libres: 0 },
    { dia: '2026-12-23', libres: 0, lleno: true },
    { dia: '2026-12-24', libres: 3 },
    { dia: '2026-12-25', libres: 0 },
    { dia: '2026-12-26', libres: 5 },
  ];
  it('abre en el primer día con lugar', () => expect(diaInicial(dias)).toBe('2026-12-24'));
  it('respeta el día del enlace y el que ya estaba elegido', () => {
    expect(diaInicial(dias, '', '2026-12-26')).toBe('2026-12-26');
    expect(diaInicial(dias, '2026-12-23', '2026-12-26')).toBe('2026-12-23');
  });
  it('cambia de día si el elegido ya no se puede', () => expect(diaInicial(dias, '2026-12-25')).toBe('2026-12-24'));
  it('sin lugares ofrece la lista de espera, y sin nada no elige', () => {
    expect(diaInicial(dias.slice(0, 2))).toBe('2026-12-23');
    expect(diaInicial(dias.slice(0, 1))).toBe('');
  });
  it('al deslizar salta los días sin lugar', () => {
    expect(diasVecinos(dias, '2026-12-24')).toEqual({ anterior: '2026-12-23', siguiente: '2026-12-26' });
    expect(diasVecinos(dias, '2026-12-26').siguiente).toBeUndefined();
  });
});
