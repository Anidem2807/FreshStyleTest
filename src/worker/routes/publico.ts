import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { captchaActivo } from '../lib/turnstile';

// Lo que cualquiera puede ver sin cuenta: catálogo de perfumes y servicios de la barbería.
export const publico = new Hono<AppEnv>();

// Indica qué configuración tiene el Worker (sin mostrar valores) para diagnosticar despliegues.
publico.get('/salud', (c) =>
  c.json({
    ok: true,
    servicio: 'snoopstyle',
    config: {
      supabaseUrl: Boolean(c.env.SUPABASE_URL),
      llavePublica: Boolean(c.env.SUPABASE_ANON_KEY),
      llaveServicio: Boolean(c.env.SUPABASE_SERVICE_ROLE_KEY),
      correo: Boolean(c.env.RESEND_API_KEY),
      whatsapp: {
        envio: Boolean(c.env.WHATSAPP_TOKEN && c.env.WHATSAPP_PHONE_ID),
        webhook: Boolean(c.env.WHATSAPP_APP_SECRET && c.env.WHATSAPP_VERIFY_TOKEN),
      },
      captcha: { llaveSitio: Boolean(c.env.TURNSTILE_SITE_KEY), secreta: Boolean(c.env.TURNSTILE_SECRET_KEY) },
      mercadoPago: {
        token: Boolean(c.env.MP_ACCESS_TOKEN),
        llavePublica: Boolean(c.env.MP_PUBLIC_KEY),
        webhook: Boolean(c.env.MP_WEBHOOK_SECRET),
      },
    },
  }),
);

// Datos públicos para que el navegador pueda iniciar sesión con Supabase.
// captchaSitio solo va cuando el Worker puede validar (tiene las dos llaves de Turnstile).
// captchaEntrar: la llave del sitio para el acceso del equipo; ese token lo valida Supabase Auth, no el Worker
// (Supabase lo ignora mientras no tenga el captcha activado).
publico.get('/config', (c) =>
  c.json({
    supabaseUrl: c.env.SUPABASE_URL,
    supabaseAnonKey: c.env.SUPABASE_ANON_KEY,
    captchaSitio: captchaActivo(c.env) ? c.env.TURNSTILE_SITE_KEY : null,
    captchaEntrar: c.env.TURNSTILE_SITE_KEY ?? null,
  }),
);

publico.get('/catalogo', async (c) => {
  const sb = supabaseAdmin(c.env);
  const [perfumes, precios, presentaciones, tabla, existencias] = await Promise.all([
    sb.from('perfumes').select('id, codigo, nombre, descripcion, genero, familias, imagen, mas_vendido, precio_base').eq('activo', true).order('codigo'),
    sb.from('precios_perfume').select('perfume_id, ml, precio'),
    sb.from('presentaciones').select('ml, descuento_relleno').eq('activo', true).order('orden'),
    sb.from('tabla_precios').select('precio_base, ml, precio'),
    sb.from('existencias').select('perfume_id, ml'),
  ]);
  const error = perfumes.error || precios.error || presentaciones.error || tabla.error || existencias.error;
  if (error) return c.json({ error: error.message }, 500);

  const propios = new Map<string, Record<number, number>>();
  for (const r of precios.data!) {
    const m = propios.get(r.perfume_id) ?? {};
    m[r.ml] = Number(r.precio);
    propios.set(r.perfume_id, m);
  }
  const stock = new Map(existencias.data!.map((r) => [r.perfume_id, Number(r.ml)]));
  const tablaPrecios: Record<number, Record<number, number>> = {};
  for (const r of tabla.data!) (tablaPrecios[Number(r.precio_base)] ??= {})[r.ml] = Number(r.precio);

  c.header('Cache-Control', 'public, max-age=60');
  return c.json({
    perfumes: perfumes.data!.map((p) => ({
      ...p,
      precio_base: Number(p.precio_base),
      precios: propios.get(p.id) ?? {},
      existencia_ml: stock.get(p.id) ?? null,
    })),
    presentaciones: presentaciones.data!.map((p) => ({ ml: p.ml, descuentoRelleno: Number(p.descuento_relleno) })),
    tabla: tablaPrecios,
  });
});

publico.get('/servicios', async (c) => {
  const { data, error } = await supabaseAdmin(c.env)
    .from('servicios')
    .select('id, nombre, descripcion, precio, duracion_min, categoria, es_paquete')
    .eq('activo', true)
    .order('orden');
  if (error) return c.json({ error: error.message }, 500);
  c.header('Cache-Control', 'public, max-age=300');
  return c.json(data.map((s) => ({ ...s, precio: Number(s.precio) })));
});
