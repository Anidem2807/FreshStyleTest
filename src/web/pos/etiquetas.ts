// Etiquetas de perfume en la Niimbot D110 por Web Bluetooth (NiimBlueLib).
// Regla de oro: nada de aquí puede romper ni detener una venta. Todas las funciones públicas
// atrapan sus errores y solo informan el resultado; la librería se carga hasta que se usa.
import { effect, signal } from '@preact/signals';
import type { ItemVenta } from './cola';
import { catalogo } from './cola';

type Lib = typeof import('@mmote/niimbluelib');
type Cliente = InstanceType<Lib['NiimbotBluetoothClient']>;

/** Web Bluetooth solo existe en Chrome/Edge de Android y computadora (no en iPhone ni Firefox). */
export const soportaEtiquetas = typeof navigator !== 'undefined' && 'bluetooth' in navigator && window.isSecureContext;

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
    /* sin almacenamiento: la preferencia vive solo en memoria */
  }
};

/** Casilla "Imprimir etiquetas al cobrar". Apagada por defecto: así la venta queda igual que siempre. */
export const imprimirAlVender = signal<boolean>(soportaEtiquetas && leer('ss.etq.auto', false));
effect(() => guardar('ss.etq.auto', imprimirAlVender.value));

/** Largo del rollo en mm. Las etiquetas típicas de la D110 miden 12 mm de alto (cabezal de 96 puntos). */
export const LARGOS = [40, 30, 22] as const;
export const largoMm = signal<number>(leer('ss.etq.largo', 40));
effect(() => guardar('ss.etq.largo', largoMm.value));

export type EstadoImpresora = 'desconectada' | 'conectando' | 'conectada';
export const impresora = signal<{ estado: EstadoImpresora; nombre?: string; error?: string }>({ estado: 'desconectada' });

export interface Etiqueta {
  nombre: string;
  ml: number | null;
  codigo: number | null;
}

export interface Trabajo {
  id: number;
  folio?: string;
  etiquetas: Etiqueta[];
  estado: 'imprimiendo' | 'ok' | 'error';
  mensaje?: string;
}
/** El último trabajo de impresión, para mostrar "Imprimiendo…", "Listo" o el error con Reintentar. */
export const ultimoTrabajo = signal<Trabajo | null>(null);

let lib: Promise<Lib> | null = null;
let cliente: Cliente | null = null;
let cola: Promise<unknown> = Promise.resolve();
let siguienteId = 1;

const cargarLib = () => (lib ??= import('@mmote/niimbluelib'));

const conLimite = <T,>(p: Promise<T>, ms: number, msg: string) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);

function mensajeDe(e: unknown): string {
  const err = e as Error & { name?: string };
  if (err?.name === 'NotFoundError') return 'No se eligió ninguna impresora';
  if (err?.name === 'SecurityError') return 'El navegador no permitió usar Bluetooth';
  if (err?.name === 'NetworkError') return 'Se perdió la conexión con la impresora';
  const m = String(err?.message ?? e ?? '');
  if (/bluetooth adapter|adapter not available|Bluetooth is not/i.test(m)) return 'Enciende el Bluetooth del teléfono';
  if (/timeout|tiempo/i.test(m)) return 'La impresora no respondió a tiempo';
  if (/paper|label|rfid|cover|tapa/i.test(m)) return `Revisa el rollo o la tapa (${m})`;
  return m || 'Error desconocido';
}

async function abrir(lb: Lib, dispositivo?: BluetoothDevice): Promise<Cliente> {
  const c = new lb.NiimbotBluetoothClient();
  c.on('disconnect', () => {
    if (cliente === c) {
      cliente = null;
      impresora.value = { estado: 'desconectada', nombre: impresora.value.nombre };
    }
  });
  const info = await conLimite(c.connect(dispositivo ? { authorizedDevice: dispositivo } : undefined), 30000, 'La impresora no respondió a tiempo');
  cliente = c;
  impresora.value = { estado: 'conectada', nombre: info.deviceName ?? 'Niimbot' };
  guardar('ss.etq.nombre', info.deviceName ?? '');
  return c;
}

