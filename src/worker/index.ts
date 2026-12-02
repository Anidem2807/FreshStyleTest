import { Hono } from 'hono';
import type { AppEnv } from './env';
import { publico } from './routes/publico';
import { equipo } from './routes/equipo';
import { ventas } from './routes/ventas';
import { catalogoAdmin } from './routes/catalogo';

const app = new Hono<AppEnv>().basePath('/api');

app.route('/', publico);
app.route('/', equipo);
app.route('/', ventas);
app.route('/', catalogoAdmin);

app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, 500);
});

export default app;
