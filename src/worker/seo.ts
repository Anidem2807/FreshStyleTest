import type { Env } from './env';
import { supabaseAdmin } from './lib/supabase';
import { precioEn, type TablaPrecios } from '../shared/precios';

// SEO de las páginas públicas. La app es de una sola página (se pinta en el navegador), así que el
// Worker entrega el mismo index.html pero con título, descripción, Open Graph, datos estructurados
// y un resumen en texto de cada página, para que Google y WhatsApp vean algo útil sin ejecutar JS.
// El panel del equipo, el acceso y las citas individuales llevan noindex.

export interface DatosBarberia {
  direccion: string;
  horario: { dia: number; abre: string; cierra: string }[];
  servicios: { nombre: string; descripcion: string | null; precio: number; duracion_min: number }[];
}
export interface DatosCatalogo {
  perfumes: { codigo: number; nombre: string; descripcion: string | null; genero: string | null; imagen: string | null; desde: number; hasta: number }[];
}

export interface Pagina {
  titulo: string;
  descripcion: string;
  imagen: string;
  indexar: boolean;
  jsonld: object[];
  contenido: string;
}

const RUTAS_PUBLICAS = ['/', '/reservar', '/catalogo'] as const;
const DIAS_SCHEMA = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ORDEN = [1, 2, 3, 4, 5, 6, 0];

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** JSON dentro de <script>: que nunca cierre la etiqueta. */
const jsonSeguro = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c');
/** Quita emojis y espacios de sobra (las descripciones del catálogo traen muchos). */
const limpio = (s: string | null | undefined) =>
  (s ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
const corta = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;

/** "Marina Mazatlán 892, Zapopan, Jalisco" → PostalAddress (sin inventar lo que no está). */
export function domicilio(direccion: string) {
  const [calle, ciudad, estado] = direccion.split(',').map((x) => x.trim());
  return {
    '@type': 'PostalAddress',
    streetAddress: calle || direccion,
    ...(ciudad && { addressLocality: ciudad }),
    ...(estado && { addressRegion: estado }),
    addressCountry: 'MX',
  };
}

/** Horario agrupado por horas iguales, como lo pide schema.org. */
function horarioSchema(h: DatosBarberia['horario']) {
  const grupos = new Map<string, string[]>();
  for (const x of h) {
    const k = `${x.abre}-${x.cierra}`;
    grupos.set(k, [...(grupos.get(k) ?? []), DIAS_SCHEMA[x.dia]]);
  }
  return [...grupos].map(([k, dias]) => {
    const [opens, closes] = k.split('-');
    return { '@type': 'OpeningHoursSpecification', dayOfWeek: dias, opens, closes };
  });
}

export function construirPagina(ruta: string, base: string, barberia: DatosBarberia | null, catalogo: DatosCatalogo | null): Pagina {
  const img = (p: string) => new URL(p, base).href;
  const somos = { '@type': 'Organization', '@id': `${base}/#somos`, name: 'Somos Style', url: `${base}/`, logo: img('/icon-512.png') };
  const ciudad = barberia ? domicilio(barberia.direccion).addressLocality : undefined;
  const enCiudad = ciudad ? ` en ${ciudad}` : '';

  const barberShop = barberia && {
    '@type': 'BarberShop',
    '@id': `${base}/reservar#renewstyle`,
    name: 'Renew Style',
    description: `Barbería Renew Style${enCiudad}: cortes de caballero, barba con toalla caliente y más. Reserva tu cita en línea.`,
    url: `${base}/reservar`,
    image: img('/og/renew.png'),
    logo: img('/icon-512.png'),
    address: domicilio(barberia.direccion),
    openingHoursSpecification: horarioSchema(barberia.horario),
    currenciesAccepted: 'MXN',
    ...(barberia.servicios.length && {
      priceRange: `${pesos(Math.min(...barberia.servicios.map((s) => s.precio)))}–${pesos(Math.max(...barberia.servicios.map((s) => s.precio)))}`,
      hasOfferCatalog: {
        '@type': 'OfferCatalog',
        name: 'Servicios',
        itemListElement: barberia.servicios.map((s) => ({
          '@type': 'Offer',
          price: s.precio,
          priceCurrency: 'MXN',
          itemOffered: { '@type': 'Service', name: s.nombre, ...(s.descripcion && { description: limpio(s.descripcion) }) },
        })),
      },
    }),
    potentialAction: { '@type': 'ReserveAction', target: `${base}/reservar`, name: 'Reservar cita' },
    parentOrganization: { '@id': somos['@id'] },
  };

  if (ruta === '/reservar') {
    const servicios = barberia?.servicios ?? [];
    const horario = barberia
      ? ORDEN.map((d) => {
          const x = barberia.horario.find((h) => h.dia === d);
          return `<li>${DIAS[d]}: ${x ? `${x.abre} a ${x.cierra}` : 'cerrado'}</li>`;
        }).join('')
      : '';
    return {
      titulo: `Renew Style · Barbería${enCiudad} | Reserva tu corte en línea`,
      descripcion: corta(
        `Barbería Renew Style${barberia ? ` en ${barberia.direccion}` : ''}. Corte de caballero, barba y paquetes. Reserva tu cita en línea sin registrarte y recibe confirmación por correo.`,
        160,
      ),
      imagen: img('/og/renew.png'),
      indexar: true,
      jsonld: barberShop ? [barberShop] : [],
      contenido:
        `<main><h1>Renew Style · Barbería${esc(enCiudad)}</h1>` +
        `<p>Reserva tu cita en línea con Renew Style. Eliges servicio, día y hora; sin crear cuenta.</p>` +
        (barberia ? `<h2>Dirección</h2><p>${esc(barberia.direccion)}</p><h2>Horario</h2><ul>${horario}</ul>` : '') +
        (servicios.length
          ? `<h2>Servicios</h2><ul>${servicios.map((s) => `<li>${esc(s.nombre)}: ${pesos(s.precio)} (${s.duracion_min} min)${s.descripcion ? `. ${esc(limpio(s.descripcion))}` : ''}</li>`).join('')}</ul>`
          : '') +
        `<p><a href="/catalogo">Perfumes FreshStyle</a> · <a href="/">Somos Style</a></p></main>`,
    };
  }

  if (ruta === '/catalogo') {
    const perfumes = catalogo?.perfumes ?? [];
    const precios = perfumes.flatMap((p) => [p.desde, p.hasta]).filter((n) => n > 0);
    const desde = precios.length ? Math.min(...precios) : 0;
    return {
      titulo: 'FreshStyle · Perfumes por mililitro | Catálogo y precios',
      descripcion: corta(
        `Catálogo FreshStyle: ${perfumes.length ? `${perfumes.length} aromas` : 'aromas'} de hombre y mujer en 16, 25, 35 y 60 ml${desde ? ` desde ${pesos(desde)}` : ''}. Haz tu pedido por WhatsApp.`,
        160,
      ),
      imagen: img('/og/fresh.png'),
      indexar: true,
      jsonld: perfumes.length
        ? [{
            '@type': 'ItemList',
            name: 'Catálogo de perfumes FreshStyle',
            numberOfItems: perfumes.length,
            itemListElement: perfumes.map((p, i) => ({
              '@type': 'ListItem',
              position: i + 1,
              item: {
                '@type': 'Product',
                name: p.nombre,
                sku: String(p.codigo),
                ...(p.imagen && { image: img(p.imagen) }),
                ...(p.descripcion && { description: corta(limpio(p.descripcion), 300) }),
                ...(p.desde > 0 && {
                  offers: { '@type': 'AggregateOffer', priceCurrency: 'MXN', lowPrice: p.desde, highPrice: p.hasta, offerCount: 4, availability: 'https://schema.org/InStock' },
                }),
              },
            })),
          }]
        : [],
      contenido:
        `<main><h1>FreshStyle · Catálogo de perfumes</h1>` +
        `<p>Perfumes de hombre y mujer en 16, 25, 35 y 60 ml. Pide por WhatsApp y te lo apartamos.</p>` +
        (perfumes.length
          ? `<ul>${perfumes.map((p) => `<li>${esc(p.nombre)}${p.genero ? ` · ${esc(p.genero)}` : ''}${p.desde ? ` · desde ${pesos(p.desde)}` : ''}</li>`).join('')}</ul>`
          : '') +
        `<p><a href="/reservar">Barbería Renew Style</a> · <a href="/">Somos Style</a></p></main>`,
    };
  }

  // Portada
  return {
    titulo: `Somos Style · Barbería Renew Style y perfumes FreshStyle${enCiudad}`,
    descripcion: corta(
      `Reserva tu corte en la barbería Renew Style${barberia ? ` (${barberia.direccion})` : ''} y conoce el catálogo de perfumes FreshStyle en 16, 25, 35 y 60 ml.`,
      160,
    ),
    imagen: img('/og/somos.png'),
    indexar: true,
    jsonld: [
      { '@type': 'WebSite', '@id': `${base}/#sitio`, name: 'Somos Style', url: `${base}/`, inLanguage: 'es-MX', publisher: { '@id': somos['@id'] } },
      somos,
      ...(barberShop ? [barberShop] : []),
    ],
    contenido:
      `<main><h1>Somos Style</h1><p>Barbería Renew Style y perfumería FreshStyle.</p><ul>` +
      `<li><a href="/reservar">Renew Style: reserva tu cita${barberia ? ` · ${esc(barberia.direccion)}` : ''}</a></li>` +
      `<li><a href="/catalogo">FreshStyle: catálogo de perfumes en 16, 25, 35 y 60 ml</a></li></ul></main>`,
  };
}

/** Cabecera SEO (reemplaza lo que hay entre <!--seo--> y <!--/seo--> en index.html). */
export function cabecera(p: Pagina, url: string) {
  const ld = p.jsonld.length ? `<script type="application/ld+json">${jsonSeguro({ '@context': 'https://schema.org', '@graph': p.jsonld })}</script>` : '';
  return [
    `<title>${esc(p.titulo)}</title>`,
    `<meta name="description" content="${esc(p.descripcion)}" />`,
    p.indexar ? `<link rel="canonical" href="${esc(url)}" />` : '<meta name="robots" content="noindex, nofollow" />',
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="es_MX" />`,
    `<meta property="og:site_name" content="Somos Style" />`,
    `<meta property="og:title" content="${esc(p.titulo)}" />`,
    `<meta property="og:description" content="${esc(p.descripcion)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(p.imagen)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ld,
  ].filter(Boolean).join('\n    ');
}

export function aplicar(html: string, head: string, contenido: string) {
  return html
    .replace(/<!--seo-->[\s\S]*?<!--\/seo-->/, head)
    .replace('<div id="app"></div>', `<div id="app">${contenido}</div>`);
}

export function robots(base: string) {
  return `User-agent: *\nAllow: /\nDisallow: /equipo\nDisallow: /entrar\nDisallow: /cita/\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`;
}

export function sitemap(base: string) {
  const urls = [['/', '1.0'], ['/reservar', '0.9'], ['/catalogo', '0.9'], ['/privacidad.html', '0.2']];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(([u, p]) => `  <url><loc>${base}${u}</loc><priority>${p}</priority></url>`)
    .join('\n')}\n</urlset>\n`;
}

// ---------------------------------------------------------------- Datos (con caché corta por instancia)

let cache: { hasta: number; barberia: DatosBarberia | null; catalogo: DatosCatalogo | null } | null = null;

async function cargar(env: Env) {
  if (cache && cache.hasta > Date.now()) return cache;
  const sb = supabaseAdmin(env);
  const [suc, hs, sv, pf, pr, tb] = await Promise.all([
    sb.from('sucursales').select('direccion').limit(1).maybeSingle(),
    sb.from('horario_semanal').select('dia, abre, cierra, barbero_id, perfiles!inner(activo, creado)').eq('perfiles.activo', true),
    sb.from('servicios').select('nombre, descripcion, precio, duracion_min').eq('activo', true).order('orden'),
    sb.from('perfumes').select('id, codigo, nombre, descripcion, genero, imagen, precio_base').eq('activo', true).order('codigo'),
    sb.from('precios_perfume').select('perfume_id, ml, precio'),
    sb.from('tabla_precios').select('precio_base, ml, precio'),
  ]);

  // Horario del barbero principal (el más antiguo con horario), como en la portada.
  type FilaH = { dia: number; abre: string; cierra: string; barbero_id: string; perfiles: { creado: string } };
  const filas = (hs.data ?? []) as unknown as FilaH[];
  const principal = [...filas].sort((a, z) => a.perfiles.creado.localeCompare(z.perfiles.creado))[0]?.barbero_id;
  const barberia: DatosBarberia | null = suc.data?.direccion
    ? {
        direccion: suc.data.direccion,
        horario: filas.filter((f) => f.barbero_id === principal).sort((a, z) => a.dia - z.dia)
          .map((f) => ({ dia: f.dia, abre: f.abre.slice(0, 5), cierra: f.cierra.slice(0, 5) })),
        servicios: (sv.data ?? []).map((s) => ({ ...s, precio: Number(s.precio) })),
      }
    : null;

  const tabla: TablaPrecios = {};
  for (const r of tb.data ?? []) (tabla[Number(r.precio_base)] ??= {})[r.ml] = Number(r.precio);
  const propios = new Map<string, Record<number, number>>();
  for (const r of pr.data ?? []) propios.set(r.perfume_id, { ...propios.get(r.perfume_id), [r.ml]: Number(r.precio) });
  const catalogo: DatosCatalogo | null = pf.data
    ? {
        perfumes: pf.data.map((p) => {
          const ps = [16, 25, 35, 60].map((ml) => precioEn({ precioBase: Number(p.precio_base), precios: propios.get(p.id) }, ml, tabla)).filter((n) => n > 0);
          return { codigo: p.codigo, nombre: p.nombre, descripcion: p.descripcion, genero: p.genero, imagen: p.imagen, desde: ps.length ? Math.min(...ps) : 0, hasta: ps.length ? Math.max(...ps) : 0 };
        }),
      }
    : null;

  cache = { hasta: Date.now() + 10 * 60_000, barberia, catalogo };
  return cache;
}

/** Atiende todo lo que no es /api: robots, sitemap y las páginas de la app con su SEO. */
export async function paginas(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const base = (env.APP_URL || url.origin).replace(/\/$/, '');
  const ruta = url.pathname.replace(/\/+$/, '') || '/';

  if (ruta === '/robots.txt') return new Response(robots(base), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  if (ruta === '/sitemap.xml') return new Response(sitemap(base), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });

  const res = await env.ASSETS.fetch(new Request(new URL('/', url)));
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  const html = await res.text();
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-cache');

  const publica = (RUTAS_PUBLICAS as readonly string[]).includes(ruta);
  if (!publica) {
    // Panel, acceso y citas: la app funciona igual, pero fuera de Google.
    headers.set('x-robots-tag', 'noindex, nofollow');
    const p: Pagina = { titulo: 'Somos Style', descripcion: 'Somos Style', imagen: `${base}/og/somos.png`, indexar: false, jsonld: [], contenido: '' };
    return new Response(aplicar(html, cabecera(p, `${base}${ruta}`), ''), { status: res.status, headers });
  }

  const datos = await Promise.race([
    cargar(env).catch((e) => (console.log('SEO datos', (e as Error).message), null)),
    new Promise<null>((r) => setTimeout(() => r(null), 2500)),
  ]);
  const p = construirPagina(ruta, base, datos?.barberia ?? null, datos?.catalogo ?? null);
  return new Response(aplicar(html, cabecera(p, `${base}${ruta === '/' ? '/' : ruta}`), p.contenido), { status: 200, headers });
}
