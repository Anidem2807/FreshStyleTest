import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { requiere } from '../lib/auth';
import { AVISO_ENLACE, IDIOMA, PLANTILLAS, VERSION_GRAPH, enviarTexto, firmaMetaValida, respuestasDe, waAvisoEnlace, waConfigurado } from '../lib/whatsapp';
import { normalizarTelefono, telefonoWhatsApp } from '../../shared/telefono';
import { fechaLarga } from '../lib/correos';
import { accionDelCliente, type ConContexto } from './agenda';
import { pasarLugar, tomarLugar } from './espera';

// Webhook de WhatsApp: Meta avisa aquí cuando el cliente toca un botón: Confirmar o Cancelar en el
// recordatorio, Confirmar cita o No puedo en el turno de la lista de espera.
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
  // Sin firma válida no se escribe nada: cualquiera puede mandar avisos falsos a esta dirección.
  if (!firmaOk) { console.log('Webhook WhatsApp: firma inválida'); return c.json({ error: 'Firma inválida' }, 401); }
  const diag = diagnostico(c.env, cuerpo, firmaOk);
  if (!cuerpo) return c.json({ ok: true });

  const trabajo = (async () => {
    const sb = supabaseAdmin(c.env);
    for (const r of respuestasDe(cuerpo)) {
      const tel = normalizarTelefono(r.de);
      if (!tel) continue;
      try {
        if (r.accion === 'tomar' || r.accion === 'pasar') {
          const { texto, resultado } = await responderTurno(c, sb, r.accion, r.token, tel);
          const envio = texto && waConfigurado(c.env) ? await enviarTexto(c.env, r.de, texto) : false;
          await anotarDiag(c.env, { respuesta: r.accion, resultado, envio });
          continue;
        }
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

/** Respuesta al turno de la lista de espera. Sin texto: ya le llegó la confirmación de la cita por WhatsApp. */
async function responderTurno(c: ConContexto, sb: SupabaseClient, accion: 'tomar' | 'pasar', token: string, tel: string): Promise<{ texto: string | null; resultado: string }> {
  const url = c.env.APP_URL;
  if (accion === 'pasar') {
    const r = await pasarLugar(c, sb, token, tel);
    if ('error' in r) return { texto: `${r.error}${'cita' in r && r.cita ? `: ${url}/cita/${r.cita}` : '.'}`, resultado: r.error ?? 'error' };
    return { texto: 'Gracias por avisarnos. Si se libera otra hora ese día, te escribimos.', resultado: 'pasó' };
  }
  const r = await tomarLugar(c, sb, token, tel);
  if ('error' in r) return { texto: 'cita' in r && r.cita ? `${r.error}: ${url}/cita/${r.cita}` : `${r.error}. Puedes ver otros horarios aquí: ${url}/reservar`, resultado: r.error ?? 'error' };
  if (r.pago_url) return { texto: `Tu lugar está apartado. Para confirmarlo falta pagar el anticipo: ${url}/cita/${r.token}`, resultado: 'anticipo' };
  if (r.whatsapp) return { texto: null, resultado: 'agendada' };
  const { fecha, hora } = fechaLarga(r.inicio, c.env.ZONA_HORARIA);
  return { texto: `Listo, tu cita del ${fecha} a las ${hora} quedó agendada. Aquí la puedes ver: ${url}/cita/${r.token}`, resultado: 'agendada' };
}

const SINCRONIZACION = new Set(['history', 'smb_app_state_sync', 'smb_message_echoes']);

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
  // Coexistencia: historial, contactos y mensajes que Snoop manda desde su app llegan en ráfagas. Se aceptan con 200 y no se guardan.
  if (valores.length && valores.every((v) => v.field && SINCRONIZACION.has(v.field))) return Promise.resolve();
  const mensajes = valores.flatMap((v) => (v.value?.messages as { type?: string; button?: { payload?: string } }[]) ?? []);
  const estados = valores.flatMap((v) => (v.value?.statuses as { status?: string; errors?: { code?: number; title?: string }[] }[]) ?? []);
  return anotarDiag(env, {
    firma,
    campos: valores.map((v) => v.field),
    mensajes: mensajes.map((m) => ({ tipo: m.type, payload: m.button?.payload?.replace(/:.*/, ':…') })),
    estados: estados.map((x) => ({ estado: x.status, errores: x.errors?.map((e) => `${e.code} ${e.title}`) })),
  });
}

// Admin: conecta la cuenta de WhatsApp Business (WABA) del número a esta app (POST subscribed_apps),
// para que Meta mande aquí los mensajes y toques de botón reales. Usa el token que ya está en el Worker.
whatsapp.post('/whatsapp/conectar', requiere('admin'), async (c) => {
  const env = c.env;
  if (!waConfigurado(env)) return c.json({ error: 'WhatsApp aún no está configurado. Avísale a soporte.' }, 409);
  const g = async (ruta: string, metodo = 'GET') => {
    const r = await fetch(`https://graph.facebook.com/${VERSION_GRAPH}/${ruta}`, { method: metodo, headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    return { ok: r.ok, j };
  };
  const pasos: Record<string, unknown> = {};
  const b = await c.req.json<{ waba?: string }>().catch(() => ({}) as { waba?: string });
  const dado = /^\d{6,20}$/.test(String(b.waba ?? '').trim()) ? String(b.waba).trim() : null;
  // Cuentas a las que el token tiene acceso.
  const dbg = await g(`debug_token?input_token=${encodeURIComponent(env.WHATSAPP_TOKEN!)}`);
  const ids = new Set<string>();
  for (const sc of (dbg.j.data?.granular_scopes ?? []) as { scope: string; target_ids?: string[] }[])
    if (sc.scope.startsWith('whatsapp_business')) (sc.target_ids ?? []).forEach((i) => ids.add(i));
  pasos.cuentas = [...ids];
  if (!dbg.ok) pasos.errorToken = dbg.j.error?.message;
  // La cuenta que tiene el número configurado.
  let waba: string | null = null;
  for (const id of ids) {
    const nums = await g(`${id}/phone_numbers?fields=id,display_phone_number,verified_name`);
    if ((nums.j.data ?? []).some((n: { id: string }) => n.id === env.WHATSAPP_PHONE_ID)) { waba = id; pasos.numero = nums.j.data.find((n: { id: string }) => n.id === env.WHATSAPP_PHONE_ID); break; }
  }
  if (!waba && dado) waba = dado; // ID que pegó el admin
  if (!waba) return c.json({ ok: false, error: 'No encontramos tu cuenta de WhatsApp Business. Escribe su ID y vuelve a intentar.', pasos });
  pasos.waba = waba;
  // Cómo ve Meta el número que usa el Worker y a dónde manda sus avisos.
  const num = await g(`${env.WHATSAPP_PHONE_ID}?fields=display_phone_number,verified_name,status,webhook_configuration`);
  pasos.numeroWorker = num.ok ? num.j : num.j.error?.message;
  const sub = await g(`${waba}/subscribed_apps`, 'POST');
  pasos.suscribir = sub.ok ? sub.j : sub.j.error;
  const lista = await g(`${waba}/subscribed_apps`);
  pasos.appsSuscritas = (lista.j.data ?? []).map((a: Record<string, any>) => a.whatsapp_business_api_data?.name ?? a.name ?? a.id);
  return c.json({ ok: sub.ok, pasos });
});

// ── Alta del número con Embedded Signup (coexistencia: la app WhatsApp Business de Snoop sigue funcionando) ──
// El navegador abre el flujo de Meta; al terminar manda aquí el código y los IDs. El Worker cambia el código por un
// token de negocio, suscribe la cuenta a esta app y arranca la sincronización de contactos e historial, que Meta
// exige en las primeras 24 h. El token de negocio no se guarda: los envíos siguen con WHATSAPP_TOKEN.
const ALTA = 'whatsapp_alta';
const soloDigitos = (v: unknown) => (/^\d{5,25}$/.test(String(v ?? '').trim()) ? String(v).trim() : null);

whatsapp.get('/whatsapp/alta', requiere('admin'), async (c) => {
  const { data } = await supabaseAdmin(c.env).from('ajustes').select('valor').eq('clave', ALTA).maybeSingle();
  const listo = Boolean(c.env.META_APP_ID && c.env.WHATSAPP_CONFIG_ID && c.env.WHATSAPP_APP_SECRET);
  return c.json({
    listo,
    appId: listo ? c.env.META_APP_ID : null,
    configId: listo ? c.env.WHATSAPP_CONFIG_ID : null,
    version: VERSION_GRAPH,
    phoneIdActual: c.env.WHATSAPP_PHONE_ID ?? null,
    ultima: data?.valor ?? null,
  });
});

whatsapp.post('/whatsapp/alta', requiere('admin'), async (c) => {
  const env = c.env;
  if (!env.META_APP_ID || !env.WHATSAPP_CONFIG_ID || !env.WHATSAPP_APP_SECRET)
    return c.json({ error: 'La conexión con Meta aún no está configurada. Avísale a soporte.' }, 409);
  const b = await c.req.json<{ code?: string; waba_id?: string; phone_number_id?: string }>().catch(() => ({}) as Record<string, string>);
  const code = typeof b.code === 'string' && b.code.length < 2000 ? b.code : null;
  const waba = soloDigitos(b.waba_id);
  if (!code || !waba) return c.json({ error: 'Meta no terminó el proceso. Intenta de nuevo.' }, 400);

  const graph = async (ruta: string, token: string, init: { metodo?: string; json?: unknown } = {}) => {
    const r = await fetch(`https://graph.facebook.com/${VERSION_GRAPH}/${ruta}`, {
      method: init.metodo ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(init.json ? { 'Content-Type': 'application/json' } : {}) },
      body: init.json ? JSON.stringify(init.json) : undefined,
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    return { ok: r.ok, j, error: r.ok ? undefined : (j.error?.message as string | undefined) ?? `HTTP ${r.status}` };
  };

  // 1. Código → token de negocio (el código vence en segundos).
  const q = new URLSearchParams({ client_id: env.META_APP_ID, client_secret: env.WHATSAPP_APP_SECRET, code });
  const tr = await fetch(`https://graph.facebook.com/${VERSION_GRAPH}/oauth/access_token?${q}`);
  const tj = (await tr.json().catch(() => ({}))) as { access_token?: string; error?: { message?: string } };
  if (!tr.ok || !tj.access_token) return c.json({ error: 'Meta no aceptó la conexión. Intenta de nuevo.', pasos: { meta: tj.error?.message ?? tr.status } }, 502);
  const token = tj.access_token;

  const pasos: Record<string, unknown> = { waba };
  // 2. Número: el que mandó el navegador o el primero de la cuenta.
  let phone = soloDigitos(b.phone_number_id);
  const nums = await graph(`${waba}/phone_numbers?fields=id,display_phone_number,verified_name`, token);
  if (!phone) phone = nums.j.data?.[0]?.id ?? null;
  const num = (nums.j.data ?? []).find((n: { id: string }) => n.id === phone);
  pasos.numero = num ? { id: num.id, nombre: num.verified_name, terminacion: String(num.display_phone_number ?? '').slice(-4) } : phone;
  // 3. Suscribir la cuenta a esta app (sin esto no llegan los toques de Confirmar / Cancelar).
  const sub = await graph(`${waba}/subscribed_apps`, token, { metodo: 'POST' });
  pasos.suscrita = sub.ok || sub.error;
  // 4. Coexistencia: el número ya está registrado (no se llama /register). Sincronizar contactos e historial.
  if (phone) {
    for (const tipo of ['smb_app_state_sync', 'history'] as const) {
      const s = await graph(`${phone}/smb_app_data`, token, { metodo: 'POST', json: { messaging_product: 'whatsapp', sync_type: tipo } });
      pasos[tipo] = s.ok ? s.j.request_id ?? true : s.error;
    }
    const estado = await graph(`${phone}?fields=is_on_biz_app,platform_type`, token);
    pasos.coexistencia = estado.ok ? { enApp: estado.j.is_on_biz_app, plataforma: estado.j.platform_type } : estado.error;
  }
  const registro = { en: new Date().toISOString(), phoneId: phone, ...pasos };
  await supabaseAdmin(env).from('ajustes').upsert({ clave: ALTA, valor: registro, actualizado: new Date().toISOString() });
  return c.json({ ok: Boolean(phone) && sub.ok, phoneId: phone, cambiarPhoneId: Boolean(phone && phone !== env.WHATSAPP_PHONE_ID), pasos });
});

// ── Aviso masivo del nuevo enlace (20 dic 2026) a los clientes que venían de Weibook ──
// Meta limita los mensajes que inicia el negocio a ~250 números distintos por día (negocio sin verificar), así que se
// manda por tandas. Cada llamada envía a lo más 40 (límite de subpeticiones del Worker) y el panel repite hasta
// completar la tanda. Nadie recibe el aviso dos veces: queda anotado en avisos_whatsapp.
const LOTE = 40;
const ORIGEN = 'Importado de Weibook%';

async function graphGet(env: Env, ruta: string) {
  const r = await fetch(`https://graph.facebook.com/${VERSION_GRAPH}/${ruta}`, { headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}

/** La cuenta de WhatsApp Business (WABA) que tiene el número configurado en el Worker. */
// Si el token no deja ver sus cuentas (pasa con tokens de usuario del sistema), el admin guarda el ID en Equipo.
const WABA = 'whatsapp_waba';
async function wabaDelNumero(env: Env): Promise<string | null> {
  const { data } = await supabaseAdmin(env).from('ajustes').select('valor').eq('clave', WABA).maybeSingle();
  if (typeof data?.valor === 'string' && data.valor) return data.valor;
  const dbg = await graphGet(env, `debug_token?input_token=${encodeURIComponent(env.WHATSAPP_TOKEN!)}`);
  const ids = new Set<string>();
  for (const sc of (dbg.j.data?.granular_scopes ?? []) as { scope: string; target_ids?: string[] }[])
    if (sc.scope.startsWith('whatsapp_business')) (sc.target_ids ?? []).forEach((i) => ids.add(i));
  for (const id of ids) {
    const nums = await graphGet(env, `${id}/phone_numbers?fields=id`);
    if ((nums.j.data ?? []).some((n: { id: string }) => n.id === env.WHATSAPP_PHONE_ID)) return id;
  }
  return null;
}

// somosstyle.com/whatsapp abre el chat con Snoop. Meta no acepta enlaces wa.me en los botones de plantilla, así que el
// botón apunta aquí y el Worker redirige. El número se guarda en ajustes (Equipo → WhatsApp).
const CONTACTO = 'whatsapp_contacto';
async function leerContacto(env: Env): Promise<string | null> {
  const { data } = await supabaseAdmin(env).from('ajustes').select('valor').eq('clave', CONTACTO).maybeSingle();
  return typeof data?.valor === 'string' ? data.valor : null;
}

whatsapp.get('/whatsapp/snoop', async (c) => {
  const tel = await leerContacto(c.env).catch(() => null);
  if (!tel) return c.redirect(`${c.env.APP_URL}/reservar`, 302);
  return c.redirect(`https://wa.me/${telefonoWhatsApp(tel)}?text=${encodeURIComponent('Hola Snoop, te escribo para agendar en Renew Style.')}`, 302);
});

whatsapp.post('/whatsapp/contacto', requiere('admin'), async (c) => {
  const b = await c.req.json<{ telefono?: string }>().catch(() => ({}) as { telefono?: string });
  const tel = normalizarTelefono(String(b.telefono ?? ''));
  if (!tel) return c.json({ error: 'Escribe un WhatsApp de 10 dígitos.' }, 400);
  await supabaseAdmin(c.env).from('ajustes').upsert({ clave: CONTACTO, valor: tel, actualizado: new Date().toISOString() });
  return c.json({ ok: true, contacto: tel });
});

async function conteoAviso(env: Env) {
  const sb = supabaseAdmin(env);
  const [total, ok, fallo] = await Promise.all([
    sb.from('clientes').select('id', { count: 'exact', head: true }).like('notas', ORIGEN),
    sb.from('avisos_whatsapp').select('cliente_id', { count: 'exact', head: true }).eq('plantilla', PLANTILLAS.avisoEnlace).eq('ok', true),
    sb.from('avisos_whatsapp').select('cliente_id', { count: 'exact', head: true }).eq('plantilla', PLANTILLAS.avisoEnlace).eq('ok', false),
  ]);
  const t = total.count ?? 0, e = ok.count ?? 0, f = fallo.count ?? 0;
  return { total: t, enviados: e, fallidos: f, pendientes: Math.max(0, t - e - f) };
}

whatsapp.get('/whatsapp/aviso', requiere('admin'), async (c) => {
  const env = c.env;
  const conteo = await conteoAviso(env);
  let plantilla: { estado: string; categoria: string; cuerpo: string | null } | null = null;
  let waba: string | null = null;
  if (waConfigurado(env)) {
    waba = await wabaDelNumero(env).catch(() => null);
    if (waba) {
      const r = await graphGet(env, `${waba}/message_templates?name=${PLANTILLAS.avisoEnlace}&fields=name,status,category,language,components`);
      const t = (r.j.data ?? []).find((x: { name: string; language: string }) => x.name === PLANTILLAS.avisoEnlace && x.language === IDIOMA);
      if (t) plantilla = { estado: t.status, categoria: t.category, cuerpo: (t.components ?? []).find((x: { type: string }) => x.type === 'BODY')?.text ?? null };
    }
  }
  return c.json({ configurado: waConfigurado(env), waba: Boolean(waba), plantilla, texto: AVISO_ENLACE, contacto: await leerContacto(env), ...conteo });
});

whatsapp.post('/whatsapp/aviso/waba', requiere('admin'), async (c) => {
  const b = await c.req.json<{ waba?: string }>().catch(() => ({}) as { waba?: string });
  const id = String(b.waba ?? '').trim();
  if (!/^\d{6,20}$/.test(id)) return c.json({ error: 'Escribe el ID de la cuenta: solo números.' }, 400);
  await supabaseAdmin(c.env).from('ajustes').upsert({ clave: WABA, valor: id, actualizado: new Date().toISOString() });
  return c.json({ ok: true });
});

whatsapp.post('/whatsapp/aviso/plantilla', requiere('admin'), async (c) => {
  const env = c.env;
  if (!waConfigurado(env)) return c.json({ error: 'WhatsApp aún no está configurado.' }, 409);
  const waba = await wabaDelNumero(env);
  if (!waba) return c.json({ error: 'No encontramos la cuenta de WhatsApp Business del número.' }, 409);
  const r = await fetch(`https://graph.facebook.com/${VERSION_GRAPH}/${waba}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: PLANTILLAS.avisoEnlace,
      language: IDIOMA,
      category: 'UTILITY',
      components: [
        { type: 'BODY', text: AVISO_ENLACE.cuerpo, example: { body_text: [['Ana']] } },
        { type: 'FOOTER', text: AVISO_ENLACE.pie },
        { type: 'BUTTONS', buttons: [
          { type: 'URL', text: AVISO_ENLACE.botonEnlace, url: `${env.APP_URL}/reservar` },
          { type: 'URL', text: AVISO_ENLACE.botonContacto, url: `${env.APP_URL}/whatsapp` },
        ] },
      ],
    }),
  });
  const j = (await r.json().catch(() => ({}))) as Record<string, any>;
  if (!r.ok) return c.json({ error: j.error?.error_user_msg ?? j.error?.message ?? 'Meta no aceptó la plantilla.' }, 502);
  return c.json({ ok: true, estado: j.status, categoria: j.category });
});

whatsapp.post('/whatsapp/aviso/enviar', requiere('admin'), async (c) => {
  const env = c.env;
  if (!waConfigurado(env)) return c.json({ error: 'WhatsApp aún no está configurado.' }, 409);
  const b = await c.req.json<{ limite?: number; prueba?: string }>().catch(() => ({}) as { limite?: number; prueba?: string });
  // Prueba: a un número suelto, sin anotar nada.
  if (b.prueba !== undefined) {
    const tel = normalizarTelefono(String(b.prueba));
    if (!tel) return c.json({ error: 'Escribe un teléfono de 10 dígitos.' }, 400);
    const ok = await waAvisoEnlace(env, 'Prueba', tel);
    return ok ? c.json({ ok: true }) : c.json({ error: 'Meta no envió la prueba. Revisa que la plantilla esté aprobada.' }, 502);
  }
  const limite = Math.min(LOTE, Math.max(1, Math.floor(Number(b.limite) || LOTE)));
  const sb = supabaseAdmin(env);
  const { data: hechos } = await sb.from('avisos_whatsapp').select('cliente_id').eq('plantilla', PLANTILLAS.avisoEnlace);
  const ya = new Set((hechos ?? []).map((x) => x.cliente_id as string));
  const { data: lista, error } = await sb.from('clientes').select('id, nombre, telefono')
    .like('notas', ORIGEN).eq('sin_whatsapp', false).order('creado', { ascending: false }).limit(1000);
  if (error) return c.json({ error: 'No se pudo leer la lista de clientes.' }, 500);
  const toca = (lista ?? []).filter((x) => !ya.has(x.id)).slice(0, limite);
  const filas: { cliente_id: string; plantilla: string; ok: boolean; error: string | null }[] = [];
  for (const cl of toca) {
    const ok = await waAvisoEnlace(env, cl.nombre, cl.telefono).catch(() => false);
    filas.push({ cliente_id: cl.id, plantilla: PLANTILLAS.avisoEnlace, ok, error: ok ? null : 'Meta no lo envió' });
  }
  if (filas.length) await sb.from('avisos_whatsapp').upsert(filas);
  return c.json({ ok: true, loteOk: filas.filter((f) => f.ok).length, loteFallo: filas.filter((f) => !f.ok).length, ...(await conteoAviso(env)) });
});
