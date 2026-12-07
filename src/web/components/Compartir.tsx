import { useMemo, useRef, useState } from 'preact/hooks';
import { encode } from 'uqr';
import { Hoja } from './Hoja';
import { Icono } from './Icono';
import { LIS, MARCAS, Marca, type Variante } from './Marca';
import { toast } from './toast';

// Compartir el catálogo o la reserva: QR para enseñarlo en el tianguis, enlace para copiar,
// compartir nativo del teléfono y un PNG listo para imprimir.
export const DESTINOS: Record<'inicio' | 'catalogo' | 'reservar', { ruta: string; marca: Variante; titulo: string; corto: string; texto: string }> = {
  inicio: { ruta: '/', marca: 'somos', titulo: 'Somos Style', corto: 'Todo', texto: 'Escanea: reserva tu corte o arma tu pedido de perfumes' },
  catalogo: { ruta: '/catalogo', marca: 'fresh', titulo: 'Catálogo de perfumes', corto: 'Perfumes', texto: 'Escanea y arma tu pedido de perfumes FreshStyle' },
  reservar: { ruta: '/reservar', marca: 'renew', titulo: 'Reserva tu cita', corto: 'Citas', texto: 'Escanea y aparta tu corte en RenewStyle' },
};
type Destino = keyof typeof DESTINOS;

const urlDe = (d: Destino) => new URL(DESTINOS[d].ruta, location.origin).href;

/** Módulos del QR (corrección alta para poder poner la flor de lis al centro). */
function useQr(texto: string) {
  return useMemo(() => {
    const q = encode(texto, { ecc: 'H', border: 0 });
    const n = q.size;
    const hueco = Math.ceil(n * 0.22) | 1; // cuadro libre al centro para el logo
    const ini = (n - hueco) / 2;
    const libre = (x: number, y: number) => x >= ini - 0.5 && x < ini + hueco - 0.5 && y >= ini - 0.5 && y < ini + hueco - 0.5;
    return { n, data: q.data, libre, ini, hueco };
  }, [texto]);
}

function Qr({ texto }: { texto: string }) {
  const { n, data, libre, ini, hueco } = useQr(texto);
  let d = '';
  data.forEach((fila, y) => fila.forEach((on, x) => { if (on && !libre(x, y)) d += `M${x} ${y}h1v1h-1z`; }));
  const m = hueco * 0.8;
  return (
    <svg class="qr" viewBox={`-2 -2 ${n + 4} ${n + 4}`} role="img" aria-label="Código QR">
      <rect x="-2" y="-2" width={n + 4} height={n + 4} rx="2" fill="#fff" />
      <path d={d} fill="#09090b" shape-rendering="crispEdges" />
      <svg x={ini + (hueco - m) / 2 - 0.5} y={ini + (hueco - m) / 2 - 0.5} width={m} height={m} viewBox="0 0 24 24"><path d={LIS} fill="#09090b" /></svg>
    </svg>
  );
}

