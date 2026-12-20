import type { SupabaseClient } from '@supabase/supabase-js';
import type { Env } from '../env';

// Avisos al celular del equipo (Web Push estándar, gratis): el navegador del celular guarda una "suscripción" y el
// Worker le manda un mensaje cifrado al servicio de avisos de ese navegador (Google, Apple, Mozilla o Microsoft).
// - Cifrado del contenido: RFC 8291 (aes128gcm). Identificación del remitente: VAPID, RFC 8292.
// - Las llaves VAPID se crean solas la primera vez y se guardan en la tabla push_vapid (solo la llave de servicio
//   la lee), así no hay que dar de alta ningún secreto. Si se pierden, cada quien vuelve a activar los avisos.
// Nada de aquí lanza hacia la reserva: si un aviso falla, la cita ya quedó guardada.

const enc = new TextEncoder();

export const b64url = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const desdeB64url = (s: string) => {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(t, (c) => c.charCodeAt(0));
};

const unir = (...partes: Uint8Array[]) => {
  const r = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { r.set(p, i); i += p.length; }
  return r;
};

async function hmac(llave: Uint8Array, datos: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', llave, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, datos));
}

/** Servicios de avisos de los navegadores. A otra dirección no se manda nada (evita usar el Worker de puente). */
const SERVICIO_PUSH = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com)$/;

export function endpointValido(e: unknown): e is string {
  if (typeof e !== 'string' || e.length > 1000) return false;
  try {
    const u = new URL(e);
    return u.protocol === 'https:' && !u.port && SERVICIO_PUSH.test(u.hostname);
  } catch {
    return false;
  }
}

export interface Vapid { publica: string; privada: JsonWebKey }

/** Llaves VAPID de Somos Style. La primera vez las crea y las guarda. */
export async function llavesVapid(sb: SupabaseClient): Promise<Vapid> {
  const leer = async () => (await sb.from('push_vapid').select('publica, privada').eq('id', 1).maybeSingle()).data as Vapid | null;
  const hay = await leer();
  if (hay) return hay;
  const par = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const privada = (await crypto.subtle.exportKey('jwk', par.privateKey)) as JsonWebKey;
  const publica = b64url((await crypto.subtle.exportKey('raw', par.publicKey)) as ArrayBuffer);
  // Si dos peticiones las crean a la vez, se queda la primera y las dos usan esa.
  const { error } = await sb.from('push_vapid').upsert({ id: 1, publica, privada }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error(`push_vapid: ${error.message}`);
  return (await leer()) ?? { publica, privada };
}

/** Encabezado Authorization de VAPID para el servicio de avisos de ese endpoint. */
export async function firmaVapid(endpoint: string, v: Vapid, contacto: string, ahora = Date.now()) {
  const cab = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const datos = b64url(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(ahora / 1000) + 12 * 3600, sub: contacto })));
  const { d, x, y } = v.privada;
  const llave = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d, x, y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, llave, enc.encode(`${cab}.${datos}`));
  return `vapid t=${cab}.${datos}.${b64url(firma)}, k=${v.publica}`;
}

