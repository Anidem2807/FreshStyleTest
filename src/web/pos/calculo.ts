import { descuentoRelleno, totalesVenta, type Presentacion } from '../../shared/precios';
import type { ItemVenta, Linea } from './cola';

export function itemsDeCarrito(lineas: Linea[], pres: Presentacion[]): ItemVenta[] {
  return lineas.map((l) => ({
    perfume_id: l.perfume_id,
    nombre: l.nombre,
    ml: l.ml,
    rellenado: l.rellenado,
    cantidad: l.cantidad,
    precio_unitario: l.precio_unitario,
    descuento_relleno: l.rellenado && l.ml ? Math.min(descuentoRelleno(l.ml, pres), l.precio_unitario) : 0,
  }));
}

export function totalCarrito(lineas: Linea[], pres: Presentacion[], descuento = 0) {
  return totalesVenta(
    lineas.map((l) => ({ precioUnitario: l.precio_unitario, cantidad: l.cantidad, ml: l.ml, rellenado: l.rellenado })),
    pres,
    descuento,
  );
}
