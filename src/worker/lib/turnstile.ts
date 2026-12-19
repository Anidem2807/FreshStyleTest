import type { MiddlewareHandler } from 'hono';
import type { AppEnv, Env } from '../env';

// Cloudflare Turnstile (captcha gratis). Solo se exige cuando el Worker tiene las dos llaves;
// sin ellas las rutas públicas funcionan igual que antes.
export const CABECERA_CAPTCHA = 'X-Captcha';

export const captchaActivo = (env: Env) => Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

/** true si el token es válido. Si Cloudflare no responde, deja pasar (nunca tumbar las reservas). */
export async function verificarCaptcha(env: Env, token: string, ip?: string | null): Promise<boolean> {
  if (!captchaActivo(env)) return true;
  if (!token || token.length > 2048) return false;
  const datos = new FormData();
  datos.append('secret', env.TURNSTILE_SECRET_KEY!);
  datos.append('response', token);
  if (ip) datos.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: datos });
    if (!res.ok) throw new Error(`siteverify ${res.status}`);
    const r = (await res.json()) as { success: boolean; 'error-codes'?: string[] };
    if (!r.success) console.log('Captcha rechazado', JSON.stringify(r['error-codes'] ?? []));
    return r.success;
  } catch (e) {
    console.log('Captcha sin verificar (Cloudflare no respondió)', (e as Error).message);
    return true;
  }
}

/** Middleware para formularios públicos: exige el token de Turnstile en la cabecera X-Captcha. */
export const captcha: MiddlewareHandler<AppEnv> = async (c, next) => {
  const ok = await verificarCaptcha(c.env, c.req.header(CABECERA_CAPTCHA) ?? '', c.req.header('CF-Connecting-IP'));
  if (!ok) return c.json({ error: 'No pudimos confirmar que no eres un robot. Espera un momento e intenta de nuevo.', captcha: true }, 403);
  await next();
};
