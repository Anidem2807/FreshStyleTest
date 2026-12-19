# Respaldos de Somos Style (Cloudflare R2)

El plan gratis de Supabase no deja descargar respaldos. Mientras no se pague Supabase Pro, el Worker guarda
cada día a las **3:00 (CDMX)** una copia en el bucket privado de R2 **`somosstyle-respaldos`** (ligado como `RESPALDOS`).

## Qué se guarda

| En R2 | Qué es | Cuánto dura |
| --- | --- | --- |
| `tablas/AAAA-MM-DD.json.gz` | Todas las tablas de la base (citas, clientes, ventas, catálogo, inventario, finanzas, ajustes…) y la lista de cuentas del equipo, en JSON comprimido | 30 días (se borran solas las más viejas) |
| `fotos/perfumes/…`, `fotos/portafolio/…` | Copia de las fotos subidas a Supabase Storage | No se borran (si alguien borra una foto en la app, aquí sigue) |

- Una tabla nueva entra sola al respaldo: la función `respaldo_tablas()` lee las tablas que existan ese día.
- Las fotos se copian solo las nuevas, hasta 25 por noche (límite del plan gratis de Workers); si se suben más, siguen la noche siguiente.
- Las imágenes del catálogo original viven en el repositorio (`public/img`), no en Storage; ya están respaldadas en git.
- Tamaño hoy: unos KB por día. R2 da 10 GB gratis al mes, así que el costo es $0.

Respaldo manual (para probar o antes de un cambio grande): con sesión de administrador, `POST /api/admin/respaldo`.
El resultado del respaldo nocturno queda en el registro del Worker (Workers & Pages → somosstyle → Logs, busca "Respaldo").

## Qué NO cubre (comparado con Supabase Pro)

| | Este respaldo (R2) | Supabase Pro (US$25/mes) |
| --- | --- | --- |
| Frecuencia | 1 vez al día: si algo se rompe a las 6 pm, se pierde lo del día | Diario, y con PITR (extra) hasta el segundo |
| Restaurar | Manual, con los scripts de abajo (unos 15–30 min) | Un botón en el panel |
| Qué copia | Los datos de las tablas, las cuentas (sin contraseñas) y las fotos | La base completa, tal cual |
| Estructura (tablas, reglas, funciones) | No: se rehace con `supabase/instalar-todo.sql` del repositorio | Sí |
| Contraseñas del equipo | No: al restaurar en un proyecto nuevo cada quien recibe una temporal | Sí |
| Dónde vive | Cloudflare (fuera de Supabase: sirve aunque se pierda el proyecto) | Dentro de Supabase |

En resumen: protege contra borrar datos por error, una mala migración o perder el proyecto. No sustituye a Pro cuando
el negocio no pueda perder ni unas horas de movimientos.

## Cómo restaurar

1. Descarga el archivo del día en Cloudflare → **R2** → `somosstyle-respaldos` → `tablas/` → **Download**.
2. Genera el SQL (en tu computadora, dentro del repositorio):
   ```bash
   node scripts/restaurar-respaldo.mjs 2026-12-20.json.gz > restaurar.sql
   # Solo algunas tablas (las demás no se tocan):
   node scripts/restaurar-respaldo.mjs 2026-12-20.json.gz --tablas citas,clientes > restaurar.sql
   ```
3. Córrelo en Supabase. Si es chico, pégalo en **SQL Editor**; si no, con la cadena de conexión (Project Settings → Database):
   ```bash
   psql "postgresql://postgres:…@db.….supabase.co:5432/postgres" -f restaurar.sql
   ```
   Vacía cada tabla elegida y la llena con lo del respaldo, en una sola transacción: si algo falla, no cambia nada.

**Si se perdió el proyecto entero** (proyecto nuevo de Supabase):
1. Corre `supabase/instalar-todo.sql` en el SQL Editor (crea las tablas).
2. Vuelve a crear las cuentas del equipo con el mismo id:
   `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/restaurar-cuentas.mjs 2026-12-20.json.gz` (imprime contraseñas temporales).
3. Corre el SQL del paso 2 de arriba (sin `--tablas`).
4. Para las fotos: sube la carpeta `fotos/perfumes` de R2 al bucket `perfumes` de Storage (y lo mismo con `portafolio`).
   Si cambió la URL del proyecto, actualiza `SUPABASE_URL` en `wrangler.jsonc` y la URL de las fotos en la columna `imagen`.

## Montaje (una sola vez)

Hecho el 19 dic 2026: bucket creado y migración aplicada en el proyecto `snoopstyle` (Supabase la registra como `respaldo`).
Los pasos quedan por si se monta en otra cuenta o proyecto.


1. Cloudflare → R2 → **Create bucket** `somosstyle-respaldos` (privado; sin acceso público). Debe existir **antes** de publicar
   este cambio: el despliegue falla si `wrangler.jsonc` liga un bucket que no existe.
2. En Supabase, aplica la migración `supabase/migrations/20261219010000_respaldo.sql` (crea `respaldo_tablas()`, que solo la
   llave secreta puede usar).
3. Publica. La vuelta de las 9:00 UTC del cron de cada 15 min hace el resto (sin cron propio: el plan gratis permite pocos crons por cuenta).
