import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv, Env } from './env';
import { publico } from './routes/publico';
import { equipo } from './routes/equipo';
import { ventas } from './routes/ventas';
import { catalogoAdmin } from './routes/catalogo';
import { agenda, tareasAgenda } from './routes/agenda';
import { clientes } from './routes/clientes';
import { demo } from './routes/demo';
import { barberia } from './routes/barberia';
import { inventario } from './routes/inventario';
import { finanzas } from './routes/finanzas';
import { pagos } from './routes/pagos';
import { whatsapp } from './routes/whatsapp';
import { respaldo } from './routes/respaldo';
import { respaldar } from './lib/respaldo';

export const CRON_RESPALDO = '0 9 * * *';

export const app = new Hono<AppEnv>().basePath('/api');

// Encabezados de seguridad en la API (los de la app están en public/_headers).
app.use('*', secureHeaders({
  strictTransportSecurity: 'max-age=31536000; includeSubDomains',
  xFrameOptions: 'DENY',
  referrerPolicy: 'strict-origin-when-cross-origin',
  contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
}));

app.route('/', publico);
app.route('/', equipo);
app.route('/', ventas);
app.route('/', catalogoAdmin);
app.route('/', clientes); // antes que agenda: /agenda/clientes/exportar
app.route('/', agenda);
app.route('/', barberia);
app.route('/', inventario);
app.route('/', finanzas);
app.route('/', pagos);
app.route('/', whatsapp);
app.route('/', respaldo);
app.route('/', demo);

app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, 500);
});

export default {
  fetch: app.fetch,
  // Cron cada 15 min: recordatorios, encuestas y "ya te toca tu corte". Cron diario 9:00 UTC (3:00 CDMX): respaldo a R2.
  async scheduled(e: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (e.cron === CRON_RESPALDO) {
      ctx.waitUntil(respaldar(env).then((r) => console.log('Respaldo', JSON.stringify(r)), (err) => console.error('Respaldo falló', err)));
      return;
    }
    ctx.waitUntil(tareasAgenda(env).then((r) => console.log('Agenda', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
