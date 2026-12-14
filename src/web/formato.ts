export const ZONA = 'America/Mexico_City';
const mx = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
export const dinero = (n: number) => mx.format(n);
export const hora = (iso: string, zona = ZONA) => new Intl.DateTimeFormat('es-MX', { timeZone: zona, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
export const fechaCorta = (dia: string) => {
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${dia}T12:00:00Z`));
  return f.charAt(0).toUpperCase() + f.slice(1);
};
export const fechaLarga = (dia: string) => {
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${dia}T12:00:00Z`));
  return f.charAt(0).toUpperCase() + f.slice(1);
};
export const duracion = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
/** Hora local HH:MM → ISO en la zona del negocio para el día dado. */
export function aIso(dia: string, hhmm: string, inicioDia: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.parse(inicioDia) + (h * 60 + m) * 60000).toISOString();
}
