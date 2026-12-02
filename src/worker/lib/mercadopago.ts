import type { Env } from '../env';

// Mercado Pago (Checkout Pro) por su API REST, sin SDK. Las llaves salen de secretos del Worker:
// MP_ACCESS_TOKEN, MP_PUBLIC_KEY y MP_WEBHOOK_SECRET. Al entregar se cambian por las de Snoop.
const API = 'https://api.mercadopago.com';

export const mpConfigurado = (env: Env) => !!env.MP_ACCESS_TOKEN;

export interface CuentaMp { id: number; nickname: string; site_id: string; prueba: boolean }
let cuentaCache: { token: string; cuenta: CuentaMp; hasta: number } | null = null;

/**
 * Cuenta dueña del token (sin exponer el token). Sirve para saber si estamos en modo prueba:
 * credenciales TEST- o cuenta "usuario de prueba" de Mercado Pago.
 */
export async function cuentaMp(env: Env): Promise<CuentaMp | null> {
  if (!env.MP_ACCESS_TOKEN) return null;
  if (cuentaCache && cuentaCache.token === env.MP_ACCESS_TOKEN && cuentaCache.hasta > Date.now()) return cuentaCache.cuenta;
  const r = await fetch(`${API}/users/me`, { headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` } }).catch(() => null);
  if (!r?.ok) return null;
  const j = (await r.json()) as { id: number; nickname: string; site_id: string; tags?: string[] };
  const cuenta = { id: j.id, nickname: j.nickname, site_id: j.site_id, prueba: env.MP_ACCESS_TOKEN.startsWith('TEST-') || !!j.tags?.includes('test_user') };
  cuentaCache = { token: env.MP_ACCESS_TOKEN, cuenta, hasta: Date.now() + 10 * 60e3 };
  return cuenta;
}

export interface Preferencia {
  pagoId: string;
  titulo: string;
  monto: number;
  email?: string | null;
  nombre?: string;
  vence?: string | null;
  regreso: string; // URL de la cita: ahí vuelve el cliente al terminar
}

/** Crea la preferencia y devuelve la URL a donde se manda al cliente. */
export async function crearPreferencia(env: Env, p: Preferencia): Promise<{ id: string; url: string }> {
  if (!env.MP_ACCESS_TOKEN) throw new Error('Mercado Pago no está configurado');
  const sep = p.regreso.includes('?') ? '&' : '?';
  // En modo prueba no se manda el correo del cliente: si es de una cuenta real de Mercado Pago, mezcla
  // cuenta de prueba con real y Mercado Pago bloquea el pago ("parece que estás haciendo una prueba").
  const prueba = env.MP_ACCESS_TOKEN.startsWith('TEST-') || (await cuentaMp(env))?.prueba === true;
  const r = await fetch(`${API}/checkout/preferences`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': p.pagoId },
    body: JSON.stringify({
      items: [{ id: p.pagoId, title: p.titulo, quantity: 1, unit_price: p.monto, currency_id: 'MXN' }],
      external_reference: p.pagoId,
      payer: p.email && !prueba ? { email: p.email, name: p.nombre } : p.nombre ? { name: p.nombre } : undefined,
      back_urls: { success: `${p.regreso}${sep}pago=ok`, pending: `${p.regreso}${sep}pago=pendiente`, failure: `${p.regreso}${sep}pago=error` },
      auto_return: 'approved',
      notification_url: `${env.APP_URL}/api/mercadopago/webhook`,
      statement_descriptor: 'RENEWSTYLE',
      ...(p.vence ? { expires: true, expiration_date_to: p.vence, date_of_expiration: p.vence } : {}),
    }),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; init_point?: string; sandbox_init_point?: string; message?: string };
  if (!r.ok || !j.id || !j.init_point) throw new Error(j.message || `Mercado Pago respondió ${r.status}`);
  // Las credenciales de prueba antiguas empiezan con TEST-: esas usan el sandbox.
  return { id: j.id, url: env.MP_ACCESS_TOKEN.startsWith('TEST-') && j.sandbox_init_point ? j.sandbox_init_point : j.init_point };
}

export interface PagoMp { id: number; status: string; external_reference: string | null; transaction_amount: number; payment_type_id?: string; payment_method_id?: string; date_approved?: string | null }

export async function leerPago(env: Env, id: string): Promise<PagoMp> {
  const r = await fetch(`${API}/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` } });
  if (!r.ok) throw new Error(`Mercado Pago respondió ${r.status}`);
  return (await r.json()) as PagoMp;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/**
 * Verifica la firma del webhook (cabecera x-signature: "ts=…,v1=…").
 * Manifiesto: id:{data.id};request-id:{x-request-id};ts:{ts};  firmado con HMAC-SHA256 y la clave secreta.
 */
export async function firmaValida(secreto: string, firma: string | undefined, requestId: string | undefined, dataId: string, ahora = Date.now()) {
  if (!firma) return false;
  const partes = Object.fromEntries(firma.split(',').map((p) => p.trim().split('=') as [string, string]));
  const { ts, v1 } = partes;
  if (!ts || !v1) return false;
  const ms = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts);
  if (!Number.isFinite(ms) || Math.abs(ahora - ms) > 15 * 60e3) return false; // evita reenvíos viejos
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  const manifiesto = `id:${id};${requestId ? `request-id:${requestId};` : ''}ts:${ts};`;
  const llave = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const esperado = hex(await crypto.subtle.sign('HMAC', llave, new TextEncoder().encode(manifiesto)));
  if (esperado.length !== v1.length) return false;
  let dif = 0;
  for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ v1.charCodeAt(i);
  return dif === 0;
}

/** Monto del anticipo según el ajuste de Snoop. Nunca más que el precio ni menos de $10. */
export function montoAnticipo(precio: number, a: { tipo: 'porcentaje' | 'monto'; valor: number }) {
  const m = a.tipo === 'porcentaje' ? Math.round((precio * a.valor) / 100) : Math.round(a.valor);
  return Math.min(precio, Math.max(10, m));
}
