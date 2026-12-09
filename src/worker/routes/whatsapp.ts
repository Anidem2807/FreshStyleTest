import { Hono } from 'hono';
import type { AppEnv, Env } from '../env';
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
  const firmaOk = await firmaMetaValida(secreto, crudo, c.req.header('x-hub-signature-256'));
  let cuerpo: unknown;
  try { cuerpo = JSON.parse(crudo); } catch { cuerpo = null; }
  const diag = diagnostico(c.env, cuerpo, firmaOk);
  if (!firmaOk) { await diag; return c.json({ error: 'Firma inválida' }, 401); }
  if (!cuerpo) return c.json({ ok: true });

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
        const envio = waConfigurado(c.env) ? await enviarTexto(c.env, r.de, texto) : false;
        await anotarDiag(c.env, { respuesta: r.accion, resultado: 'error' in res ? res.error : res.estado, envio });
      } catch (e) {
        console.error('Webhook WhatsApp', (e as Error).message);
        await anotarDiag(c.env, { respuesta: r.accion, falla: (e as Error).message });
      }
    }
  })();
  // Meta espera un 200 rápido; el trabajo sigue en segundo plano.
  try { c.executionCtx.waitUntil(Promise.all([trabajo, diag])); } catch { await Promise.all([trabajo, diag]); }
  return c.json({ ok: true });
});

// Diagnóstico: los últimos 15 avisos de Meta quedan en ajustes.whatsapp_diagnostico (sin teléfonos ni textos).
async function anotarDiag(env: Env, evento: Record<string, unknown>) {
  try {
    const sb = supabaseAdmin(env);
    const { data } = await sb.from('ajustes').select('valor').eq('clave', 'whatsapp_diagnostico').maybeSingle();
    const lista = [{ en: new Date().toISOString(), ...evento }, ...((data?.valor as unknown[]) ?? [])].slice(0, 15);
    await sb.from('ajustes').upsert({ clave: 'whatsapp_diagnostico', valor: lista, actualizado: new Date().toISOString() });
  } catch (e) {
    console.error('diagnóstico WhatsApp', e);
  }
}

function diagnostico(env: Env, cuerpo: unknown, firma: boolean) {
  const valores = ((cuerpo as { entry?: { changes?: { field?: string; value?: Record<string, unknown> }[] }[] })?.entry ?? []).flatMap((e) => e.changes ?? []);
  const mensajes = valores.flatMap((v) => (v.value?.messages as { type?: string; button?: { payload?: string } }[]) ?? []);
  const estados = valores.flatMap((v) => (v.value?.statuses as { status?: string; errors?: { code?: number; title?: string }[] }[]) ?? []);
  return anotarDiag(env, {
    firma,
    campos: valores.map((v) => v.field),
    mensajes: mensajes.map((m) => ({ tipo: m.type, payload: m.button?.payload?.replace(/:.*/, ':…') })),
    estados: estados.map((x) => ({ estado: x.status, errores: x.errors?.map((e) => `${e.code} ${e.title}`) })),
  });
}
