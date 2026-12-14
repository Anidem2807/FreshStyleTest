# Soft Service

SaaS de agenda, avisos y finanzas para negocios con citas (barberías, salones, uñas, spas, consultorios…).
Cloudflare Workers (app + API) · Supabase (Postgres + Auth) · Resend (correo) · WhatsApp Cloud API (Meta) · R2 (respaldos).

- `src/worker` API en Hono: registro, demo efímera, reservas públicas, panel (`/api/p/*`), cron.
- `src/web` app en Preact, mobile first, Material 3 con tema por negocio (3 colores → variables CSS).
- `src/shared` giros, planes, tipos y cálculo de horarios (lo usan ambos lados).
- `supabase/migrations` esquema multi-negocio (RLS activo sin políticas: solo el Worker con la llave secreta lee/escribe).

```sh
npm install
npm run typecheck && npm test && npm run build
npm run dev   # vite + wrangler dev (necesita .dev.vars con SUPABASE_SERVICE_ROLE_KEY)
```

Despliegue: ver `docs/DESPLIEGUE.md`.
