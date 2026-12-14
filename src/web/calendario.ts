// Agregar una cita al calendario del teléfono: Google Calendar (enlace) o archivo .ics (iPhone, Outlook).
type Evento = { titulo: string; inicio: string; fin: string; lugar?: string | null; detalle?: string };
const z = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export const enlaceGoogle = (e: Evento) =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: e.titulo, dates: `${z(e.inicio)}/${z(e.fin)}`, location: e.lugar ?? '', details: e.detalle ?? '' })}`;

export function descargarIcs(e: Evento) {
  const esc = (s: string) => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Soft Service//Citas//ES', 'BEGIN:VEVENT',
    `UID:${z(e.inicio)}-${Math.random().toString(36).slice(2)}@softservice`, `DTSTAMP:${z(new Date().toISOString())}`,
    `DTSTART:${z(e.inicio)}`, `DTEND:${z(e.fin)}`, `SUMMARY:${esc(e.titulo)}`,
    e.lugar ? `LOCATION:${esc(e.lugar)}` : '', e.detalle ? `DESCRIPTION:${esc(e.detalle)}` : '',
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.titulo)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'cita.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const esApple = () => /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent);
