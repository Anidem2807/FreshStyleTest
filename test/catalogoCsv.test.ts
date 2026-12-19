import { describe, expect, it } from 'vitest';
import { aCsv } from '../src/shared/csv';
import { filasCatalogo, leerCsv, numeroFlexible, planearImportacion, type PerfumeCatalogo } from '../src/shared/catalogoCsv';

const MLS = [16, 25, 35, 60];
const TABLA = { 160: { 16: 90, 25: 120, 35: 160, 60: 250 }, 180: { 16: 100, 25: 135, 35: 180, 60: 280 } };
const base = (p: Partial<PerfumeCatalogo>): PerfumeCatalogo => ({
  id: 'x', codigo: 1, nombre: 'X', descripcion: '', genero: 'Hombre', familias: [], mas_vendido: false, activo: true, precio_base: 160, precios: {}, ml: null, ...p,
});
const CATALOGO = [
  base({ id: '1-million', codigo: 1, nombre: '1 Million', familias: ['Dulce'], precios: { 16: 95 }, ml: 500 }),
  base({ id: 'good-girl', codigo: 2, nombre: 'Good Girl', genero: 'Mujer', precio_base: 180, descripcion: 'Dulce, "noche"' }),
];

describe('leer CSV', () => {
  it('detecta coma, punto y coma o tabulador y respeta comillas', () => {
    expect(leerCsv('\uFEFFa,b\r\n"x, y","di ""hola"""\n')).toEqual([['a', 'b'], ['x, y', 'di "hola"']]);
    expect(leerCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(leerCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(leerCsv(`n\n"'=1+1"`)).toEqual([['n'], ['=1+1']]);
  });
  it('números con pesos, miles y coma decimal', () => {
    expect(numeroFlexible('$1,234.50')).toBe(1234.5);
    expect(numeroFlexible('1.234,50')).toBe(1234.5);
    expect(numeroFlexible('$160,00')).toBe(160);
    expect(numeroFlexible('1,500')).toBe(1500);
    expect(numeroFlexible('250 ml')).toBe(250);
    expect(numeroFlexible('')).toBeNull();
    expect(numeroFlexible('mucho')).toBeNaN();
  });
});

describe('importar catálogo', () => {
  const exportado = aCsv(filasCatalogo(CATALOGO, MLS, TABLA));

  it('lo exportado se vuelve a importar sin cambios', () => {
    const plan = planearImportacion(exportado, CATALOGO, MLS, TABLA);
    expect(plan).toMatchObject({ altas: [], cambios: [], conteos: [], errores: [], sinCambios: 2, filas: 2 });
  });

  it('detecta precios, venta, existencia y altas', () => {
    const csv = [
      'Número,Nombre,Para,Precio 35 ml,Precio 60 ml,En venta,Existencia ml',
      '1,1 Million,,180,,no,450',
      '2,,,,,,',
      ',Sauvage Elixir,h,200,,,300',
      '77,Libre 77,,160,,,',
    ].join('\n');
    const plan = planearImportacion(csv, CATALOGO, MLS, TABLA);
    expect(plan.errores).toEqual([]);
    expect(plan.cambios).toHaveLength(1);
    expect(plan.cambios[0].campos).toEqual({ activo: false });
    // Solo cambió el de 35 ml: los demás conservan su precio actual (16 ml propio de $95).
    expect(plan.cambios[0].precios).toEqual({ 16: 95, 25: 120, 35: 180, 60: 250 });
    expect(plan.cambios[0].detalles).toContain('35 ml: $160 → $180');
    expect(plan.conteos).toEqual([{ fila: 2, id: '1-million', codigo: 1, nombre: '1 Million', esperado: 500, contado: 450 }]);
    expect(plan.altas.map((a) => [a.codigo, a.nombre, a.campos.genero, a.precios[35], a.ml])).toEqual([[undefined, 'Sauvage Elixir', 'Hombre', 200, 300], [77, 'Libre 77', 'Unisex', 160, undefined]]);
    expect(plan.altas[0].precios[16]).toBe(110); // proporcional a la tabla, redondeado a $5
    expect(plan.sinCambios).toBe(1);
  });

  it('reporta errores por fila sin frenar las demás', () => {
    const csv = [
      'ID,Número,Nombre,Para,Precio 35 ml',
      'no-existe,,Algo,,160',
      'good-girl,1,,,',
      ',,Sin precio,,',
      ',,Caro,Robot,160',
      '1-million,,,,abc',
      'good-girl,,Good Girl Blush,,',
      'good-girl,,Otra vez,,',
    ].join('\n');
    const plan = planearImportacion(csv, CATALOGO, MLS, TABLA);
    expect(plan.errores.map((e) => e.fila)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(plan.errores[1].mensaje).toContain('ya lo tiene 1 Million');
    expect(plan.cambios).toEqual([]); // la fila 7 repite a good-girl (ya en la fila 3)
  });

  it('sin columnas reconocibles no hace nada', () => {
    const plan = planearImportacion('foo,bar\n1,2', CATALOGO, MLS, TABLA);
    expect(plan.errores[0].mensaje).toContain('No reconozco las columnas');
    expect(plan.filas).toBe(0);
  });
});
