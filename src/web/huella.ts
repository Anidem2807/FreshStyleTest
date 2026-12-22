import { configPublica, supabase } from './api';

// Entrar con huella, Face ID o el PIN del dispositivo (passkeys de Supabase Auth, ver docs/HUELLA.md).
// La huella nunca sale del celular: Supabase solo guarda una llave pública. La contraseña sigue funcionando siempre.

/** Las huellas quedan amarradas a este dominio (Relying Party ID en Supabase). Si cambia, hay que activarlas otra vez. */
const DOMINIO = 'somosstyle.com';

export interface Huella { id: string; friendly_name?: string; created_at: string; last_used_at?: string }

let encendida: Promise<boolean> | null = null;
/** ¿Está encendido en Supabase y estamos en el dominio correcto? En el dominio viejo las huellas no sirven. */
export function huellaEncendida(): Promise<boolean> {
  if (location.hostname !== DOMINIO) return Promise.resolve(false);
  encendida ??= configPublica()
    .then(({ supabaseUrl, supabaseAnonKey }) => fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey } }))
    .then((r) => r.json() as Promise<{ passkeys_enabled?: boolean }>)
    .then((s) => !!s.passkeys_enabled)
    .catch(() => { encendida = null; return false; });
  return encendida;
}

/** ¿Este dispositivo tiene huella, Face ID o PIN que se pueda usar desde el navegador? */
export async function dispositivoConHuella(): Promise<boolean> {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

type Falla = { name?: string; code?: string; message?: string };

/** Qué pasó, en palabras de la persona. `cancelado`: cerró la ventana del celular (no es un error). */
export function explicarFalla(e: Falla, al: 'entrar' | 'activar'): { cancelado: boolean; mensaje: string } {
  const di = (mensaje: string, cancelado = false) => ({ cancelado, mensaje });
  if (e.name === 'NotAllowedError' || e.name === 'AbortError' || e.code === 'ERROR_CEREMONY_ABORTED')
    return di(al === 'entrar' ? 'No se usó la huella. Si aún no la activas, entra con tu contraseña y actívala desde el menú del equipo.' : 'No se activó. Intenta de nuevo cuando quieras.', true);
  switch (e.code) {
    case 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED':
    case 'webauthn_credential_exists':
      return di('Este dispositivo ya tiene tu huella o Face ID activado.');
    case 'webauthn_credential_not_found':
      return di('Esa huella ya no está activa. Entra con tu contraseña y actívala de nuevo desde el menú del equipo.');
    case 'webauthn_challenge_expired':
    case 'webauthn_challenge_not_found':
      return di('Se tardó demasiado. Intenta de nuevo.');
    case 'too_many_passkeys':
      return di('Llegaste al máximo de dispositivos. Quita uno que ya no uses.');
    case 'user_banned':
      return di('Tu cuenta está pausada. Pídele acceso al administrador.');
    case 'over_request_rate_limit':
      return di('Demasiados intentos. Espera unos minutos e intenta de nuevo.');
  }
  return di(al === 'entrar' ? 'No se pudo entrar con huella. Usa tu contraseña.' : 'No se pudo activar en este dispositivo. Intenta de nuevo.');
}

/** Nombre para reconocer el dispositivo en la lista (sirve para saber cuál quitar si se pierde un celular). */
export function nombreDispositivo(ua: string, tactil = 0): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && tactil > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Celular Android' : 'Tablet Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Computadora Windows';
  return 'Computadora';
}

export async function listarHuellas(): Promise<Huella[]> {
  const { data, error } = await (await supabase()).auth.passkey.list();
  if (error) throw error;
  return data ?? [];
}

export async function activarHuella() {
  const sb = await supabase();
  const { data, error } = await sb.auth.registerPasskey();
  if (error || !data) throw error ?? new Error('sin respuesta');
  // El nombre es solo para reconocerlo en la lista: si falla, la huella ya quedó activa.
  await sb.auth.passkey.update({ passkeyId: data.id, friendlyName: nombreDispositivo(navigator.userAgent, navigator.maxTouchPoints) }).catch(() => {});
}

export async function quitarHuella(id: string) {
  const { error } = await (await supabase()).auth.passkey.delete({ passkeyId: id });
  if (error) throw error;
}
