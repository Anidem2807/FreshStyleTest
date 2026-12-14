import type { Colores } from '../shared/tipos';

// Tema por negocio: tres colores (primario, fondo, acento) se vuelven variables CSS.
// El resto de tonos (superficies, bordes, texto) se derivan en estilos.css con color-mix().

export const COLORES_BASE: Colores = { primario: '#8a5a3b', fondo: '#f6efe6', acento: '#c08a5b' };

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Luminancia relativa WCAG. */
export function luminancia(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Negro o blanco, el que contraste más (respaldo de contrast-color()). */
export const textoSobre = (hex: string) => (luminancia(hex) > 0.179 ? '#1d1a17' : '#ffffff');

export function aplicarColores(c: Colores | null | undefined, el: HTMLElement = document.documentElement) {
  const col = c ?? COLORES_BASE;
  el.style.setProperty('--primario', col.primario);
  el.style.setProperty('--fondo', col.fondo);
  el.style.setProperty('--acento', col.acento);
  el.style.setProperty('--sobre-primario', textoSobre(col.primario));
  el.style.setProperty('--sobre-acento', textoSobre(col.acento));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', col.fondo);
}

const aHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

function hsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function deHsl(h: number, s: number, l: number) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return aHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * Sugiere paletas a partir de un logo o foto: agrupa los píxeles en cubos de color, toma los más frecuentes
 * con algo de saturación y arma combinaciones legibles (primario oscuro, fondo claro del mismo tono, acento).
 */
export async function paletasDesdeImagen(src: string): Promise<Colores[]> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const lado = 64;
  const cv = new OffscreenCanvas(lado, lado);
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(img, 0, 0, lado, lado);
  const { data } = ctx.getImageData(0, 0, lado, lado);
  const cubos = new Map<number, { peso: number; n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue; // transparente
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const [, s, l] = hsl(r, g, b);
    if (l > 0.94 || l < 0.06) continue; // fondo blanco o negro puro
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const c = cubos.get(k) ?? { peso: 0, n: 0, r: 0, g: 0, b: 0 };
    c.peso += s < 0.12 ? 0.4 : 1; // los grises cuentan menos
    c.n++;
    c.r += r; c.g += g; c.b += b;
    cubos.set(k, c);
  }
  const tonos = [...cubos.values()].sort((a, z) => z.peso - a.peso).slice(0, 8).map((c) => hsl(c.r / c.n, c.g / c.n, c.b / c.n));
  // Tonos distintos entre sí (más de 25° de diferencia o uno gris y otro no).
  const distintos: number[][] = [];
  for (const t of tonos) {
    const dif = (x: number[]) => Math.min(Math.abs(x[0] - t[0]), 360 - Math.abs(x[0] - t[0]));
    if (distintos.every((x) => dif(x) > 25 || Math.abs(x[1] - t[1]) > 0.35)) distintos.push(t);
  }
  const paletas: Colores[] = [];
  const agregar = (p: Colores) => { if (!paletas.some((x) => x.primario === p.primario && x.acento === p.acento)) paletas.push(p); };
  const base = (t: number[]) => Math.min(Math.max(t[1], 0.18), 0.55);
  // 1) principal = color dominante oscurecido, acento = segundo color del logo. 2) al revés. 3) neutra cálida con el dominante de acento.
  const [a1, a2] = [distintos[0], distintos[1] ?? [(distintos[0]?.[0] ?? 25) + 30, 0.4, 0.55]];
  if (a1) {
    agregar({ primario: deHsl(a1[0], base(a1), 0.3), fondo: deHsl(a1[0], Math.min(base(a1), 0.3), 0.95), acento: deHsl(a2[0], Math.min(base(a2) + 0.1, 0.65), 0.55) });
    agregar({ primario: deHsl(a2[0], base(a2), 0.3), fondo: deHsl(a2[0], Math.min(base(a2), 0.3), 0.95), acento: deHsl(a1[0], Math.min(base(a1) + 0.1, 0.65), 0.55) });
    agregar({ primario: deHsl(30, 0.12, 0.22), fondo: deHsl(35, 0.3, 0.95), acento: deHsl(a1[0], Math.min(base(a1) + 0.1, 0.65), 0.5) });
  }
  return paletas;
}

/** Reduce una imagen a un cuadrado de `lado` px en data URL (para logo). */
export async function reducirImagen(archivo: File, lado = 256): Promise<string> {
  const bmp = await createImageBitmap(archivo);
  const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * escala), h = Math.round(bmp.height * escala);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  return cv.toDataURL('image/webp', 0.85).startsWith('data:image/webp') ? cv.toDataURL('image/webp', 0.85) : cv.toDataURL('image/png');
}
