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
import { avisarEspera, espera } from './routes/espera';
import { inventario } from './routes/inventario';
import { finanzas } from './routes/finanzas';
import { pagos } from './routes/pagos';
import { whatsapp } from './routes/whatsapp';
import { respaldo } from './routes/respaldo';
import { avisosCelular } from './routes/avisosCelular';
import { visitas } from './routes/visitas';
import { respaldar } from './lib/respaldo';

// Un solo cron, cada minuto (el plan gratis permite pocos crons por cuenta). Cada vuelta hace una sola cosa, para tener
// sus 50 peticiones: a las 9:00 UTC (3:00 CDMX) el respaldo; en los minutos 0, 15, 30 y 45 los recordatorios y
// encuestas; en los demás, los turnos de la lista de espera.
export const esHoraDeRespaldo = (ms: number) => { const d = new Date(ms); return d.getUTCHours() === 9 && d.getUTCMinutes() === 0; };
export const tocanTareas = (ms: number) => new Date(ms).getUTCMinutes() % 15 === 0;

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
app.route('/', espera);
app.route('/', inventario);
app.route('/', finanzas);
app.route('/', pagos);
app.route('/', whatsapp);
app.route('/', respaldo);
app.route('/', avisosCelular);
app.route('/', visitas);
app.route('/', demo);

app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, 500);
});

export default {
  // somosstyle.com/whatsapp (botón de las plantillas) → chat con Snoop.
  fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.pathname === '/whatsapp' || url.pathname === '/whatsapp/') { url.pathname = '/api/whatsapp/snoop'; return app.fetch(new Request(url, req), env, ctx); }
    return app.fetch(req, env, ctx);
  },
  async scheduled(e: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (esHoraDeRespaldo(e.scheduledTime)) {
      ctx.waitUntil(respaldar(env).then((r) => console.log('Respaldo', JSON.stringify(r)), (err) => console.error('Respaldo falló', err)));
      return;
    }
    if (!tocanTareas(e.scheduledTime)) {
      ctx.waitUntil(avisarEspera(env).then((n) => { if (n) console.log('Lista de espera', n); }, (err) => console.error('Lista de espera falló', err)));
      return;
    }
    ctx.waitUntil(tareasAgenda(env).then((r) => console.log('Agenda', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