/** Abre el selector de Bluetooth del navegador. Debe llamarse desde un toque del usuario. Nunca lanza. */
export async function conectarImpresora(): Promise<boolean> {
  if (!soportaEtiquetas) return false;
  if (cliente?.isConnected()) return true;
  impresora.value = { estado: 'conectando', nombre: impresora.value.nombre };
  try {
    await abrir(await cargarLib());
    return true;
  } catch (e) {
    impresora.value = { estado: 'desconectada', nombre: impresora.value.nombre, error: mensajeDe(e) };
    return false;
  }
}

/** Reconecta sin selector a una impresora ya autorizada, si el navegador lo permite. */
async function reconectarEnSilencio(): Promise<Cliente | null> {
  const bt = navigator.bluetooth as Bluetooth & { getDevices?: () => Promise<BluetoothDevice[]> };
  if (typeof bt.getDevices !== 'function') return null;
  try {
    const nombre = leer<string>('ss.etq.nombre', '');
    const lista = await bt.getDevices();
    const d = lista.find((x) => nombre && x.name === nombre) ?? lista.find((x) => /^D1\d/i.test(x.name ?? ''));
    if (!d) return null;
    impresora.value = { estado: 'conectando', nombre: d.name };
    return await abrir(await cargarLib(), d);
  } catch {
    impresora.value = { estado: 'desconectada', nombre: impresora.value.nombre };
    return null;
  }
}

export async function desconectarImpresora() {
  const c = cliente;
  cliente = null;
  impresora.value = { estado: 'desconectada', nombre: impresora.value.nombre };
  try {
    await c?.disconnect();
  } catch {
    /* ya estaba desconectada */
  }
}

/** Una etiqueta por pieza de perfume (los artículos libres no llevan etiqueta). */
export function etiquetasDeVenta(items: ItemVenta[]): Etiqueta[] {
  const perfumes = catalogo.value?.perfumes ?? [];
  return items
    .filter((i) => i.perfume_id && i.ml)
    .flatMap((i) => {
      const codigo = perfumes.find((p) => p.id === i.perfume_id)?.codigo ?? null;
      return Array.from({ length: Math.max(1, i.cantidad) }, () => ({ nombre: i.nombre, ml: i.ml, codigo }));
    });
}

/* ---------- Diseño de la etiqueta ---------- */

const PUNTOS_POR_MM = 8; // 203 dpi
const ALTO = 96; // cabezal de la D110: 12 mm

function partir(ctx: CanvasRenderingContext2D, texto: string, ancho: number, maxLineas: number): string[] | null {
  const palabras = texto.split(/\s+/).filter(Boolean);
  const lineas: string[] = [];
  let actual = '';
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (ctx.measureText(prueba).width <= ancho) actual = prueba;
    else {
      if (!actual || ctx.measureText(p).width > ancho) return null;
      lineas.push(actual);
      actual = p;
    }
  }
  if (actual) lineas.push(actual);
  return lineas.length <= maxLineas ? lineas : null;
}

/**
 * Dibuja la etiqueta acostada (largo × 12 mm) en blanco y negro puro:
 *   SNOOPSTYLE ················ #12 · 35 ml
 *   ─────────────────────────────────────
 *   NOMBRE DEL PERFUME (lo más grande que quepa, hasta 3 renglones)
 */
