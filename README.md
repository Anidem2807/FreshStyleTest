# Somos Style

Una sola plataforma para la barbería **Renew Style** y la perfumería **FreshStyle**:
punto de venta de perfumes, agenda de citas, inventario por mililitros, paquetes y finanzas.

- **Cloudflare Workers:** sirve la app y la API en `somosstyle.com` (antes `snoopstyle.jep.digital`, que redirige al nuevo).
- **Supabase:** base de datos Postgres y cuentas del equipo.
- **Resend:** correos de confirmación y recordatorio de citas.

Plan completo y fases: ver el documento de arquitectura del proyecto. Instalación: [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

## Estado

| Fase | Qué incluye | Estado |
| --- | --- | --- |
| 0. Base | Esquema, seguridad por rol, 149 perfumes con número, servicios, API, acceso del equipo | Lista |
| 1. Punto de venta | POS móvil sin señal, búsqueda por número, catálogo público, importar historial de Sheets | Siguiente |
| 2. Agenda | Reserva pública, panel de Snoop, correos de confirmación y recordatorio | |
| 3. Administración | Inventario por ml, paquetes, cobros, gastos, balance y métricas | |
| 4. Etiquetas | Impresión en Niimbot D110 por Bluetooth | |

## Estructura

```
src/worker/     API (Hono) que corre en Cloudflare Workers
src/web/        App (Preact) para teléfono: público y equipo
src/shared/     Lógica compartida: precios, Relleno FreshStyle, búsqueda, teléfonos
supabase/       Migraciones SQL, datos iniciales y su generador
scripts/        Seed, SQL completo para pegar en Supabase, primer administrador, prueba del esquema
test/           Pruebas (vitest) y pruebas del esquema en SQL
```

## Roles

| Rol | Puede |
| --- | --- |
| Administrador | Todo |
| Barbero | Agenda, servicios, horarios y cobros de la barbería |
| Vendedor | Vender perfumes y ver sus ventas |

Los clientes no crean cuenta: reservan con nombre, teléfono y correo.

## Comandos

```bash
npm run dev        # app + API en local
npm test           # pruebas
npm run typecheck  # tipos de la app y del Worker
npm run deploy     # compila y publica en Cloudflare
```

## Importar el historial de Google Sheets

1. En la hoja, descarga como CSV las pestañas **Ventas** y **Detalle**.
2. Guárdalas en `importar/Ventas.csv` e `importar/Detalle.csv`. La carpeta `importar/` no se sube al repo, porque es público.
3. Ejecuta `node scripts/importar-sheets.mjs`. Muestra el total por vendedor y los avisos, y escribe `importar/historial.sql`.
4. Pega `importar/historial.sql` en el editor SQL de Supabase. Puedes repetirlo sin duplicar ventas.

Vendedores unificados: SNOOP, Snoop y BARBER se importan como **Snoop**; Cheje y Cheke como **Cheke**; Choko queda igual. Si ya existe una cuenta con ese nombre, la venta se liga a ella.
