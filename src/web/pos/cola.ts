// Estado del punto de venta que vive en el teléfono: catálogo en caché, carrito y ventas por enviar.
// Sin señal todo sigue funcionando; las ventas se suben solas cuando vuelve la conexión, sin duplicarse
// (el servidor ignora folios ya guardados).
import { computed, effect, signal } from '@preact/signals';
import { api, ErrorApi, perfil } from '../api';
import { PRESENTACIONES_INICIALES, TABLA_INICIAL, ML_BASE, type Presentacion, type TablaPrecios } from '../../shared/precios';
import { diaEn } from '../../shared/fechas';
import type { Perfume } from '../../shared/tipos';

const leer = <T,>(k: string, def: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
};
const guardar = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* almacenamiento lleno o bloqueado: la app sigue en memoria */
  }
};

/* ---------- Catálogo ---------- */

export interface Catalogo {
  perfumes: Perfume[];
  presentaciones: Presentacion[];
  tabla: TablaPrecios;
  actualizado?: number;
}

export const catalogo = signal<Catalogo | null>(leer<Catalogo | null>('ss.catalogo', null));
export const catalogoError = signal('');

export async function cargarCatalogo() {
  try {
    const c = await api<Catalogo>('/api/catalogo');
    c.actualizado = Date.now();
    catalogo.value = c;
    catalogoError.value = '';
    guardar('ss.catalogo', c);
  } catch (e) {
    if (!catalogo.value) catalogoError.value = (e as Error).message;
  }
}

export const presentaciones = computed(() => catalogo.value?.presentaciones ?? PRESENTACIONES_INICIALES);
export const tabla = computed(() => catalogo.value?.tabla ?? TABLA_INICIAL);

/* ---------- Preferencias del vendedor ---------- */

export const mlActivo = signal<number>(leer('ss.ml', ML_BASE));
effect(() => guardar('ss.ml', mlActivo.value));
export const puntoVenta = signal<string>(leer('ss.punto', ''));
effect(() => guardar('ss.punto', puntoVenta.value));

/* ---------- Carrito ---------- */

export interface Linea {
  key: string;
  perfume_id: string | null;
  codigo: number | null;
  nombre: string;
  imagen: string | null;
  ml: number | null;
  rellenado: boolean;
  cantidad: number;
  precio_unitario: number;
}

export const carrito = signal<Linea[]>(leer('ss.carrito', []));
effect(() => guardar('ss.carrito', carrito.value));

export const claveLinea = (l: Pick<Linea, 'perfume_id' | 'ml' | 'rellenado' | 'precio_unitario'>) =>
  `${l.perfume_id}|${l.ml}|${l.rellenado ? 1 : 0}|${l.precio_unitario}`;

/** Agrega o suma; si dos líneas quedan iguales (mismo perfume, tamaño, relleno y precio) se juntan. */
export function agregarLinea(nueva: Omit<Linea, 'key'>) {
  const key = nueva.perfume_id ? claveLinea(nueva) : `libre-${Date.now()}`;
  const actual = carrito.value;
  const i = actual.findIndex((l) => l.key === key);
  carrito.value = i >= 0 ? actual.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + nueva.cantidad } : l)) : [...actual, { ...nueva, key }];
}

export function cambiarLinea(key: string, cambios: Partial<Linea>) {
  const lineas = carrito.value.map((l) => {
    if (l.key !== key) return l;
    const n = { ...l, ...cambios };
    return { ...n, key: n.perfume_id ? claveLinea(n) : n.key };
  });
  // Unir líneas que quedaron iguales.
  const unidas: Linea[] = [];
  for (const l of lineas) {
    const j = unidas.findIndex((u) => u.key === l.key);
    if (j >= 0) unidas[j] = { ...unidas[j], cantidad: unidas[j].cantidad + l.cantidad };
    else if (l.cantidad > 0) unidas.push(l);
  }
  carrito.value = unidas;
}

export const piezas = computed(() => carrito.value.reduce((s, l) => s + l.cantidad, 0));

/* ---------- Ventas en el teléfono ---------- */

export interface ItemVenta {
  perfume_id: string | null;
  nombre: string;
  ml: number | null;
  rellenado: boolean;
  cantidad: number;
  precio_unitario: number;
  descuento_relleno: number;
}

export interface VentaLocal {
  folio: string;
  fecha: string;
  punto_venta: string;
  vendedor_nombre: string;
  items: ItemVenta[];
  productos: number;
  rellenos: number;
  descuento: number;
  total: number;
  metodo: 'Efectivo' | 'Tarjeta' | 'Transferencia';
  recibido: number | null;
  cambio: number | null;
  notas: string;
  dispositivo: string;
  estado: 'pagada' | 'cancelada';
  enviada: boolean;
  cancelarPendiente?: boolean;
  rechazo?: string;
}

