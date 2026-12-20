// Cálculo de horarios libres de la barbería. Puro y sin red: lo usan el Worker y las pruebas.
import { inicioDelDia } from './fechas';

export interface Rango { inicio: string; fin: string } // instantes ISO
export interface HorarioDia { abre: string; cierra: string } // "10:00" o "10:00:00"
export interface Descanso { dia: number | null; inicio: string; fin: string }

export const PASO_MIN = 15;
export const ANTICIPACION_MIN = 60; // no se reserva con menos de una hora
export const DIAS_AGENDA = 50;
const MIN = 60_000;

export const aMinutos = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Día de la semana (0 = domingo) de un `YYYY-MM-DD`. */
export const diaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

/** `YYYY-MM-DD` sumando n días. */
export function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Inicios (ISO) donde cabe un servicio de `duracion` minutos ese día. */
export function horariosLibres(p: {
  dia: string;
  zona?: string;
  horario: HorarioDia | null | undefined;
  descansos?: Descanso[];
  ocupados?: Rango[]; // citas activas y bloqueos
  duracion: number;
  ahora?: Date;
  anticipacion?: number;
  paso?: number;
  /** Horas fijas de inicio ("10:00", "11:00"…). Si vienen, solo se ofrecen esas en lugar de cada `paso` minutos. */
  turnos?: string[] | null;
}): string[] {
  if (!p.horario) return [];
  const paso = p.paso ?? PASO_MIN;
  const base = Date.parse(inicioDelDia(p.dia, p.zona));
  const abre = base + aMinutos(p.horario.abre) * MIN;
  const cierra = base + aMinutos(p.horario.cierra) * MIN;
  const minimo = (p.ahora ?? new Date()).getTime() + (p.anticipacion ?? ANTICIPACION_MIN) * MIN;
  const ds = diaSemana(p.dia);
  const choques: [number, number][] = [
    ...(p.descansos ?? []).filter((d) => d.dia === null || d.dia === ds).map((d) => [base + aMinutos(d.inicio) * MIN, base + aMinutos(d.fin) * MIN] as [number, number]),
    ...(p.ocupados ?? []).map((o) => [Date.parse(o.inicio), Date.parse(o.fin)] as [number, number]),
  ];
  const candidatos: number[] = [];
  if (p.turnos?.length) for (const h of p.turnos) candidatos.push(base + aMinutos(h) * MIN);
  else for (let t = abre; t + p.duracion * MIN <= cierra; t += paso * MIN) candidatos.push(t);
  const libres: string[] = [];
  for (const t of [...new Set(candidatos)].sort((a, z) => a - z)) {
    if (t < abre || t + p.duracion * MIN > cierra || t < minimo) continue;
    const fin = t + p.duracion * MIN;
    if (choques.some(([a, b]) => t < b && fin > a)) continue;
    libres.push(new Date(t).toISOString());
  }
  return libres;
}

/** ¿El inicio pedido es uno de los libres? (el servidor lo vuelve a revisar al reservar). */
export const estaLibre = (inicio: string, libres: string[]) => libres.includes(new Date(inicio).toISOString());

export const correoValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

/** Horas de inicio de un día: las que fijó el barbero o, si no hay, una cada `cada` minutos desde que abre. */
export function turnosDelDia(horario: HorarioDia | null | undefined, fijos?: string[] | null, cada = 60): string[] {
  if (fijos?.length) return [...fijos].sort();
  if (!horario) return [];
  const l: string[] = [];
  for (let m = aMinutos(horario.abre); m < aMinutos(horario.cierra); m += cada) l.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return l;
}

export const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Horario especial de una fecha. abre/cierra null = cerrado ese día. */
export interface HorarioFecha { fecha: string; abre: string | null; cierra: string | null; turnos?: string[] | null; motivo?: string }

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Horario de un día: el especial de esa fecha si hay (null si cierra), o el de su día de la semana. */
export function horarioDeFecha(dia: string, semanal: Map<number, HorarioDia>, especiales?: Map<string, HorarioFecha>): HorarioDia | null {
  const e = especiales?.get(dia);
  if (e) return e.abre && e.cierra ? { abre: e.abre, cierra: e.cierra } : null;
  return semanal.get(diaSemana(dia)) ?? null;
}

/** Cada cuántos minutos van las horas fijas de un día de la semana (lo que haya entre las dos primeras), o una hora. */
export function separacionTurnos(fijos?: string[] | null): number {
  const l = [...(fijos ?? [])].sort();
  const d = l.length > 1 ? aMinutos(l[1]) - aMinutos(l[0]) : 60;
  return d >= PASO_MIN ? d : 60;
}

