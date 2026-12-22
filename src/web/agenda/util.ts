// Fechas de la agenda siempre en hora de la barbería (aunque el teléfono esté en otra zona).
import { aMinutos } from '../../shared/agenda';
import { inicioDelDia } from '../../shared/fechas';

export const ZONA = 'America/Mexico_City';
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-MX', { timeZone: ZONA, ...o });
const fHora = f({ hour: 'numeric', minute: '2-digit', hour12: true });
const fDiaCorto = f({ weekday: 'short' });
const fMes = f({ month: 'short' });
const fLargo = f({ weekday: 'long', day: 'numeric', month: 'long' });
const fH24 = f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const mediodia = (dia: string) => new Date(`${dia}T18:00:00Z`); // 12:00 en México

export const horaCita = (iso: string) => fHora.format(new Date(iso)).replace(/\s?a\.\s?m\./, ' a.m.').replace(/\s?p\.\s?m\./, ' p.m.');
export const hora24 = (iso: string) => fH24.format(new Date(iso));
export const horaDe = (iso: string) => Number(hora24(iso).slice(0, 2));
export const diaCorto = (dia: string) => fDiaCorto.format(mediodia(dia)).replace('.', '');
export const mesCorto = (dia: string) => fMes.format(mediodia(dia)).replace('.', '');
export const numDia = (dia: string) => Number(dia.slice(8));
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const diaLargo = (dia: string) => capital(fLargo.format(mediodia(dia)));
export const diaLargoDe = (iso: string) => capital(fLargo.format(new Date(iso)));

/** Día de la reserva en línea: cuántos horarios quedan y, si está lleno, si hay lista de espera. */
export interface DiaReserva { dia: string; libres: number; lleno?: boolean; precio?: number }
export const sePuedeElegir = (d: DiaReserva) => d.libres > 0 || !!d.lleno;

/** Día con el que abre la reserva: el que ya estaba elegido, el que pide el enlace, el primero con lugar o el primero con lista de espera. */
export function diaInicial(dias: DiaReserva[], elegido = '', pedido = '') {
  return (dias.find((d) => d.dia === elegido && sePuedeElegir(d))
    ?? dias.find((d) => d.dia === pedido && d.libres > 0)
    ?? dias.find((d) => d.libres > 0)
    ?? dias.find(sePuedeElegir))?.dia ?? '';
}

/** Días a los lados del elegido, saltando los cerrados y los que ya no tienen lugar ni lista de espera. */
export function diasVecinos(dias: DiaReserva[], dia: string) {
  const l = dias.filter(sePuedeElegir).map((d) => d.dia);
  const i = l.indexOf(dia);
  return i < 0 ? {} : { anterior: l[i - 1] as string | undefined, siguiente: l[i + 1] as string | undefined };
}

/** "2027-01-04" + "14:30" → instante ISO. */
export const instante = (dia: string, hhmm: string) => new Date(Date.parse(inicioDelDia(dia, ZONA)) + aMinutos(hhmm) * 60000).toISOString();

export const duracionTxt = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);

export const MAPA = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Renew Style, Marina Mazatlán 892, Zapopan, Jalisco');

export function enlaceCalendario(p: { inicio: string; fin: string; servicio: string; direccion: string }) {
  const z = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `${p.servicio} · Renew Style`, dates: `${z(p.inicio)}/${z(p.fin)}`, location: p.direccion });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Desplaza suave (o directo si la persona prefiere menos movimiento). */
export function llevarA(el: Element | null | undefined) {
  if (!el) return;
  const suave = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => el.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' }), 60);
}
