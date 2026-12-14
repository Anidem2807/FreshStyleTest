import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { publico } from './routes/publico';
import { registro } from './routes/registro';
import { panel } from './routes/panel';
import { tareas } from './routes/tareas';
import { admin } from './routes/admin';

export const app = new Hono<AppEnv>().basePath('/api');
app.route('/', publico);
app.route('/', registro);
app.route('/', panel);
app.route('/', admin);
app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, 500);
});

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // Subdominio por negocio: barberia-zapopan.<DOMINIO_BASE>/ abre su página de reservas.
    const base = env.DOMINIO_BASE;
    if (base && url.hostname.endsWith(`.${base}`) && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/assets/')) {
      const slug = url.hostname.slice(0, -base.length - 1);
      if (slug && slug !== 'www' && (url.pathname === '/' || !url.pathname.includes('.'))) {
        const destino = new URL(`/n/${slug}${url.pathname === '/' ? '' : url.pathname}`, url);
        return env.ASSETS.fetch(new Request(new URL('/', destino), req));
      }
    }
    return app.fetch(req, env, ctx);
  },
  async scheduled(e, env, ctx) {
    ctx.waitUntil(tareas(env, e.cron).then((r) => console.log('Tareas', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
