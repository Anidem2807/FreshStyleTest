import { describe, expect, it } from 'vitest';
import { PRESENTACIONES_INICIALES as P, TABLA_INICIAL as T, cambio, descuentoRelleno, precioEn, totalesVenta } from '../src/shared/precios';

describe('precioEn', () => {
  it('usa la tabla para los niveles $160 y $180', () => {
    expect([16, 25, 35, 60].map((ml) => precioEn({ precioBase: 160 }, ml, T))).toEqual([90, 120, 160, 250]);
    expect([16, 25, 35, 60].map((ml) => precioEn({ precioBase: 180 }, ml, T))).toEqual([100, 135, 180, 280]);
  });
  it('respeta el precio propio del perfume', () => {
    expect(precioEn({ precioBase: 160, precios: { 16: 95 } }, 16, T)).toBe(95);
  });
  it('calcula en proporción un nivel que no está en la tabla, redondeado a $5', () => {
    expect([16, 25, 35, 60].map((ml) => precioEn({ precioBase: 200 }, ml, T))).toEqual([110, 150, 200, 310]);
  });
});

describe('Relleno FreshStyle', () => {
  it('descuenta $15, $20, $20 y $30', () => {
    expect([16, 25, 35, 60].map((ml) => descuentoRelleno(ml, P))).toEqual([15, 20, 20, 30]);
  });
  it('totales con relleno y descuento general (venta real del 27 oct: Le Male Elixir 16 ml rellenado = $75)', () => {
    expect(totalesVenta([{ precioUnitario: 90, cantidad: 1, ml: 16, rellenado: true }], P).total).toBe(75);
    const t = totalesVenta(
      [
        { precioUnitario: 90, cantidad: 2, ml: 16, rellenado: true },
        { precioUnitario: 280, cantidad: 1, ml: 60 },
      ],
      P,
      10,
    );
    expect(t).toEqual({ productos: 460, rellenos: 30, subtotal: 430, descuento: 10, total: 420 });
  });
  it('el descuento general no deja el total negativo', () => {
    expect(totalesVenta([{ precioUnitario: 90, cantidad: 1 }], P, 500).total).toBe(0);
  });
  it('cambio', () => {
    expect(cambio(160, 200)).toBe(40);
    expect(cambio(160, 100)).toBeNull();
  });
});
