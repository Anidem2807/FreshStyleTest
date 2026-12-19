# Despliegue de Somos Style

Todo usa planes gratuitos. Tiempo total la primera vez: unos 30 minutos.
Orden: **Supabase → Cloudflare → primer administrador → Resend** (Resend se necesita hasta la Fase 2).

## 1. Supabase (base de datos y cuentas del equipo)

1. En [supabase.com](https://supabase.com) crea un proyecto llamado `snoopstyle`, región **East US (Ohio)** o la más cercana a México. Guarda la contraseña de la base.
2. Abre **SQL Editor → New query**, pega todo `supabase/instalar-todo.sql` y presiona **Run**. Crea las tablas, las reglas de seguridad, los 149 perfumes con su número y los 5 servicios de Renew Style.
   - Si cambias algo en `supabase/migrations` o en los datos, vuelve a generar el archivo con `./scripts/sql-completo.sh`.
3. **Authentication → Sign In / Providers → Email**: desactiva **Allow new users to sign up**. Las cuentas del equipo solo las crea el administrador desde la app.
4. **Project Settings → API Keys**: copia la llave **secret** (`sb_secret_…`). Es secreta: va solo como secreto del Worker (`SUPABASE_SERVICE_ROLE_KEY`), nunca en el navegador ni en git. La publicable (`sb_publishable_…`) ya está en `wrangler.jsonc`.

## 2. Cloudflare (la app y la API en somosstyle.com)

Requisito: el dominio `somosstyle.com` debe estar en tu cuenta de Cloudflare. La mudanza desde `snoopstyle.jep.digital` está en [DOMINIO.md](DOMINIO.md).

```bash
npm ci
npx wrangler login
# wrangler.jsonc ya trae SUPABASE_URL y la llave publicable (sb_publishable_) del proyecto snoopstyle. Solo falta el secreto:
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npm run deploy
```

`wrangler deploy` crea el Worker `snoopstyle` y, por la sección `routes` de `wrangler.jsonc`, el dominio
`somosstyle.com` (y el viejo `snoopstyle.jep.digital`) con su registro DNS y certificado. No hay que crear el DNS a mano.

Comprobación: `https://somosstyle.com/api/salud` responde `{"ok":true}` y `/catalogo` muestra los perfumes.

### Publicación automática (Workers Builds)

El Worker `snoopstyle` está conectado al repositorio en Cloudflare (Workers & Pages → snoopstyle → Settings → Build):
rama de producción `snoopstyle`, build `npm run build`, deploy `npx wrangler deploy`. Cada push a esa rama se publica solo.
Cambiar la rama en el panel no lanza un build; hace falta un push nuevo o **Retry deployment**.

## 3. Primer administrador

```bash
SUPABASE_URL=https://TU-PROYECTO.supabase.co SUPABASE_SERVICE_ROLE_KEY=… \
  node scripts/crear-admin.mjs "Cheke" tu@correo.com 'una-contraseña-larga'
```

Entra en `https://somosstyle.com/entrar`. En **Equipo** agrega a Snoop (rol Barbero, recibe el horario
de Weibook: L–V 10:00–19:00, sábado 10:00–17:00; la comida u otros pendientes los aparta él bloqueando horarios) y a los vendedores.

## 4. Resend (correos de citas, Fase 2)

1. En [resend.com](https://resend.com) → **Domains → Add domain** → `somosstyle.com`.
2. Resend te da 3 registros (MX, TXT de SPF y TXT de DKIM). Agrégalos en Cloudflare → `somosstyle.com` → **DNS**,
   con el proxy apagado (nube gris). Espera a que Resend marque el dominio como **Verified**.
3. **API Keys → Create** con permiso *Sending access* y guárdala: `npx wrangler secret put RESEND_API_KEY`.

El remitente se configura en `wrangler.jsonc → vars.CORREO_REMITENTE` (hoy `Renew Style <citas@somosstyle.com>`; `somosstyle.com` ya está verificado en Resend).

## Desarrollo local

```bash
cp .dev.vars.example .dev.vars   # llena las llaves de un proyecto de Supabase de prueba
npm run dev                      # app en http://localhost:5173 y API en :8787
npm test                         # pruebas de precios, búsqueda y API
./scripts/probar-sql.sh          # prueba el esquema en un Postgres 16 local (PGHOST, PGPORT, PGUSER)
```

## Respaldos

Respaldo diario a Cloudflare R2 (bucket `somosstyle-respaldos`), qué cubre y cómo restaurar: [RESPALDOS.md](RESPALDOS.md).
