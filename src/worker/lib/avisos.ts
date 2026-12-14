import type { SupabaseClient } from '@supabase/supabase-js';
import type { Env } from '../env';
import type { Canal, Cita, Miembro, Negocio } from '../../shared/tipos';
import { planPorId } from '../../shared/planes';
import { normalizarTelefono, telefonoWhatsApp } from '../../shared/telefono';

// Avisos por correo (Resend) y WhatsApp (Cloud API de Meta).
// Cada aviso queda en la tabla `avisos`, se haya enviado o no: así el dueño ve qué le llegó a quién,
// y en la demo (donde nada sale de verdad) la Bandeja muestra exactamente lo que se habría enviado.

export type EventoCita = 'nueva' | 'confirmada' | 'cancelada' | 'recordatorio';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function fechaHora(iso: string, zona: string) {
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: zona, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
  const h = new Intl.DateTimeFormat('es-MX', { timeZone: zona, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
  return { fecha: f.charAt(0).toUpperCase() + f.slice(1), hora: h };
}

interface Mensaje { para: string; canal: Canal; destino: string | null; asunto: string; texto: string; boton?: { texto: string; url: string } }

function textosCliente(env: Env, neg: Negocio, cita: Cita, prof: string, ev: EventoCita): { asunto: string; texto: string; boton?: Mensaje['boton'] } | null {
  const { fecha, hora } = fechaHora(cita.inicio, neg.zona);
  const url = `${env.APP_URL}/c/${cita.token}`;
  const nombre = cita.cliente.split(' ')[0];
  const detalle = `${cita.servicio} con ${prof}\n${fecha}, ${hora}${neg.direccion ? `\n${neg.direccion}` : ''}`;
  if (ev === 'nueva') return { asunto: `Tu cita en ${neg.nombre}: ${fecha}, ${hora}`, texto: `¡Listo, ${nombre}! Tu cita quedó agendada.\n\n${detalle}`, boton: { texto: 'Ver o cancelar mi cita', url } };
  if (ev === 'recordatorio') return { asunto: `Recordatorio: hoy a las ${hora} en ${neg.nombre}`, texto: `Hola ${nombre}, te esperamos.\n\n${detalle}\n\n¿Nos confirmas que vienes?`, boton: { texto: 'Confirmar o cancelar', url } };
  if (ev === 'cancelada') return { asunto: `Tu cita en ${neg.nombre} fue cancelada`, texto: `Hola ${nombre}, tu cita del ${fecha} a las ${hora} quedó cancelada.`, boton: { texto: 'Reservar otro horario', url: `${env.APP_URL}/n/${neg.slug}` } };
  return null;
}

function textoEquipo(neg: Negocio, cita: Cita, prof: string, ev: EventoCita) {
  const { fecha, hora } = fechaHora(cita.inicio, neg.zona);
  const titulo = { nueva: 'Nueva cita', confirmada: 'Cita confirmada', cancelada: 'Cita cancelada', recordatorio: 'Recordatorio' }[ev];
  return { asunto: `${titulo}: ${cita.cliente}, ${fecha} ${hora}`, texto: `${titulo}\n\n${cita.cliente}${cita.telefono ? ` · ${cita.telefono}` : ''}\n${cita.servicio} con ${prof}\n${fecha}, ${hora}` };
}

function html(neg: Negocio, m: Mensaje) {
  const c = neg.colores;
  const parrafos = m.texto.split('\n\n').map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const boton = m.boton ? `<a href="${m.boton.url}" style="display:inline-block;padding:14px 22px;border-radius:999px;background:${c.primario};color:#fff;font:600 16px/1 Arial,sans-serif;text-decoration:none">${esc(m.boton.texto)}</a>` : '';
  return `<!doctype html><html lang="es"><body style="margin:0;background:${c.fondo};color:#2b2420;font:16px/1.5 Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
<p style="margin:0 0 16px;color:${c.primario};font-weight:700;letter-spacing:.06em;text-transform:uppercase">${esc(neg.nombre)}</p>
<div style="background:#fff;border-radius:20px;padding:22px">${parrafos}${boton}</div>
<p style="margin:20px 0 0;color:#8a7f76;font-size:12px">Enviado con Soft Service</p></div></body></html>`;
}

async function enviarCorreo(env: Env, neg: Negocio, m: Mensaje) {
  if (!env.RESEND_API_KEY) return 'simulado' as const;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CORREO_REMITENTE.replace(/^[^<]*</, `${neg.nombre.replace(/[<>"]/g, '')} <`),
      to: [m.destino],
      reply_to: neg.correo || undefined,
      subject: m.asunto,
      html: html(neg, m),
      text: `${m.texto}\n\n${m.boton ? `${m.boton.texto}: ${m.boton.url}` : ''}`,
    }),
  });
  if (!r.ok) console.error('Resend', r.status, await r.text().catch(() => ''));
  return r.ok ? ('enviado' as const) : ('fallido' as const);
}

