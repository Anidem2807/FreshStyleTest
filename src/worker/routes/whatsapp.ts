import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { enviarTexto, firmaMetaValida, respuestasDe, waConfigurado } from '../lib/whatsapp';
import { normalizarTelefono } from '../../shared/telefono';
import { fechaLarga } from '../lib/correos';
import { accionDelCliente } from './agenda';

// Webhook de WhatsApp: Meta avisa aquí cuando el cliente toca "Confirmar" o "Cancelar" en el recordatorio.
export const whatsapp = new Hono<AppEnv>();

// Verificación al registrar el webhook en Meta: devuelve el challenge si la palabra coincide.
whatsapp.get('/whatsapp/webhook', (c) => {
  const esperado = c.env.WHATSAPP_VERIFY_TOKEN;
  if (esperado && c.req.query('hub.mode') === 'subscribe' && c.req.query('hub.verify_token') === esperado)
    return c.text(c.req.query('hub.challenge') ?? '');
  return c.text('No autorizado', 403);
});

whatsapp.post('/whatsapp/webhook', async (c) => {
  const secreto = c.env.WHATSAPP_APP_SECRET;
  if (!secreto) return c.json({ ok: true }); // sin configurar: se ignora
  const crudo = await c.req.text();
  if (!(await firmaMetaValida(secreto, crudo, c.req.header('x-hub-signature-256')))) return c.json({ error: 'Firma inválida' }, 401);
  let cuerpo: unknown;
  try { cuerpo = JSON.parse(crudo); } catch { return c.json({ ok: true }); }

  const trabajo = (async () => {
    const sb = supabaseAdmin(c.env);
    for (const r of respuestasDe(cuerpo)) {
      const tel = normalizarTelefono(r.de);
      if (!tel) continue;
      try {
        const res = await accionDelCliente(c.env, sb, r.token, r.accion, tel);
        let texto: string;
        if ('error' in res) {
          texto = 'token' in res && res.token
            ? `Para confirmar tu cita falta pagar el anticipo: ${c.env.APP_URL}/cita/${res.token}`
            : `${res.error}. Si necesitas otro horario, reserva aquí: ${c.env.APP_URL}/reservar`;
        } else {
          if (res.espera) c.executionCtx.waitUntil(res.espera.catch((e) => console.error('espera', e)));
          const { fecha, hora } = fechaLarga(res.cita.inicio, c.env.ZONA_HORARIA);
          texto = res.estado === 'confirmada'
            ? `¡Gracias! Tu cita del ${fecha} a las ${hora} quedó confirmada. Te esperamos en Renew Style.`
            : `Listo, cancelamos tu cita del ${fecha} a las ${hora}. Cuando quieras, reserva otra: ${c.env.APP_URL}/reservar`;
        }
        if (waConfigurado(c.env)) await enviarTexto(c.env, r.de, texto);
      } catch (e) {
        console.error('Webhook WhatsApp', (e as Error).message);
      }
    }
  })();
  // Meta espera un 200 rápido; el trabajo sigue en segundo plano.
  try { c.executionCtx.waitUntil(trabajo); } catch { await trabajo; }
  return c.json({ ok: true });
});
