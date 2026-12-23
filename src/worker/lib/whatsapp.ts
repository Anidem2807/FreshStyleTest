import type { Env } from '../env';
import { fechaLarga, servicioCon, type DatosCita } from './correos';
import { normalizarTelefono, telefonoWhatsApp } from '../../shared/telefono';

// WhatsApp Cloud API (Meta, sin intermediario). Sin WHATSAPP_TOKEN y WHATSAPP_PHONE_ID no se envía nada:
// la cita se guarda igual y el correo sigue saliendo. Las plantillas se dan de alta y se aprueban en
// WhatsApp Manager con estos nombres exactos (ver docs/WHATSAPP.md).

export const VERSION_GRAPH = 'v23.0';
export const IDIOMA = 'es_MX';

export const PLANTILLAS = {
  confirmacion: 'cita_agendada', // {{1}} nombre, {{2}} fecha, {{3}} hora, {{4}} servicio, {{5}} dirección · botón URL /cita/{{1}}
  recordatorio: 'cita_recordatorio', // {{1}} nombre, {{2}} hora, {{3}} servicio · respuestas rápidas Confirmar / Cancelar
  cancelacion: 'cita_cancelada', // {{1}} nombre, {{2}} fecha, {{3}} hora · botón URL fijo /reservar
  espera: 'lista_espera_turno', // {{1}} nombre, {{2}} fecha, {{3}} hora, {{4}} servicio, {{5}} hora límite ("9:45 a.m. de hoy") · respuestas rápidas Confirmar cita / No puedo
  avisoEnlace: 'aviso_nuevo_enlace_1', // {{1}} nombre · botones URL fijos: /reservar y /whatsapp (redirige al chat con Snoop)
} as const;

/** Texto del aviso del nuevo enlace. La plantilla se da de alta desde el panel con este texto (Equipo → WhatsApp). */
export const AVISO_ENLACE = {
  cuerpo:
    'Hola {{1}}, te avisamos que Renew Style cambió su sistema de citas: Weibook ya no se usa y ahora agendas en el enlace de abajo. ' +
    'Las confirmaciones y recordatorios de tus citas te llegarán por este WhatsApp.\n\n' +
    'Fechas disponibles: 22, 23 y 24 de diciembre.\n' +
    'Precio del 24 de diciembre: el corte cuesta $200. Los demás días los precios no cambian.',
  pie: 'Renew Style',
  botonEnlace: 'Agendar cita',
  botonContacto: 'Escribir a Snoop',
};

export const waConfigurado = (env: Env) => Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID);

/** Meta rechaza parámetros con saltos de línea, tabuladores o más de 4 espacios seguidos. */
export const limpiar = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 200) || '-';

type Boton = { tipo: 'url'; indice: number; valor: string } | { tipo: 'respuesta'; indice: number; valor: string };