/** PNG de 1080×1350 con marca, QR y enlace: para imprimir o mandar por WhatsApp. */
async function descargarPng(destino: Destino) {
  const d = DESTINOS[destino];
  const url = urlDe(destino);
  const q = encode(url, { ecc: 'H', border: 0 });
  const W = 1080, H = 1350, lado = 760, x0 = (W - lado) / 2, y0 = 300;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = c.getContext('2d')!;
  const fondo = g.createLinearGradient(0, 0, 0, H);
  fondo.addColorStop(0, '#0d0b0c'); fondo.addColorStop(1, '#160d0b');
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  const brasa = g.createRadialGradient(W / 2, H + 100, 50, W / 2, H + 100, 900);
  brasa.addColorStop(0, d.marca === 'fresh' ? 'rgba(242,137,74,.4)' : 'rgba(106,168,240,.35)'); brasa.addColorStop(1, 'transparent');
  g.fillStyle = brasa; g.fillRect(0, 0, W, H);
  await document.fonts.load("120px 'New Rocker'").catch(() => {});
  g.textAlign = 'center';
  const plata = g.createLinearGradient(0, 110, 0, 220);
  plata.addColorStop(0, '#ffffff'); plata.addColorStop(0.45, '#d4d4d8'); plata.addColorStop(0.6, '#8b8b94'); plata.addColorStop(1, '#e4e4e7');
  g.fillStyle = plata; g.font = "130px 'New Rocker', serif"; g.fillText(MARCAS[d.marca].nombre, W / 2, 210);
  g.fillStyle = d.marca === 'fresh' ? '#f2894a' : '#a0cafc'; g.font = '600 34px Cinzel, serif';
  g.fillText(MARCAS[d.marca].giro.toUpperCase().split('').join(String.fromCharCode(8202)), W / 2, 262);
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x0 - 40, y0 - 40, lado + 80, lado + 80, 36); g.fill();
  const t = lado / q.size;
  const hueco = Math.ceil(q.size * 0.22) | 1, ini = (q.size - hueco) / 2;
  g.fillStyle = '#09090b';
  q.data.forEach((fila, y) => fila.forEach((on, x) => {
    const libre = x >= ini - 0.5 && x < ini + hueco - 0.5 && y >= ini - 0.5 && y < ini + hueco - 0.5;
    if (on && !libre) g.fillRect(Math.floor(x0 + x * t), Math.floor(y0 + y * t), Math.ceil(t), Math.ceil(t));
  }));
  const lis = new Path2D(LIS); const s = (hueco * t * 0.8) / 24;
  g.save(); g.translate(W / 2 - 12 * s, y0 + lado / 2 - 12 * s); g.scale(s, s); g.fill(lis); g.restore();
  g.fillStyle = '#fafafa'; g.font = '600 46px Inter, sans-serif'; g.fillText(d.texto, W / 2, y0 + lado + 120, W - 80);
  g.fillStyle = '#a1a1aa'; g.font = '500 36px Inter, sans-serif'; g.fillText(url.replace(/^https?:\/\//, ''), W / 2, y0 + lado + 180);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) return toast('No se pudo crear la imagen');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `qr-${destino}.png` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function Compartir({ abierta, onCerrar, inicial = 'catalogo', elegir = false }: { abierta: boolean; onCerrar: () => void; inicial?: Destino; elegir?: boolean }) {
  const [destino, setDestino] = useState<Destino>(inicial);
  const tarjeta = useRef<HTMLDivElement>(null);
  const d = DESTINOS[destino];
  const url = urlDe(destino);

  async function copiar() {
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { toast(url); }
  }
  async function compartir() {
    try { await navigator.share({ title: d.titulo, text: d.texto, url }); } catch (e) { if ((e as Error).name !== 'AbortError') copiar(); }
  }
  const grande = () => tarjeta.current?.requestFullscreen?.().catch(() => {});

  return (
    <Hoja abierta={abierta} onCerrar={onCerrar} titulo="Compartir">
      <div class="compartir">
        {elegir && (
          <div class="segmentado compacto" role="group" aria-label="Qué compartir">
            {(Object.keys(DESTINOS) as Destino[]).map((k) => (
              <button key={k} type="button" class="tocable" aria-pressed={destino === k} onClick={() => setDestino(k)}><Icono n="check" class="check" />{DESTINOS[k].corto}</button>
            ))}
          </div>
        )}
        <div class={`tarjeta-qr v-${d.marca}`} ref={tarjeta} onClick={grande}>
          <Marca v={d.marca} tam="chica" />
          <Qr texto={url} />
          <p>{d.texto}</p>
        </div>
        <div class="enlace-copiar">
          <Icono n="enlace" />
          <span>{url.replace(/^https?:\/\//, '')}</span>
          <button type="button" class="btn tonal tocable" onClick={copiar}><Icono n="copiar" />Copiar</button>
        </div>
        <div class="fila-2">
          {'share' in navigator
            ? <button type="button" class="btn filled tocable" onClick={compartir}><Icono n="compartir" />Compartir</button>
            : <button type="button" class="btn filled tocable" onClick={copiar}><Icono n="copiar" />Copiar enlace</button>}
          <button type="button" class="btn tonal tocable" onClick={() => descargarPng(destino)}><Icono n="descargar" />Imagen QR</button>
        </div>
        <button type="button" class="btn tocable" onClick={grande}><Icono n="pantalla" />Mostrar en grande</button>
      </div>
    </Hoja>
  );
}
