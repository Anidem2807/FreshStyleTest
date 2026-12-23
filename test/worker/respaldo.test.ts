import { afterEach, describe, expect, it, vi } from 'vitest';
import { respaldar } from '../../src/worker/lib/respaldo';

// R2 en memoria con lo que usa el respaldo: put, list y delete.
function r2Falso(inicial: string[] = []) {
  const objetos = new Map<string, Uint8Array>(inicial.map((k) => [k, new Uint8Array()]));
  return {
    objetos,
    async put(k: string, v: ArrayBuffer) { objetos.set(k, new Uint8Array(v)); },
    async list({ prefix }: { prefix: string }) {
      return { objects: [...objetos.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false };
    },
    async delete(ks: string[]) { for (const k of ks) objetos.delete(k); },
  };
}

function simular(fotos: Record<string, string[]>) {
  const descargas: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/rest/v1/rpc/respaldo_tablas')
      return Response.json({ citas: [{ id: 'c1', nombre: 'Ana' }], perfumes: [{ id: 'p1' }, { id: 'p2' }] });
    if (url.pathname === '/auth/v1/admin/users')
      return Response.json({ users: [{ id: 'u1', email: 'a@b.mx', user_metadata: {}, app_metadata: {}, created_at: 'x' }], aud: 'authenticated' });
    const lista = url.pathname.match(/^\/storage\/v1\/object\/list\/(.+)$/);
    if (lista) return Response.json((fotos[lista[1]] ?? []).map((name) => ({ name, id: name })));
    const obj = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
    if (obj && (init?.method ?? 'GET') === 'GET') {
      descargas.push(`${obj[1]}/${obj[2]}`);
      return new Response(new Blob(['img'], { type: 'image/webp' }));
    }
    return Response.json({ message: `no simulado ${url.pathname}` }, { status: 404 });
  });
  return descargas;
}

const base = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', ZONA_HORARIA: 'America/Mexico_City' };

afterEach(() => vi.unstubAllGlobals());

describe('respaldo diario', () => {
  it('sin bucket no hace nada', async () => {
    expect(await respaldar(base as any)).toEqual({ ok: false, motivo: 'sin bucket RESPALDOS' });
  });

  it('guarda las tablas comprimidas, borra las de más de 30 días y copia solo fotos nuevas', async () => {
    const r2 = r2Falso(['tablas/2026-11-01.json.gz', 'tablas/2026-12-01.json.gz', 'fotos/perfumes/vieja.webp']);
    const descargas = simular({ perfumes: ['vieja.webp', 'nueva.webp'], portafolio: ['corte.jpeg'] });
    const r = await respaldar({ ...base, RESPALDOS: r2 } as any, new Date('2026-12-20T09:00:00Z'));

    expect(r).toMatchObject({ ok: true, dia: '2026-12-20', tablas: 2, usuarios: 1, borrados: 1, fotos: 2 });
    expect(r2.objetos.has('tablas/2026-11-01.json.gz')).toBe(false);
    expect(r2.objetos.has('tablas/2026-12-01.json.gz')).toBe(true);
    expect(descargas.sort()).toEqual(['perfumes/nueva.webp', 'portafolio/corte.jpeg']);
    expect(r2.objetos.has('fotos/portafolio/corte.jpeg')).toBe(true);

    const gz = r2.objetos.get('tablas/2026-12-20.json.gz')!;
    const json = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).json() as any;
    expect(json.tablas.perfumes).toHaveLength(2);
    expect(json.usuarios[0]).toMatchObject({ id: 'u1', email: 'a@b.mx' });
  });
});

describe('hora del respaldo', () => {
  it('solo la vuelta de las 9:00 UTC respalda', async () => {
    const { esHoraDeRespaldo } = await import('../../src/worker/index');
    expect(esHoraDeRespaldo(Date.parse('2026-12-20T09:00:00Z'))).toBe(true);
    expect(esHoraDeRespaldo(Date.parse('2026-12-20T09:00:03Z'))).toBe(true);
    expect(esHoraDeRespaldo(Date.parse('2026-12-20T09:01:00Z'))).toBe(false);
    expect(esHoraDeRespaldo(Date.parse('2026-12-20T09:15:00Z'))).toBe(false);
    expect(esHoraDeRespaldo(Date.parse('2026-12-20T08:45:00Z'))).toBe(false);
  });
});
