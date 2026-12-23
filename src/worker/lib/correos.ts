import type { Env } from '../env';

// Correos de citas con Resend. Sin RESEND_API_KEY no se envía nada (la cita se guarda igual).

export interface DatosCita {
  token: string;
  confirmada?: boolean; // ya confirmada (pagó anticipo): no hace falta pedir que confirme
  inicio: string;
  fin: string;
  cliente: string;
  email: string | null;
  telefono?: string | null; // 10 dígitos; para WhatsApp
  servicio: string;
  precio: number;
  direccion: string;
  barbero?: string | null; // quién atiende
}

/** "Corte clásico con Aarón" (o solo el servicio si no se sabe quién atiende). */
export const servicioCon = (d: Pick<DatosCita, 'servicio' | 'barbero'>) => (d.barbero ? `${d.servicio} con ${d.barbero.trim().split(' ')[0]}` : d.servicio);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function fechaLarga(iso: string, zona: string) {
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: zona, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
  const h = new Intl.DateTimeFormat('es-MX', { timeZone: zona, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
  return { fecha: f.charAt(0).toUpperCase() + f.slice(1), hora: h };
}

/** Enlace para agregar la cita a Google Calendar. */
export function enlaceCalendario(d: DatosCita) {
  const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${d.servicio} · Renew Style`,
    dates: `${z(d.inicio)}/${z(d.fin)}`,
    location: d.direccion,
    details: 'Barbería Renew Style',
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

function plantilla(env: Env, d: DatosCita, titulo: string, intro: string, conConfirmar: boolean) {
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  const url = `${env.APP_URL}/cita/${d.token}`;
  const boton = (href: string, texto: string, principal: boolean) =>
    `<a href="${href}" style="display:inline-block;padding:14px 22px;margin:4px 4px 4px 0;border-radius:999px;font:600 16px/1 Arial,sans-serif;text-decoration:none;${
      principal ? 'background:#35618d;color:#ffffff' : 'border:1px solid #717782;color:#35618d'
    }">${texto}</a>`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f8f9ff;color:#191c20;font:16px/1.5 Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
  <p style="margin:0 0 4px;color:#35618d;font-weight:700;letter-spacing:.08em">RENEW STYLE</p>
  <h1 style="margin:0 0 12px;font-size:24px">${esc(titulo)}</h1>
  <p style="margin:0 0 20px">${esc(intro)}</p>
  <div style="background:#eceef4;border-radius:16px;padding:18px 20px;margin-bottom:20px">
    <p style="margin:0;font-size:20px;font-weight:700">${esc(fecha)}, ${esc(hora)}</p>
    <p style="margin:6px 0 0">${esc(servicioCon(d))} · $${d.precio.toFixed(0)}</p>
    <p style="margin:6px 0 0;color:#414750">${esc(d.direccion)}</p>
  </div>
  ${conConfirmar ? boton(`${url}?accion=confirmar`, 'Confirmar asistencia', true) : ''}
  ${boton(enlaceCalendario(d), 'Agregar al calendario', !conConfirmar)}
  ${boton(`${url}?accion=cancelar`, 'Cancelar cita', false)}
  <p style="margin:24px 0 0;color:#5b616b;font-size:13px">Si no puedes llegar, cancela con tiempo para que otra persona aproveche el horario.</p>
</div></body></html>`;
  const text = `${titulo}\n\n${intro}\n\n${fecha}, ${hora}\n${servicioCon(d)} · $${d.precio.toFixed(0)}\n${d.direccion}\n\n${
    conConfirmar ? `Confirmar: ${url}?accion=confirmar\n` : ''
  }Cancelar: ${url}?accion=cancelar\n`;
  return { html, text };
}

async function enviar(env: Env, para: string, asunto: string, cuerpo: { html: string; text: string }) {
  if (!env.RESEND_API_KEY) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.CORREO_REMITENTE, to: [para], subject: asunto, ...cuerpo }),
  });
  if (!r.ok) console.error('Resend', r.status, await r.text().catch(() => ''));
  return r.ok;
}

export function correoConfirmacion(env: Env, d: DatosCita) {
  if (!d.email) return Promise.resolve(false);
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  return enviar(env, d.email, `Tu cita: ${fecha}, ${hora}`, plantilla(env, d, `¡Listo, ${d.cliente.split(' ')[0]}!`, d.confirmada ? 'Tu cita en Renew Style quedó confirmada. Recibimos tu anticipo.' : Date.parse(d.inicio) - Date.now() < 3 * 3600e3 ? 'Tu cita en Renew Style quedó agendada. ¡Te esperamos!' : 'Tu cita en Renew Style quedó agendada. Unas horas antes te mandamos un recordatorio para que nos confirmes que vienes.', false));
}

export function correoRecordatorio(env: Env, d: DatosCita) {
  if (!d.email) return Promise.resolve(false);
  const { hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  return enviar(env, d.email, `Hoy a las ${hora}: ¿confirmas tu cita?`, plantilla(env, d, 'Te esperamos pronto', 'Confírmanos que vienes, o cancela si ya no puedes.', true));
}

export const RESENA_MAPS = 'https://maps.app.goo.gl/KdVeVfN5AcJ297EF8';

function sencillo(env: Env, titulo: string, intro: string, cuerpoHtml: string, token: string) {
  const baja = `${env.APP_URL}/cita/${token}?baja=1`;
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f8f9ff;color:#191c20;font:16px/1.5 Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
  <p style="margin:0 0 4px;color:#35618d;font-weight:700;letter-spacing:.08em">RENEW STYLE</p>
  <h1 style="margin:0 0 12px;font-size:24px">${esc(titulo)}</h1>
  <p style="margin:0 0 20px">${esc(intro)}</p>
  ${cuerpoHtml}
  <p style="margin:28px 0 0;color:#5b616b;font-size:12px">¿No quieres estos correos? <a href="${baja}" style="color:#5b616b">Darte de baja</a>.</p>
</div></body></html>`;
}

/** Después de la cita: calificar con un toque (abre la página, ahí se confirma) e invitar a la reseña de Google. */
export function correoEncuesta(env: Env, d: DatosCita) {
  if (!d.email) return Promise.resolve(false);
  const url = `${env.APP_URL}/cita/${d.token}?encuesta=`;
  const estrellas = [1, 2, 3, 4, 5]
    .map((n) => `<a href="${url}${n}" style="display:inline-block;width:48px;height:48px;line-height:48px;margin:0 4px 8px 0;border-radius:12px;background:#eceef4;color:#35618d;text-align:center;font:700 20px/48px Arial,sans-serif;text-decoration:none">${n}★</a>`)
    .join('');
  const html = sencillo(env, `¿Cómo te fue, ${d.cliente.split(' ')[0]}?`, `Gracias por venir a Renew Style. ¿Qué calificación le das a tu ${d.servicio.toLowerCase()}?`,
    `<div>${estrellas}</div>
  <p style="margin:20px 0 8px">Y si te gustó, una reseña en Google nos ayuda muchísimo:</p>
  <a href="${RESENA_MAPS}" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#35618d;color:#ffffff;font:600 16px/1 Arial,sans-serif;text-decoration:none">Dejar reseña en Google</a>`, d.token);
  const text = `Gracias por venir a Renew Style.\nCalifica tu visita: ${url}5\nDeja tu reseña en Google: ${RESENA_MAPS}\n`;
  return enviar(env, d.email, '¿Cómo te fue en Renew Style?', { html, text });
}

/** "Ya te toca tu corte": unas semanas después de la última visita. */
export function correoRegreso(env: Env, p: { nombre: string; email: string; servicio: string; servicio_id: string; token: string }) {
  const url = `${env.APP_URL}/reservar?servicio=${p.servicio_id}`;
  const html = sencillo(env, `${p.nombre.split(' ')[0]}, ya te toca`, `Han pasado unas semanas desde tu último ${p.servicio.toLowerCase()}. Aparta tu lugar en un minuto.`,
    `<a href="${url}" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#35618d;color:#ffffff;font:600 16px/1 Arial,sans-serif;text-decoration:none">Reservar ${esc(p.servicio)}</a>`, p.token);
  return enviar(env, p.email, 'Ya te toca tu corte ✂️', { html, text: `Ya te toca tu ${p.servicio}. Reserva aquí: ${url}\n` });
}

export function correoCancelacion(env: Env, d: DatosCita) {
  if (!d.email) return Promise.resolve(false);
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  const cuerpo = plantilla(env, d, 'Tu cita fue cancelada', `La barbería canceló tu cita del ${fecha} a las ${hora}. Reserva otro horario cuando quieras.`, false);
  // Sin botones de la cita cancelada: solo el enlace para reservar de nuevo.
  cuerpo.html = cuerpo.html.replace(/<a href=[\s\S]*<\/a>\s*/g, `<a href="${env.APP_URL}/reservar" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#35618d;color:#ffffff;font:600 16px/1 Arial,sans-serif;text-decoration:none">Reservar otra cita</a>\n`);
  cuerpo.text = `Tu cita del ${fecha} a las ${hora} fue cancelada por la barbería.\nReserva otra: ${env.APP_URL}/reservar\n`;
  return enviar(env, d.email, 'Tu cita fue cancelada', cuerpo);
}

/** Lista de espera: se le apartó un horario unos minutos. El botón abre la página donde lo toma. */
export function correoEspera(env: Env, para: string, d: { nombre: string; servicio: string; barbero?: string | null; inicio: string; vence: string; oferta: string; lista: string }) {
  const url = `${env.APP_URL}/lugar/${d.oferta}`;
  const salir = `${env.APP_URL}/reservar?espera=${d.lista}`;
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  const limite = fechaLarga(d.vence, env.ZONA_HORARIA).hora;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f8f9ff;color:#191c20;font:16px/1.5 Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
  <p style="margin:0 0 4px;color:#35618d;font-weight:700;letter-spacing:.08em">RENEW STYLE</p>
  <h1 style="margin:0 0 12px;font-size:24px">${esc(d.nombre.split(' ')[0])}, se liberó un lugar para ti</h1>
  <div style="background:#eceef4;border-radius:16px;padding:18px 20px;margin-bottom:20px">
    <p style="margin:0;font-size:20px;font-weight:700">${esc(fecha)}, ${esc(hora)}</p>
    <p style="margin:6px 0 0">${esc(servicioCon(d))}</p>
  </div>
  <p style="margin:0 0 20px">Te lo guardamos hasta las <b>${esc(limite)} de hoy</b>. Después le toca a la siguiente persona de la lista.</p>
  <a href="${url}" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#35618d;color:#ffffff;font:600 16px/1 Arial,sans-serif;text-decoration:none">Ver y confirmar</a>
  <p style="margin:28px 0 0;color:#5b616b;font-size:12px">¿Ya no lo necesitas? <a href="${salir}" style="color:#5b616b">Salir de la lista</a>.</p>
</div></body></html>`;
  return enviar(env, para, `Se liberó un lugar: ${fecha}, ${hora}`, { html, text: `Se liberó un lugar para ti: ${fecha}, ${hora}\nTe lo guardamos hasta las ${limite} de hoy. Confírmalo aquí: ${url}\nSalir de la lista: ${salir}\n` });
}
