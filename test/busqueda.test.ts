import { describe, expect, it } from 'vitest';
import { buscarPerfumes } from '../src/shared/busqueda';
import { normalizarTelefono } from '../src/shared/telefono';
import datos from '../supabase/datos/perfumes-freshstyle.json';

const lista = (datos as any[]).map((p, i) => ({ ...p, codigo: i + 1 }));

describe('buscarPerfumes', () => {
  it('un número encuentra primero el código exacto', () => {
    const r = buscarPerfumes(lista, '1');
    expect(r[0].codigo).toBe(1);
    expect(r.slice(1).every((p) => String(p.codigo).startsWith('1'))).toBe(true);
    expect(buscarPerfumes(lista, '#15')[0].codigo).toBe(15);
  });
  it('ignora acentos y mayúsculas', () => {
    expect(buscarPerfumes(lista, 'acqua di gio')[0].nombre).toMatch(/^Acqua di Giò/);
  });
  it('busca por aroma', () => {
    const r = buscarPerfumes(lista, 'vainilla');
    expect(r.length).toBeGreaterThan(0);
  });
  it('todas las palabras deben coincidir', () => {
    expect(buscarPerfumes(lista, 'bleu chanel')[0].id).toBe('bleu-de-chanel');
    expect(buscarPerfumes(lista, 'bleu xyzzy')).toEqual([]);
  });
});

describe('normalizarTelefono', () => {
  it('acepta formatos comunes de México', () => {
    for (const t of ['33 1780 9484', '+52 33 1780 9484', '523317809484', '5213317809484', '(33) 1780-9484'])
      expect(normalizarTelefono(t)).toBe('3317809484');
  });
  it('rechaza números incompletos', () => {
    expect(normalizarTelefono('12345')).toBeNull();
  });
});
