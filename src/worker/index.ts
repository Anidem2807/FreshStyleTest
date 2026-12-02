import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { publico } from './routes/publico';
import { equipo } from './routes/equipo';
import { ventas } from './routes/ventas';
import { catalogoAdmin } from './routes/catalogo';
import { agenda, tareasAgenda } from './routes/agenda';
import { barberia } from './routes/barberia';

export const app = new Hono<AppEnv>().basePath('/api');

app.route('/', publico);
app.route('/', equipo);
app.route('/', ventas);
app.route('/', catalogoAdmin);
app.route('/', agenda);
app.route('/', barberia);

app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, 500);
});

export default {
  fetch: app.fetch,
  // Cron (cada 15 min): recordatorios, encuestas y "ya te toca tu corte".
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(tareasAgenda(env).then((r) => console.log('Agenda', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
