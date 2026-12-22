import type { SupabaseClient } from '@supabase/supabase-js';

// Cambio de la contraseña propia (pantalla Mi cuenta). Va directo a Supabase Auth: el Worker nunca la ve.

export class ErrorClave extends Error {
  constructor(message: string, public campo?: 'actual' | 'nueva') { super(message); }
}

type Falla = { code?: string; message?: string };
const esCaptcha = (e: Falla | null) => !!e && (e.code === 'captcha_failed' || /captcha/i.test(e.message ?? ''));

/** Qué pasó, en palabras de la persona, y en qué campo se corrige. */
export function explicarClave(e: Falla, al: 'comprobar' | 'cambiar', mensajeCaptcha: string): ErrorClave {
  if (esCaptcha(e)) return new ErrorClave(mensajeCaptcha);
  switch (e.code) {
    case 'invalid_credentials':
    case 'current_password_invalid':
      return new ErrorClave('Esa no es tu contraseña actual.', 'actual');
    case 'same_password':
      return new ErrorClave('La contraseña nueva debe ser distinta a la actual.', 'nueva');
    case 'weak_password':
      return new ErrorClave('Esa contraseña es fácil de adivinar. Prueba una más larga, con letras y números.', 'nueva');
    case 'user_banned':
      return new ErrorClave('Tu cuenta está pausada. Pídele acceso al administrador.');
    case 'over_request_rate_limit':
      return new ErrorClave('Demasiados intentos. Espera unos minutos e intenta de nuevo.');
  }
  if (e.message === 'Invalid login credentials') return new ErrorClave('Esa no es tu contraseña actual.', 'actual');
  return new ErrorClave(al === 'comprobar' ? 'No se pudo comprobar tu contraseña. Revisa tu señal e intenta de nuevo.' : 'No se pudo cambiar tu contraseña. La de antes sigue sirviendo.');
}

/**
 * Comprueba la contraseña actual y pone la nueva. Comprobarla vuelve a iniciar sesión en este dispositivo: así un
 * celular desbloqueado en otras manos no basta para cambiarla, y la sesión queda reciente, como la puede pedir Supabase.
 * Devuelve si se cerró la sesión en los demás dispositivos.
 */
export async function cambiarClave(sb: SupabaseClient, actual: string, nueva: string, token: () => Promise<string>, mensajeCaptcha: string): Promise<{ otrasCerradas: boolean }> {
  if (nueva.length < 8) throw new ErrorClave('La contraseña nueva debe tener al menos 8 caracteres.', 'nueva');
  if (nueva === actual) throw explicarClave({ code: 'same_password' }, 'cambiar', mensajeCaptcha);

  // El correo se pide a Supabase: el guardado en el dispositivo puede ser viejo si el administrador lo cambió.
  const { data: yo, error: sinYo } = await sb.auth.getUser();
  if (sinYo || !yo.user?.email) throw explicarClave({}, 'comprobar', mensajeCaptcha);
  const email = yo.user.email;

  const entrar = async () => sb.auth.signInWithPassword({ email, password: actual, options: { captchaToken: (await token()) || undefined } });
  let { error } = await entrar();
  if (esCaptcha(error)) ({ error } = await entrar()); // token vencido o ya usado: se pide otro una sola vez
  if (error) throw explicarClave(error, 'comprobar', mensajeCaptcha);

  const cambio = await sb.auth.updateUser({ password: nueva, current_password: actual });
  if (cambio.error) throw explicarClave(cambio.error, 'cambiar', mensajeCaptcha);

  const otras = await sb.auth.signOut({ scope: 'others' }).catch((e: Error) => ({ error: e }));
  return { otrasCerradas: !otras.error };
}
