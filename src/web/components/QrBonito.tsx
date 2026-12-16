import { encode } from 'uqr';
import { useMemo, useState } from 'preact/hooks';
import { Icono, avisar } from './ui';

/** Color legible para el QR: el primario del negocio si es oscuro; si no, casi negro. */
function colorQr(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--primario').trim();
  const m = v.match(/^#([0-9a-f]{6})$/i);
  if (!m) return '#1c1c1a';
  const n = parseInt(m[1], 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum < 0.45 ? v : '#1c1c1a';
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** QR con puntos redondos, esquinas suaves y el logo o la inicial al centro. Corrección alta (H) para que el centro no estorbe. */
export function svgQr(texto: string, o: { color: string; letra: string; logo?: string | null }): string {
  const { data, size } = encode(texto, { ecc: 'H', border: 0 });
  const m = 2; // margen en módulos
  const t = size + m * 2;
  const centro = Math.ceil(size * 0.24) | 1;
  const c0 = Math.floor((size - centro) / 2);
  const enOjo = (x: number, y: number) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  const enCentro = (x: number, y: number) => x >= c0 - 1 && x <= c0 + centro && y >= c0 - 1 && y <= c0 + centro;
  let puntos = '';
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (data[y][x] && !enOjo(x, y) && !enCentro(x, y)) puntos += `<circle cx="${x + m + 0.5}" cy="${y + m + 0.5}" r="0.43"/>`;
  const ojo = (x: number, y: number) =>
    `<rect x="${x + m + 0.5}" y="${y + m + 0.5}" width="6" height="6" rx="1.9" fill="none" stroke="${o.color}" stroke-width="1"/>` +
    `<rect x="${x + m + 2}" y="${y + m + 2}" width="3" height="3" rx="0.9"/>`;
  const cx = m + c0, lado = centro;
  const medio = o.logo
    ? `<clipPath id="qrc"><rect x="${cx}" y="${cx}" width="${lado}" height="${lado}" rx="${lado * 0.28}"/></clipPath><image href="${esc(o.logo)}" x="${cx}" y="${cx}" width="${lado}" height="${lado}" clip-path="url(#qrc)" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="${cx}" y="${cx}" width="${lado}" height="${lado}" rx="${lado * 0.28}"/><text x="${cx + lado / 2}" y="${cx + lado / 2}" dy=".36em" text-anchor="middle" font-family="Satoshi, system-ui, sans-serif" font-weight="700" font-size="${lado * 0.58}" fill="#fff">${esc(o.letra)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" role="img" aria-label="Código QR"><rect width="${t}" height="${t}" rx="${t * 0.06}" fill="#fff"/><g fill="${o.color}">${puntos}${ojo(0, 0)}${ojo(size - 7, 0)}${ojo(0, size - 7)}${medio}</g></svg>`;
}

async function aDataUrl(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src;
  try {
    const b = await (await fetch(src)).blob();
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(b); });
  } catch {
    return null;
  }
}

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
}

/** Cartel listo para imprimir o mandar: 1080×1350 (formato de Instagram). */
async function cartelPng(p: { url: string; titulo: string; nombre: string; logo?: string | null; llamado: string }): Promise<Blob> {
  const color = colorQr();
  const fondo = getComputedStyle(document.documentElement).getPropertyValue('--fondo').trim() || '#f3f2ef';
  const logo = p.logo ? await aDataUrl(p.logo) : null;
  const svg = svgQr(p.url, { color, letra: p.nombre.trim().charAt(0).toUpperCase(), logo });
  const img = await cargarImagen(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  await document.fonts?.ready;
  const W = 1080, H = 1350, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d')!;
  x.fillStyle = fondo; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff';
  x.beginPath(); x.roundRect(90, 300, 900, 900, 56); x.fill();
  x.drawImage(img, 150, 360, 780, 780);
  x.fillStyle = color; x.textAlign = 'center';
  x.font = '700 76px Satoshi, system-ui, sans-serif';
  let t = p.titulo;
  while (x.measureText(t).width > 940 && t.length > 4) t = t.slice(0, -2);
  x.fillText(t === p.titulo ? t : `${t}…`, W / 2, 150);
  x.globalAlpha = 0.7; x.font = '500 40px Satoshi, system-ui, sans-serif';
  x.fillText(p.llamado, W / 2, 225);
  x.globalAlpha = 0.55; x.font = '500 30px Satoshi, system-ui, sans-serif';
  x.fillText(p.url.replace(/^https?:\/\//, ''), W / 2, 1270);
  return await new Promise((ok) => cv.toBlob((b) => ok(b!), 'image/png'));
}

/**
 * Tarjeta de QR: el código con los colores y el logo del negocio, el enlace corto
 * y acciones para compartir la imagen, descargar el cartel o copiar el enlace.
 */
export function TarjetaQr({ url, titulo, nombre, logo, llamado = 'Escanea para agendar tu cita' }: { url: string; titulo: string; nombre: string; logo?: string | null; llamado?: string }) {
  const svg = useMemo(() => svgQr(url, { color: colorQr(), letra: nombre.trim().charAt(0).toUpperCase(), logo }), [url, nombre, logo]);
  const [ocupado, setOcupado] = useState(false);
  const archivo = `qr-${titulo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reservas'}.png`;

  const conCartel = async (fn: (b: Blob) => Promise<void>) => {
    setOcupado(true);
    try { await fn(await cartelPng({ url, titulo, nombre, logo, llamado })); }
    catch (e) { if ((e as Error).name !== 'AbortError') avisar('No se pudo preparar la imagen'); }
    finally { setOcupado(false); }
  };
  const descargar = () => conCartel(async (b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = archivo; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    avisar('Cartel descargado');
  });
  const compartirImagen = () => conCartel(async (b) => {
    const f = new File([b], archivo, { type: 'image/png' });
    if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: titulo, text: `${llamado}: ${url}` });
    else if (navigator.share) await navigator.share({ url, title: titulo });
    else { await navigator.clipboard?.writeText(url); avisar('Enlace copiado'); }
  });

  return (
    <div class="qr-tarjeta">
      <div class="qr-arte" dangerouslySetInnerHTML={{ __html: svg }} />
      <p class="qr-llamado">{llamado}</p>
      <button type="button" class="qr-url" onClick={() => navigator.clipboard?.writeText(url).then(() => { localStorage.setItem('compartido', '1'); avisar('Enlace copiado'); })} aria-label="Copiar enlace">
        <span>{url.replace(/^https?:\/\//, '')}</span><Icono n="content_copy" />
      </button>
      <div class="qr-acciones">
        <button type="button" class="boton tocable" disabled={ocupado} onClick={compartirImagen}><Icono n="ios_share" /> Compartir</button>
        <button type="button" class="boton tonal" disabled={ocupado} onClick={descargar}><Icono n="download" /> Cartel</button>
        <a class="boton texto" href={url} target="_blank" rel="noopener"><Icono n="open_in_new" /> Abrir</a>
      </div>
    </div>
  );
}