export const ventasLocales = signal<VentaLocal[]>(leer('ss.ventas', []));
effect(() => guardar('ss.ventas', ventasLocales.value.slice(0, 400)));

export const pendientes = computed(
  () => ventasLocales.value.filter((v) => (!v.enviada && !v.rechazo) || v.cancelarPendiente).length,
);

function dispositivo(): string {
  let d = leer<string>('ss.dispositivo', '');
  if (!d) {
    d = Math.random().toString(36).slice(2, 5).toUpperCase().padEnd(3, 'X');
    guardar('ss.dispositivo', d);
  }
  return d;
}

/** Folio legible y único por teléfono: FS{aammdd}-{teléfono}-{consecutivo}. Mismo formato que la hoja anterior. */
export function nuevoFolio(ahora = new Date()): string {
  const dia = diaEn(ahora).replace(/-/g, '').slice(2);
  const seq = leer<{ dia: string; n: number }>('ss.seq', { dia: '', n: 0 });
  const n = seq.dia === dia ? seq.n + 1 : 1;
  guardar('ss.seq', { dia, n });
  return `FS${dia}-${dispositivo()}-${String(n).padStart(3, '0')}`;
}

export function registrarLocal(v: Omit<VentaLocal, 'folio' | 'fecha' | 'dispositivo' | 'estado' | 'enviada' | 'vendedor_nombre'>): VentaLocal {
  const ahora = new Date();
  const venta: VentaLocal = {
    ...v,
    folio: nuevoFolio(ahora),
    fecha: ahora.toISOString(),
    dispositivo: dispositivo(),
    vendedor_nombre: perfil.value?.nombre ?? '',
    estado: 'pagada',
    enviada: false,
  };
  ventasLocales.value = [venta, ...ventasLocales.value];
  sincronizar();
  return venta;
}

export function cancelarLocal(folio: string) {
  ventasLocales.value = ventasLocales.value.map((v) => (v.folio === folio ? { ...v, estado: 'cancelada', cancelarPendiente: true } : v));
  sincronizar();
}

/* ---------- Sincronización ---------- */

export const estadoSync = signal<'listo' | 'enviando' | 'sin-red' | 'error'>(navigator.onLine ? 'listo' : 'sin-red');
let enCurso: Promise<void> | null = null;

export function sincronizar(): Promise<void> {
  if (enCurso) return enCurso;
  if (!perfil.value) return Promise.resolve();
  enCurso = (async () => {
    const porEnviar = ventasLocales.value.filter((v) => !v.enviada && !v.rechazo);
    const porCancelar = () => ventasLocales.value.filter((v) => v.enviada && v.cancelarPendiente);
    if (!porEnviar.length && !porCancelar().length) {
      estadoSync.value = navigator.onLine ? 'listo' : 'sin-red';
      return;
    }
    estadoSync.value = 'enviando';
    try {
      if (porEnviar.length) {
        const { resultados } = await api<{ resultados: { folio: string; ok: boolean; error: string | null }[] }>('/api/ventas', {
          method: 'POST',
          json: { ventas: porEnviar.map(({ enviada: _e, rechazo: _r, cancelarPendiente: _c, vendedor_nombre: _n, estado: _s, ...v }) => v) },
        });
        const r = new Map(resultados.map((x) => [x.folio, x]));
        ventasLocales.value = ventasLocales.value.map((v) => {
          const x = r.get(v.folio);
          if (!x) return v;
          return x.ok ? { ...v, enviada: true } : { ...v, rechazo: x.error ?? 'Rechazada' };
        });
      }
      for (const v of porCancelar()) {
        await api(`/api/ventas/${encodeURIComponent(v.folio)}/cancelar`, { method: 'POST' });
        ventasLocales.value = ventasLocales.value.map((x) => (x.folio === v.folio ? { ...x, cancelarPendiente: false } : x));
      }
      estadoSync.value = 'listo';
    } catch (e) {
      estadoSync.value = e instanceof ErrorApi && e.status === 0 ? 'sin-red' : 'error';
    }
  })().finally(() => (enCurso = null));
  return enCurso;
}

/** Reintenta al volver la señal, al regresar a la app y cada 30 s mientras haya pendientes. */
export function iniciarSincronizacion() {
  addEventListener('online', () => sincronizar());
  addEventListener('offline', () => (estadoSync.value = 'sin-red'));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sincronizar());
  setInterval(() => pendientes.value && sincronizar(), 30_000);
  sincronizar();
}
