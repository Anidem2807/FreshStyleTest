import { Hono } from 'hono';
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
import { paginas } from './seo';

export const app = new Hono<AppEnv>().basePath('/api');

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
app.route('/', demo);

app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, 500);
});

export default {
  // /api la atiende Hono; lo demás que llega al Worker (páginas públicas, robots, sitemap) lleva su SEO.
  fetch: (req: Request, env: Env, ctx: ExecutionContext) =>
    new URL(req.url).pathname.startsWith('/api/') ? app.fetch(req, env, ctx) : paginas(req, env),
  // Cron (cada 15 min): recordatorios, encuestas y "ya te toca tu corte".
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(tareasAgenda(env).then((r) => console.log('Agenda', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
