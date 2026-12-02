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
  const libres: string[] = [];
  for (let t = abre; t + p.duracion * MIN <= cierra; t += paso * MIN) {
    if (t < minimo) continue;
    const fin = t + p.duracion * MIN;
    if (choques.some(([a, b]) => t < b && fin > a)) continue;
    libres.push(new Date(t).toISOString());
  }
  return libres;
}

/** ¿El inicio pedido es uno de los libres? (el servidor lo vuelve a revisar al reservar). */
export const estaLibre = (inicio: string, libres: string[]) => libres.includes(new Date(inicio).toISOString());

export const correoValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