// Plantilla genérica de utilidad aprobada en Meta: {{1}} negocio, {{2}} texto del aviso.
async function enviarWhatsApp(env: Env, neg: Negocio, m: Mensaje) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID) return 'simulado' as const;
  const diez = normalizarTelefono(m.destino ?? '');
  if (!diez) return 'fallido' as const;
  const limpio = (s: string) => s.replace(/[\r\n\t]+/g, ' · ').replace(/ {2,}/g, ' ').trim().slice(0, 900);
  const r = await fetch(`https://graph.facebook.com/v23.0/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: telefonoWhatsApp(diez),
      type: 'template',
      template: { name: 'aviso_cita', language: { code: 'es_MX' }, components: [{ type: 'body', parameters: [neg.nombre, `${m.texto}${m.boton ? ` ${m.boton.url}` : ''}`].map((t) => ({ type: 'text', text: limpio(t) })) }] },
    }),
  });
  if (!r.ok) console.error('WhatsApp', r.status, await r.text().catch(() => ''));
  return r.ok ? ('enviado' as const) : ('fallido' as const);
}

/** Avisa a quien corresponda según el evento, las preferencias de cada quien y el plan del negocio. */
export async function notificar(env: Env, sb: SupabaseClient, neg: Negocio, cita: Cita, ev: EventoCita, opciones: { cliente?: boolean; equipo?: boolean } = {}) {
  const plan = planPorId(neg.plan);
  const { data: equipo } = await sb.from('miembros').select('*').eq('negocio_id', neg.id).eq('activo', true);
  const miembros = (equipo ?? []) as Miembro[];
  const prof = miembros.find((m) => m.id === cita.miembro_id)?.nombre ?? 'el equipo';
  const mensajes: Mensaje[] = [];

  if (opciones.cliente !== false) {
    const t = textosCliente(env, neg, cita, prof, ev);
    if (t) {
      if (neg.avisos_cliente.correo && cita.correo) mensajes.push({ para: 'cliente', canal: 'correo', destino: cita.correo, ...t });
      if (neg.avisos_cliente.whatsapp && cita.telefono) mensajes.push({ para: 'cliente', canal: 'whatsapp', destino: cita.telefono, ...t });
    }
  }
  if (opciones.equipo !== false && ev !== 'recordatorio') {
    const t = textoEquipo(neg, cita, prof, ev);
    for (const m of miembros) {
      // Dueños y administradores se enteran de todo; cada profesional, solo de sus citas.
      if (m.id !== cita.miembro_id && m.rol === 'profesional') continue;
      const pref = m.avisos?.[ev];
      if (pref?.correo && m.correo) mensajes.push({ para: m.nombre, canal: 'correo', destino: m.correo, ...t });
      if (pref?.whatsapp && m.telefono) mensajes.push({ para: m.nombre, canal: 'whatsapp', destino: m.telefono, ...t });
    }
  }

  const filas = await Promise.all(
    mensajes.map(async (m) => {
      let estado: 'enviado' | 'simulado' | 'fallido' | 'sin_plan';
      if (m.canal === 'whatsapp' && !plan.limites.whatsapp) estado = 'sin_plan';
      else if (neg.demo) estado = 'simulado';
      else estado = await (m.canal === 'correo' ? enviarCorreo(env, neg, m) : enviarWhatsApp(env, neg, m)).catch(() => 'fallido' as const);
      return { negocio_id: neg.id, cita_id: cita.id, para: m.para, canal: m.canal, evento: ev, destino: m.destino, asunto: m.asunto, cuerpo: m.texto + (m.boton ? `\n\n[${m.boton.texto}]` : ''), estado };
    }),
  );
  if (filas.length) await sb.from('avisos').insert(filas);
  return filas;
}
