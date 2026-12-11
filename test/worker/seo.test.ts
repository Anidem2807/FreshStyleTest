import { afterEach, describe, expect, it, vi } from 'vitest';
import { paginas, domicilio } from '../../src/worker/seo';

// Igual que index.html: el bloque entre <!--seo--> y <!--/seo--> se reemplaza.
const html = '<html><head>\n    <!--seo-->\n    <title>Somos Style</title>\n    <meta name="description" content="x" />\n    <!--/seo-->\n</head><body><div id="app"></div></body></html>';
const tablas: Record<string, unknown> = {
  sucursales: { direccion: 'Marina Mazatlán 892, Zapopan, Jalisco' },
  horario_semanal: [
    { dia: 1, abre: '10:00:00', cierra: '19:00:00', barbero_id: 'b', perfiles: { creado: '2026-01-01' } },
    { dia: 6, abre: '10:00:00', cierra: '17:00:00', barbero_id: 'b', perfiles: { creado: '2026-01-01' } },
  ],
  servicios: [{ nombre: 'Corte caballero', descripcion: null, precio: '150.00', duracion_min: 45 }],
  perfumes: [{ id: '1-million', codigo: 1, nombre: '1 Million <x>', descripcion: 'Rico 🍊🔥', genero: 'Hombre', imagen: '/img/1-million.webp', precio_base: '160.00' }],
  precios_perfume: [],
  tabla_precios: [{ precio_base: '160.00', ml: 16, precio: '90.00' }, { precio_base: '160.00', ml: 60, precio: '250.00' }],
};
const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://snoopstyle.jep.digital',
  ASSETS: { fetch: async () => new Response(html, { headers: { 'content-type': 'text/html' } }) },
} as any;

vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  return Response.json(tablas[url.pathname.replace('/rest/v1/', '')] ?? []);
});
afterEach(() => {});

const pedir = (p: string) => paginas(new Request(`https://snoopstyle.jep.digital${p}`), env);

describe('SEO', () => {
  it('reservar lleva título, canonical y BarberShop con dirección y horario', async () => {
    const r = await pedir('/reservar');
    const t = await r.text();
    expect(r.headers.get('x-robots-tag')).toBeNull();
    expect(t).toContain('<title>Renew Style · Barbería en Zapopan');
    expect(t).toContain('<link rel="canonical" href="https://snoopstyle.jep.digital/reservar" />');
    const ld = JSON.parse(t.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
    const shop = ld['@graph'][0];
    expect(shop['@type']).toBe('BarberShop');
    expect(shop.address).toMatchObject({ streetAddress: 'Marina Mazatlán 892', addressLocality: 'Zapopan', addressRegion: 'Jalisco' });
    expect(shop.openingHoursSpecification).toHaveLength(2);
    expect(t).toContain('Corte caballero: $150');
    expect(t.match(/<title>/g)).toHaveLength(1);
  });

  it('catálogo escapa nombres y da rango de precios sin emojis', async () => {
    const t = await (await pedir('/catalogo')).text();
    expect(t).toContain('1 Million &lt;x&gt;');
    expect(t).not.toContain('<x>');
    const ld = JSON.parse(t.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
    const p = ld['@graph'][0].itemListElement[0].item;
    expect(p.offers).toMatchObject({ lowPrice: 90, highPrice: 250, priceCurrency: 'MXN' });
    expect(p.description).toBe('Rico');
  });

  it('panel y citas van con noindex', async () => {
    for (const p of ['/equipo/vender', '/entrar', '/cita/abc']) {
      const r = await pedir(p);
      expect(r.headers.get('x-robots-tag')).toContain('noindex');
      expect(await r.text()).toContain('noindex');
    }
  });

  it('robots y sitemap', async () => {
    expect(await (await pedir('/robots.txt')).text()).toContain('Sitemap: https://snoopstyle.jep.digital/sitemap.xml');
    expect(await (await pedir('/sitemap.xml')).text()).toContain('<loc>https://snoopstyle.jep.digital/reservar</loc>');
  });

  it('dirección sin comas no inventa ciudad', () => {
    expect(domicilio('Renew Style')).toEqual({ '@type': 'PostalAddress', streetAddress: 'Renew Style', addressCountry: 'MX' });
  });
});