/**
 * Horas de inicio de un día. Si la fecha tiene horario especial: sus horas propias o, si no tiene, las mismas
 * separaciones que su día de la semana empezando cuando abre. Si cierra, ninguna. Si no, las del día de la semana.
 */
export function turnosDeFecha(dia: string, semanal: Map<number, HorarioDia>, turnosSemana: Record<number, string[]>, especiales?: Map<string, HorarioFecha>): string[] {
  const e = especiales?.get(dia);
  const ds = diaSemana(dia);
  if (!e) return turnosDelDia(semanal.get(ds), turnosSemana[ds]);
  if (!e.abre || !e.cierra) return [];
  if (e.turnos?.length) return [...e.turnos].sort();
  const cada = separacionTurnos(turnosSemana[ds]);
  const l: string[] = [];
  for (let m = aMinutos(e.abre); m < aMinutos(e.cierra); m += cada) l.push(hhmm(m));
  return l;
}

/**
 * Espacios sin citas ni bloqueos dentro del horario de un día, para que el barbero vea de un vistazo dónde
 * cabe alguien. Lo que ya pasó no cuenta (hoy empieza en la hora actual) y se ignoran los de menos de `minimo` min.
 */
export function espaciosLibres(p: {
  dia: string;
  zona?: string;
  horario: HorarioDia | null | undefined;
  ocupados?: Rango[];
  ahora?: Date;
  minimo?: number;
}): Rango[] {
  if (!p.horario) return [];
  const base = Date.parse(inicioDelDia(p.dia, p.zona));
  const abre = base + aMinutos(p.horario.abre) * MIN;
  const cierra = base + aMinutos(p.horario.cierra) * MIN;
  // Desde ahora, redondeado a los siguientes 5 minutos.
  const ahora = Math.ceil((p.ahora ?? new Date()).getTime() / (5 * MIN)) * 5 * MIN;
  let desde = Math.max(abre, ahora);
  const minimo = (p.minimo ?? PASO_MIN) * MIN;
  const ocupados = (p.ocupados ?? [])
    .map((o) => [Date.parse(o.inicio), Date.parse(o.fin)] as [number, number])
    .filter(([a, b]) => b > desde && a < cierra)
    .sort((x, y) => x[0] - y[0]);
  const libres: Rango[] = [];
  const agregar = (a: number, b: number) => { if (b - a >= minimo) libres.push({ inicio: new Date(a).toISOString(), fin: new Date(b).toISOString() }); };
  for (const [a, b] of ocupados) {
    if (a > desde) agregar(desde, Math.min(a, cierra));
    desde = Math.max(desde, b);
    if (desde >= cierra) break;
  }
  if (desde < cierra) agregar(desde, cierra);
  return libres;
}

/** Largo de cada espacio libre que se muestra en la agenda del barbero. */
export const LARGO_LIBRE = 45;

/**
 * Espacios libres partidos en turnos de `largo` minutos. Siguen las horas de inicio del día (`turnos`, o cada
 * `largo` minutos desde que abre). Si un hueco no coincide con ninguna hora (una cita terminó a deshora) pero cabe
 * un turno, se ofrece desde que empieza el hueco.
 */
export function turnosLibres(p: Parameters<typeof espaciosLibres>[0] & { turnos?: string[] | null; largo?: number }): Rango[] {
  if (!p.horario) return [];
  const largo = (p.largo ?? LARGO_LIBRE) * MIN;
  const base = Date.parse(inicioDelDia(p.dia, p.zona));
  const abre = base + aMinutos(p.horario.abre) * MIN;
  const cierra = base + aMinutos(p.horario.cierra) * MIN;
  const rejilla: number[] = [];
  if (p.turnos?.length) for (const h of p.turnos) rejilla.push(base + aMinutos(h) * MIN);
  else for (let t = abre; t < cierra; t += largo) rejilla.push(t);
  rejilla.sort((a, z) => a - z);
  const salida: Rango[] = [];
  const poner = (t: number) => salida.push({ inicio: new Date(t).toISOString(), fin: new Date(t + largo).toISOString() });
  for (const h of espaciosLibres({ ...p, minimo: p.largo ?? LARGO_LIBRE })) {
    const a = Date.parse(h.inicio);
    const z = Date.parse(h.fin);
    const caben = rejilla.filter((t) => t >= a && t + largo <= z);
    if (caben.length) caben.forEach(poner);
    else for (let t = a; t + largo <= z; t += largo) poner(t);
  }
  return salida;
}
