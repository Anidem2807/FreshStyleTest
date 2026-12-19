import type { Context } from 'hono';

/** Error de la base de datos: el detalle va al registro del Worker, al navegador solo un mensaje general. */
export function fallo(c: Context, e: { message: string } | null | undefined, status: 500 | 502 = 500) {
  console.error(c.req.method, c.req.path, e?.message);
  return c.json({ error: 'Algo falló en el servidor. Intenta de nuevo.' }, status);
}