async function llamar(env: Env, cuerpo: Record<string, unknown>) {
  const r = await fetch(`https://graph.facebook.com/${VERSION_GRAPH}/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...cuerpo }),
  });
  if (!r.ok) console.error('WhatsApp', r.status, await r.text().catch(() => ''));
  return r.ok;
}

/** Envía una plantilla aprobada. Devuelve false (sin lanzar) si no está configurado o el número no sirve. */
export async function enviarPlantilla(env: Env, telefono: string | null | undefined, nombre: string, cuerpo: string[], botones: Boton[] = []) {
  if (!waConfigurado(env)) return false;
  const diez = normalizarTelefono(telefono ?? '');
  if (!diez) return false;
  const components: Record<string, unknown>[] = [];
  if (cuerpo.length) components.push({ type: 'body', parameters: cuerpo.map((t) => ({ type: 'text', text: limpiar(t) })) });
  for (const b of botones)
    components.push(
      b.tipo === 'url'
        ? { type: 'button', sub_type: 'url', index: String(b.indice), parameters: [{ type: 'text', text: b.valor }] }
        : { type: 'button', sub_type: 'quick_reply', index: String(b.indice), parameters: [{ type: 'payload', payload: b.valor }] },
    );
  return llamar(env, { to: telefonoWhatsApp(diez), type: 'template', template: { name: nombre, language: { code: IDIOMA }, components } });
}

/** Texto libre: solo llega si el cliente nos escribió (o tocó un botón) en las últimas 24 h. Es gratis. */
export function enviarTexto(env: Env, para: string, texto: string) {
  if (!waConfigurado(env)) return Promise.resolve(false);
  return llamar(env, { to: para, type: 'text', text: { body: texto.slice(0, 4000) } });
}

const primerNombre = (n: string) => n.trim().split(/\s+/)[0] || n;

export function waConfirmacion(env: Env, d: DatosCita) {
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  return enviarPlantilla(env, d.telefono, PLANTILLAS.confirmacion, [primerNombre(d.cliente), fecha, hora, servicioCon(d), d.direccion], [
    { tipo: 'url', indice: 0, valor: d.token },
  ]);
}

export function waRecordatorio(env: Env, d: DatosCita) {
  const { hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  return enviarPlantilla(env, d.telefono, PLANTILLAS.recordatorio, [primerNombre(d.cliente), hora, servicioCon(d)], [
    { tipo: 'respuesta', indice: 0, valor: `confirmar:${d.token}` },
    { tipo: 'respuesta', indice: 1, valor: `cancelar:${d.token}` },
  ]);
}

/** Lista de espera: se le apartó un horario unos minutos. Los botones llevan el token de ese turno, no el de la persona. */
export function waEspera(env: Env, telefono: string, d: { nombre: string; servicio: string; barbero?: string | null; inicio: string; vence: string; oferta: string }) {
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  return enviarPlantilla(env, telefono, PLANTILLAS.espera, [primerNombre(d.nombre), fecha, hora, servicioCon(d), `${fechaLarga(d.vence, env.ZONA_HORARIA).hora} de hoy`], [
    { tipo: 'respuesta', indice: 0, valor: `tomar:${d.oferta}` },
    { tipo: 'respuesta', indice: 1, valor: `pasar:${d.oferta}` },
  ]);
}

export function waAvisoEnlace(env: Env, nombre: string, telefono: string) {
  return enviarPlantilla(env, telefono, PLANTILLAS.avisoEnlace, [primerNombre(nombre)]);
}

export function waCancelacion(env: Env, d: DatosCita) {
  const { fecha, hora } = fechaLarga(d.inicio, env.ZONA_HORARIA);
  return enviarPlantilla(env, d.telefono, PLANTILLAS.cancelacion, [primerNombre(d.cliente), fecha, hora]);
}

/** Firma X-Hub-Signature-256 de Meta: HMAC-SHA256 del cuerpo crudo con el App Secret. */
export async function firmaMetaValida(secreto: string, cuerpo: string, cabecera: string | undefined) {
  const recibida = /^sha256=([0-9a-f]{64})$/i.exec(cabecera ?? '')?.[1]?.toLowerCase();
  if (!recibida) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const firma = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(cuerpo)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let dif = 0;
  for (let i = 0; i < 64; i++) dif |= firma.charCodeAt(i) ^ recibida.charCodeAt(i);
  return dif === 0;
}

/** Botón tocado en una plantilla ("button") o en un mensaje interactivo ("interactive"). */
export interface Respuesta { de: string; accion: 'confirmar' | 'cancelar' | 'tomar' | 'pasar'; token: string }

export function respuestasDe(cuerpo: unknown): Respuesta[] {
  const out: Respuesta[] = [];
  const entradas = (cuerpo as { entry?: { changes?: { value?: { messages?: unknown[] } }[] }[] })?.entry ?? [];
  for (const e of entradas)
    for (const ch of e.changes ?? [])
      for (const m of (ch.value?.messages ?? []) as { from?: string; type?: string; button?: { payload?: string }; interactive?: { button_reply?: { id?: string } } }[]) {
        const valor = m.type === 'button' ? m.button?.payload : m.type === 'interactive' ? m.interactive?.button_reply?.id : undefined;
        const r = /^(confirmar|cancelar|tomar|pasar):([0-9a-f-]{36})$/i.exec(valor ?? '');
        if (r && m.from) out.push({ de: m.from, accion: r[1].toLowerCase() as Respuesta['accion'], token: r[2].toLowerCase() });
      }
  return out;
}
