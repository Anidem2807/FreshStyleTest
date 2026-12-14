# Despliegue de Soft Service

## Supabase
Proyecto `SoftService` (ref `jpdydojmjijnftoznybc`, us-east-1, plan gratis). Migraciones de `supabase/migrations` ya aplicadas.
Falta una **llave secreta** (`sb_secret_…`): Supabase → Project Settings → API Keys → Secret keys → Create.

Auth → URL Configuration: Site URL `https://softservice.jep.digital` (para el correo de "olvidé mi contraseña").

## Cloudflare (Workers Builds desde GitHub)
1. Workers & Pages → Create → Import a repository → `Anidem2807/FreshStyleTest`.
2. Nombre del Worker: `softservice`. Rama de producción: `claude/project-thread-bs92ue` (o `softservice` si se crea esa rama).
3. Build command: `npm run build` · Deploy command: `npx wrangler deploy`.
4. Settings → Variables and Secrets (tipo Secret, en runtime, no en Build):
   - `SUPABASE_SERVICE_ROLE_KEY` = la llave `sb_secret_…`
   - `RESEND_API_KEY` (puede ser la misma de Somos Style; el dominio `mail.jep.digital` ya está verificado)
   - opcionales: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`
5. El dominio `softservice.jep.digital` lo crea el propio deploy (`routes` con `custom_domain` en wrangler.jsonc).
6. Comprobar: `https://softservice.jep.digital/api/salud` → `supabase: true`.

## Respaldos (R2)
El plan gratis de Supabase no incluye respaldos descargables. El Worker respalda a R2 cada día a las 3:00 (CDMX):
un JSON por tabla en `respaldos/AAAA-MM-DD/`, guarda 30 días.
Bucket `softservice-respaldos` ya creado y ligado como `RESPALDOS` en `wrangler.jsonc`.

## WhatsApp
Un solo número de la plataforma con una plantilla de Utilidad `aviso_cita` (es_MX):
cuerpo `{{1}}: {{2}}` ({{1}} negocio, {{2}} texto del aviso). Sin secretos de WhatsApp los avisos quedan como "simulado" en la Bandeja.

## Dominio propio (después)
Con `softservice.mx` (o el que se compre) en Cloudflare: ruta `*.softservice.mx/*` al Worker y variable `DOMINIO_BASE=softservice.mx`,
y `<meta name="dominio-base">` en index.html. Cada negocio queda en `slug.softservice.mx`. El certificado comodín de primer nivel es gratis.
