import { useEffect, useRef, useState } from 'preact/hooks';
import { dinero } from '../formato';

// Columnas agrupadas: ingresos contra gastos por mes. Dos series validadas para daltonismo
// (azul de la marca y brasa); leyenda siempre visible, valor al pasar el dedo o el mouse.
export interface PuntoMes { mes: string; ingresos: number; gastos: number }
const corto = (m: string) => new Intl.DateTimeFormat('es-MX', { month: 'short', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`)).replace('.', '');
const compacto = (n: number) => (n >= 1000 ? `$${Math.round(n / 100) / 10}k` : `$${n}`);

/** Columna con la punta redondeada (4 px) y la base recta. */
function columna(x: number, top: number, base: number, ancho: number) {
  const h = Math.max(0, base - top);
  const r = Math.min(4, h, ancho / 2);
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + ancho - r}Q${x + ancho},${top} ${x + ancho},${top + r}V${base}Z`;
}

export function GraficaMeses({ datos, alto = 200 }: { datos: PuntoMes[]; alto?: number }) {
  const [foco, setFoco] = useState<number | null>(null);
  // El dibujo usa el ancho real del contenedor: el texto no crece al estirar la pantalla.
  const caja = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const max = Math.max(1, ...datos.flatMap((d) => [d.ingresos, d.gastos]));
  const paso = Math.pow(10, Math.floor(Math.log10(max)));
  const tope = Math.ceil(max / paso) * paso;
  const ticks = [0, tope / 2, tope];
  const H = alto, izq = 44, abajo = 24, arriba = 8;
  const banda = (W - izq) / datos.length;
  const ancho = Math.min(22, banda / 3);
  const base = H - abajo;
  const y = (v: number) => arriba + (base - arriba) * (1 - v / tope);
  const f = foco !== null ? datos[foco] : null;
  return (
    <figure class="grafica">
      <figcaption class="leyenda">
        <span><i class="s-ingresos" />Ingresos</span>
        <span><i class="s-gastos" />Gastos</span>
        <output class="dato-foco" aria-live="polite">{f ? `${corto(f.mes)}: ${dinero(f.ingresos)} de ingresos, ${dinero(f.gastos)} de gastos` : 'Toca una columna para ver el detalle'}</output>
      </figcaption>
      <div ref={caja}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Ingresos y gastos de los últimos meses" onMouseLeave={() => setFoco(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={izq} x2={W} y1={y(t)} y2={y(t)} class="rejilla-g" />
            <text x={izq - 8} y={y(t) + 4} class="eje" text-anchor="end">{compacto(t)}</text>
          </g>
        ))}
        {datos.map((d, i) => {
          const x0 = izq + i * banda + banda / 2 - ancho - 1;
          return (
            <g key={d.mes} class={`mes-g ${foco !== null && foco !== i ? 'tenue' : ''}`} tabIndex={0}
              aria-label={`${corto(d.mes)}: ingresos ${dinero(d.ingresos)}, gastos ${dinero(d.gastos)}`}
              onMouseEnter={() => setFoco(i)} onFocus={() => setFoco(i)} onClick={() => setFoco(i)}>
              <rect x={izq + i * banda} y={0} width={banda} height={H} fill="transparent" />
              <path class="s-ingresos" d={columna(x0, y(d.ingresos), base, ancho)} />
              <path class="s-gastos" d={columna(x0 + ancho + 2, y(d.gastos), base, ancho)} />
              <text x={izq + i * banda + banda / 2} y={H - 6} class="eje" text-anchor="middle">{corto(d.mes)}</text>
            </g>
          );
        })}
      </svg>
      </div>
    </figure>
  );
}