export function dibujarEtiqueta(e: Etiqueta, largo = largoMm.value): HTMLCanvasElement {
  const W = Math.round(largo * PUNTOS_POR_MM);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = ALTO;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, ALTO);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';

  const mx = 12; // margen lateral (~1.5 mm)
  const util = W - mx * 2;
  const fuente = (peso: number, px: number) => `${peso} ${px}px Inter, "Helvetica Neue", Arial, sans-serif`;

  // Encabezado
  const cab = largo >= 30 ? 17 : 15;
  ctx.font = fuente(800, cab);
  const detalle = [e.codigo ? `#${e.codigo}` : '', e.ml ? `${e.ml} ml` : ''].filter(Boolean).join(' · ');
  const yCab = 22;
  ctx.textAlign = 'right';
  ctx.fillText(detalle, W - mx, yCab);
  const anchoDetalle = detalle ? ctx.measureText(detalle).width + 10 : 0;
  ctx.textAlign = 'left';
  if (util - anchoDetalle > 60) {
    ctx.font = fuente(700, cab - 3);
    ctx.fillText(largo >= 30 ? 'SNOOPSTYLE' : 'SNOOP', mx, yCab);
  }
  ctx.fillRect(mx, yCab + 5, util, 2);

  // Nombre: busca el tamaño más grande que quepa en 1 o 2 renglones.
  const nombre = e.nombre.trim().toUpperCase();
  const top = yCab + 9;
  const espacio = ALTO - top - 4;
  for (let px = 40; px >= 12; px--) {
    ctx.font = fuente(800, px);
    const lineas = partir(ctx, nombre, util, px * 3.1 <= espacio ? 3 : px * 2.1 <= espacio ? 2 : 1);
    if (!lineas) continue;
    const alto = lineas.length * px * 1.02;
    if (alto > espacio) continue;
    let y = top + (espacio - alto) / 2 + px * 0.86;
    for (const l of lineas) {
      ctx.fillText(l, mx, y);
      y += px * 1.02;
    }
    return cv;
  }
  // No cupo ni en 12 px: recorta con puntos suspensivos.
  ctx.font = fuente(800, 14);
  let t = nombre;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > util) t = t.slice(0, -1);
  ctx.fillText(`${t}…`, mx, top + espacio / 2 + 6);
  return cv;
}

/* ---------- Impresión ---------- */

async function imprimirAhora(lb: Lib, c: Cliente, etiquetas: Etiqueta[]) {
  const tipo = c.getPrintTaskType() ?? 'D110';
  const meta = c.getModelMetadata();
  const tarea = c.protocol.newPrintTask(tipo, {
    totalPages: etiquetas.length,
    density: meta?.densityDefault ?? 2,
    labelType: lb.LabelType.WithGaps,
  });
  const direccion = meta?.printDirection ?? 'left';
  try {
    await tarea.printInit();
    for (const e of etiquetas) {
      const img = lb.ImageEncoder.encodeCanvas(dibujarEtiqueta(e), lb.PageColorType.SingleColor, direccion);
      await tarea.printPage(img, 1);
      await tarea.waitForPageFinished();
    }
    await tarea.waitForFinished();
  } finally {
    try {
      await tarea.printEnd();
    } catch {
      /* si ya terminó o se desconectó, no importa */
    }
  }
}

/**
 * Imprime las etiquetas. Nunca lanza: devuelve true/false y deja el resultado en `ultimoTrabajo`.
 * `elegir` = true solo cuando viene de un toque (Reimprimir/Reintentar) y se puede abrir el selector.
 */
export function imprimirEtiquetas(etiquetas: Etiqueta[], opciones: { folio?: string; elegir?: boolean } = {}): Promise<boolean> {
  if (!soportaEtiquetas || !etiquetas.length) return Promise.resolve(false);
  const trabajo: Trabajo = { id: siguienteId++, folio: opciones.folio, etiquetas, estado: 'imprimiendo' };
  ultimoTrabajo.value = trabajo;
  const fin = (estado: Trabajo['estado'], mensaje?: string) => {
    if (ultimoTrabajo.value?.id === trabajo.id) ultimoTrabajo.value = { ...trabajo, estado, mensaje };
    return estado === 'ok';
  };

  // El selector de Bluetooth necesita el toque del usuario: se pide antes de entrar a la cola.
  const conexion = !cliente?.isConnected() && opciones.elegir ? conectarImpresora() : Promise.resolve(true);

  const job = cola.then(async () => {
    try {
      await conexion;
      const lb = await cargarLib();
      const c = cliente?.isConnected() ? cliente : await reconectarEnSilencio();
      if (!c) return fin('error', 'Impresora no conectada');
      await conLimite(imprimirAhora(lb, c, etiquetas), 20000 + etiquetas.length * 10000, 'La impresora no respondió a tiempo');
      return fin('ok');
    } catch (e) {
      console.warn('[etiquetas]', e);
      return fin('error', mensajeDe(e));
    }
  });
  cola = job.catch(() => false);
  return job;
}
