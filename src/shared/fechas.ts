// Fechas en la zona horaria del negocio (America/Mexico_City), sin librerías.

/** Desfase en minutos de una zona en un instante (p. ej. -360 para UTC−6). */
export function desfase(zona: string, instante: Date): number {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instante);
  const n = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const comoUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((comoUtc - instante.getTime()) / 60000);
}

/** Instante ISO en que empieza el día `YYYY-MM-DD` en la zona. */
export function inicioDelDia(dia: string, zona = 'America/Mexico_City'): string {
  const [y, m, d] = dia.split('-').map(Number);
  const aprox = new Date(Date.UTC(y, m - 1, d, 12));
  return new Date(Date.UTC(y, m - 1, d) - desfase(zona, aprox) * 60000).toISOString();
}

/** Día `YYYY-MM-DD` de un instante en la zona. */
export function diaEn(instante: Date, zona = 'America/Mexico_City'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instante);
}
