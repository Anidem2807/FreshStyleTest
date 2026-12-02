// Precios por presentación (16, 25, 35 y 60 ml) y descuento por Relleno FreshStyle.
// El precio base de cada perfume es el de 35 ml. La tabla de niveles ($160, $180…) vive en la
// base de datos (tabla `tabla_precios`); un perfume puede tener precio propio por presentación.

export const ML_BASE = 35;

export interface Presentacion {
  ml: number;
  descuentoRelleno: number;
}

/** precio de 35 ml → { ml → precio } */
export type TablaPrecios = Record<number, Record<number, number>>;

export interface PerfumePrecio {
  precioBase: number;
  /** Precio propio por presentación, si el administrador lo fijó. */
  precios?: Record<number, number | null | undefined>;
}

export const PRESENTACIONES_INICIALES: Presentacion[] = [
  { ml: 16, descuentoRelleno: 15 },
  { ml: 25, descuentoRelleno: 20 },
  { ml: 35, descuentoRelleno: 20 },
  { ml: 60, descuentoRelleno: 30 },
];

export const TABLA_INICIAL: TablaPrecios = {
  160: { 16: 90, 25: 120, 35: 160, 60: 250 },
  180: { 16: 100, 25: 135, 35: 180, 60: 280 },
};

const redondear5 = (n: number) => Math.round(n / 5) * 5;

/**
 * Precio de un perfume en una presentación:
 * 1. el precio propio del perfume, si existe;
 * 2. el de la tabla para su nivel de precio;
 * 3. si su nivel no está en la tabla, proporcional al nivel más cercano, redondeado a $5.
 */
export function precioEn(p: PerfumePrecio, ml: number, tabla: TablaPrecios): number {
  const base = Number(p.precioBase) || 0;
  const propio = p.precios?.[ml];
  if (propio !== undefined && propio !== null) return Number(propio);
  if (ml === ML_BASE) return base;
  const nivel = tabla[base];
  if (nivel && nivel[ml] !== undefined) return nivel[ml];
  const niveles = Object.keys(tabla)
    .map(Number)
    .filter((n) => tabla[n][ml] !== undefined);
  if (!niveles.length || !base) return base;
  const cercano = niveles.reduce((a, b) => (Math.abs(b - base) < Math.abs(a - base) ? b : a));
  return redondear5((base * tabla[cercano][ml]) / cercano);
}

export function descuentoRelleno(ml: number, presentaciones: Presentacion[]): number {
  return presentaciones.find((p) => p.ml === ml)?.descuentoRelleno ?? 0;
}

export interface LineaVenta {
  precioUnitario: number;
  cantidad: number;
  ml?: number | null;
  rellenado?: boolean;
}

/** Totales de una venta. El descuento general nunca deja el total en negativo. */
export function totalesVenta(lineas: LineaVenta[], presentaciones: Presentacion[], descuentoGeneral = 0) {
  let productos = 0;
  let rellenos = 0;
  for (const l of lineas) {
    productos += l.precioUnitario * l.cantidad;
    if (l.rellenado && l.ml) rellenos += Math.min(descuentoRelleno(l.ml, presentaciones), l.precioUnitario) * l.cantidad;
  }
  const subtotal = productos - rellenos;
  const descuento = Math.min(Math.max(0, descuentoGeneral), subtotal);
  return { productos, rellenos, subtotal, descuento, total: subtotal - descuento };
}

export function cambio(total: number, recibido: number): number | null {
  return recibido >= total ? recibido - total : null;
}
