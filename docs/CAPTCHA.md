# Captcha (Cloudflare Turnstile)

Protege de bots los formularios públicos: **reservar cita**, **lista de espera** y, si se activa en Supabase,
el **acceso del equipo**. Es gratis. Casi siempre es invisible; solo aparece una casilla cuando Cloudflare duda.

Sin llaves, la app funciona igual que antes (no se carga nada). `/api/salud` muestra `captcha.llaveSitio` y `captcha.secreta`.

## 1. Crear el widget en Cloudflare

Panel de Cloudflare → **Turnstile** → **Add widget**:

- Nombre: `Somos Style`
- Hostnames: `snoopstyle.jep.digital`, `somosstyle.com`, `www.somosstyle.com` (se pueden poner desde ya, aunque el dominio aún no esté comprado).
- Widget mode: **Managed**.
- Pre-clearance: No.

Cloudflare entrega dos llaves: **Site Key** (pública) y **Secret Key**.

## 2. Ponerlas en el Worker `freshstyletest`

Workers & Pages → `freshstyletest` → **Settings → Variables and Secrets** (de *runtime*, no de Build):

| Nombre | Tipo | Valor |
|---|---|---|
| `TURNSTILE_SITE_KEY` | Text | Site Key |
| `TURNSTILE_SECRET_KEY` | Secret | Secret Key |

El Worker exige el captcha solo cuando tiene **las dos**. Si Cloudflare no responde al verificar, deja pasar la reserva
(nunca se tumba la agenda por una caída de Turnstile).

> Ojo: Workers Builds vuelve a aplicar `wrangler.jsonc` en cada push. Si la variable de texto desaparece después de un
> despliegue, guárdala también como **Secret** (funciona igual) o agrégala a `vars` en `wrangler.jsonc`.

## 3. (Opcional) Acceso del equipo en Supabase

El inicio de sesión va directo a Supabase, así que ahí lo valida Supabase:

Supabase → proyecto SnoopStyle → **Authentication → Attack Protection** → *Enable Captcha protection* →
proveedor **Turnstile by Cloudflare** → pega la misma **Secret Key** → Save.

Hazlo **después** del paso 2: la app ya manda el token al entrar en cuanto el Worker tiene la Site Key.
Si activas esto en Supabase sin la Site Key en el Worker, nadie podrá entrar.

## Cambio de dominio a somosstyle.com

Solo hay que confirmar que `somosstyle.com` (y `www.`) estén en los Hostnames del widget. Las llaves no cambian.

## Pruebas locales

Llaves de prueba de Cloudflare (siempre pasan): Site Key `1x00000000000000000000AA`,
Secret `1x0000000000000000000000000000000AA`. Ponlas en `.dev.vars`.