/** Cifra el contenido para una suscripción (RFC 8291, un solo registro aes128gcm). */
export async function cifrar(texto: string, p256dh: string, auth: string) {
  const uaPublica = desdeB64url(p256dh);
  const secreto = desdeB64url(auth);
  const efimera = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublica = new Uint8Array((await crypto.subtle.exportKey('raw', efimera.publicKey)) as ArrayBuffer);
  const ua = await crypto.subtle.importKey('raw', uaPublica, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const compartido = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: ua } as unknown as SubtleCryptoDeriveKeyAlgorithm, efimera.privateKey, 256));

  const prkLlave = await hmac(secreto, compartido);
  const ikm = await hmac(prkLlave, unir(enc.encode('WebPush: info\0'), uaPublica, asPublica, new Uint8Array([1])));
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(sal, ikm);
  const cek = (await hmac(prk, unir(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, unir(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, unir(enc.encode(texto), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return unir(sal, rs, new Uint8Array([asPublica.length]), asPublica, cifrado);
}

export interface Suscripcion { endpoint: string; p256dh: string; auth: string }
export interface Aviso { titulo: string; cuerpo: string; url: string; tag?: string }

/** Manda un aviso. Devuelve el código HTTP del servicio (201 = entregado; 404/410 = esa suscripción ya no existe). */
export async function enviarPush(env: Env, v: Vapid, s: Suscripcion, a: Aviso) {
  const res = await fetch(s.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await firmaVapid(s.endpoint, v, env.APP_URL || 'https://somosstyle.com'),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(24 * 3600), // si el celular está apagado, el aviso espera hasta un día
      Urgency: 'high',
    },
    body: await cifrar(JSON.stringify(a), s.p256dh, s.auth),
  });
  return res.status;
}

type Fila = Suscripcion & { perfil_id: string; todas: boolean };

/**
 * Avisa a quien atiende la cita y a los administradores que pidieron recibir las de todos. A cada quien le llega
 * una sola vez por celular (soloEl: solo a los celulares de barberoId). aviso(paraElBarbero) arma el texto: al barbero no hace falta decirle "con él".
 */
export async function avisarEquipo(env: Env, sb: SupabaseClient, barberoId: string, aviso: (paraElBarbero: boolean) => Aviso, excepto?: string, soloEl = false) {
  let q = sb.from('push_suscripciones').select('endpoint, p256dh, auth, perfil_id, todas, perfiles!inner(activo, rol)').eq('perfiles.activo', true);
  q = soloEl ? q.eq('perfil_id', barberoId) : q.or(`perfil_id.eq.${barberoId},todas.eq.true`);
  const { data, error } = await q;
  if (error) return 0; // sin la tabla (antes de la migración) no hay a quién avisar
  const filas = (data ?? []) as unknown as (Fila & { perfiles: { activo: boolean; rol: string } })[];
  const destinos = filas.filter((f) => f.perfil_id !== excepto && (f.perfil_id === barberoId || f.perfiles.rol === 'admin'));
  if (!destinos.length) return 0;
  const v = await llavesVapid(sb);
  let entregados = 0;
  await Promise.all(destinos.map(async (f) => {
    try {
      const st = await enviarPush(env, v, f, aviso(f.perfil_id === barberoId));
      if (st === 404 || st === 410) await sb.from('push_suscripciones').delete().eq('endpoint', f.endpoint);
      else if (st >= 200 && st < 300) { entregados++; await sb.from('push_suscripciones').update({ usado: new Date().toISOString() }).eq('endpoint', f.endpoint); }
      else console.error('aviso al celular', st, new URL(f.endpoint).hostname);
    } catch (e) {
      console.error('aviso al celular', e);
    }
  }));
  return entregados;
}

/** Texto del aviso de una cita (nueva, confirmada o cancelada): "Nueva cita · Juan Pérez" / "Corte · sáb 20 dic, 10:00 a. m.". */
export function avisoCitaNueva(zona: string, c: { cliente: string; servicio: string; inicio: string; barbero?: string | null; token?: string }, barberoId?: string, que = 'Nueva cita') {
  const cuando = new Intl.DateTimeFormat('es-MX', { timeZone: zona, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
    .format(new Date(c.inicio)).replace(/\./g, '');
  return (paraElBarbero: boolean): Aviso => ({
    titulo: `${que} · ${c.cliente}`,
    cuerpo: `${c.servicio} · ${cuando}${!paraElBarbero && c.barbero ? ` · con ${c.barbero.trim().split(' ')[0]}` : ''}`,
    url: `/equipo/agenda?dia=${new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date(c.inicio))}${barberoId ? `&barbero=${barberoId}` : ''}`,
    tag: c.token ? `cita-${c.token}` : undefined,
  });
}
