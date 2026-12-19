import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { respaldar } from '../lib/respaldo';
import { fallo } from '../lib/fallo';

// Respaldo manual (el diario corre solo a las 3:00 CDMX). Solo el administrador.
export const respaldo = new Hono<AppEnv>();

respaldo.post('/admin/respaldo', requiere('admin'), async (c) => {
  try {
    return c.json(await respaldar(c.env));
  } catch (e) {
    return fallo(c, e as Error);
  }
});
