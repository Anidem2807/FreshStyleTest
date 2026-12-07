// Identidad: tres marcas con la misma línea visual que el letrero original de FreshStyle
// (letra gótica moderna, flores de lis a los lados y fondo de brasa).
//   Somos Style → la plataforma (paraguas) · FreshStyle → perfumería · RenewStyle → barbería
import type { ComponentChildren } from 'preact';

export type Variante = 'somos' | 'fresh' | 'renew';

export const MARCAS: Record<Variante, { nombre: string; giro: string }> = {
  somos: { nombre: 'somos style', giro: 'barbería · perfumería' },
  fresh: { nombre: 'fresh style', giro: 'perfumería' },
  renew: { nombre: 'renew style', giro: 'barbería' },
};

/** Flor de lis propia (24×24), hereda el color del texto. */
export const LIS =
  'M12 1.5c1.9 2.3 2.8 4.6 2.4 6.9-.3 1.9-1.3 3.4-2.4 4.7-1.1-1.3-2.1-2.8-2.4-4.7C9.2 6.1 10.1 3.8 12 1.5Z' +
  'M10.7 14.3C9.3 11.6 7.3 10 5.2 10.2 3.1 10.4 1.8 12.1 2 14c.2 1.7 1.7 2.8 3.2 2.4-1-.6-1.5-1.6-1.1-2.6.5-1.1 1.9-1.4 3.2-.8 1.2.6 2 1.6 2.4 2.5Z' +
  'M13.3 14.3c1.4-2.7 3.4-4.3 5.5-4.1 2.1.2 3.4 1.9 3.2 3.8-.2 1.7-1.7 2.8-3.2 2.4 1-.6 1.5-1.6 1.1-2.6-.5-1.1-1.9-1.4-3.2-.8-1.2.6-2 1.6-2.4 2.5Z' +
  'M7.4 14.6h9.2a.95.95 0 0 1 0 1.9H7.4a.95.95 0 0 1 0-1.9Z' +
  'M12 17c-.8 1.8-2 3-3.6 3.6 1.5.3 2.7.9 3.6 1.9.9-1 2.1-1.6 3.6-1.9-1.6-.6-2.8-1.8-3.6-3.6Z';

export const Lis = ({ class: cls = '' }: { class?: string }) => (
  <svg class={`lis ${cls}`} viewBox="0 0 24 24" aria-hidden="true"><path d={LIS} /></svg>
);

/** Logotipo: flor de lis · nombre gótico · flor de lis, con el giro abajo. */
export function Marca({ v, tam = 'mediana', giro = true }: { v: Variante; tam?: 'chica' | 'mediana' | 'grande'; giro?: boolean }) {
  const m = MARCAS[v];
  return (
    <span class={`logo v-${v} ${tam}`} role="img" aria-label={`${m.nombre.replace(' ', '')} ${m.giro}`}>
      <Lis />
      <span class="letrero">
        <b>{m.nombre}</b>
        {giro && <small>{m.giro}</small>}
      </span>
      <Lis class="espejo" />
    </span>
  );
}

// Chispas que suben: posición, retraso, duración y tamaño (fijas para que no cambien en cada render).
const CHISPAS: [number, number, number, number][] = [
  [6, 0, 5.5, 2], [14, 2.1, 6.5, 1.5], [22, 1.2, 4.8, 2.5], [31, 3.4, 6, 1.5], [39, 0.6, 5.2, 2], [47, 2.7, 7, 1.5],
  [55, 1.5, 5, 2.5], [63, 4, 6.2, 1.5], [71, 0.3, 5.6, 2], [79, 2.4, 6.8, 1.5], [87, 1, 5.3, 2.5], [94, 3.1, 6, 1.5],
];

/** Letrero grande sobre brasa, como el original. Siempre oscuro, en claro y en oscuro. */
export const Banda = ({ v, children }: { v: Variante; children?: ComponentChildren }) => (
  <div class={`banda-marca v-${v}`}>
    <span class="chispas" aria-hidden="true">
      {CHISPAS.map(([x, d, t, s], i) => <i key={i} style={`--x:${x}%;--d:${d}s;--t:${t}s;--s:${s}px`} />)}
    </span>
    <Marca v={v} tam="grande" />
    {children}
  </div>
);

/** Adorno separador: línea · flor de lis · línea. */
export const Adorno = () => (
  <div class="adorno" aria-hidden="true"><span /><Lis /><span /></div>
);
