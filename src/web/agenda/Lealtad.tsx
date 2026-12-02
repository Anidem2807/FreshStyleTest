import { Icono } from '../components/Icono';

export interface Lealtad { activa: boolean; meta: number; premio: string; sellos: number; premios: number }

/** Tarjeta de sellos: un sello por corte atendido. Al llenarla, el barbero canjea el premio. */
export function TarjetaLealtad({ l, onCanjear }: { l: Lealtad; onCanjear?: () => void }) {
  const listo = l.premios > 0;
  return (
    <div class="tarjeta-lealtad">
      <span class="titulo"><Icono n="regalo" /> {listo ? `¡Ganó ${l.premio.toLowerCase()}!` : `${l.sellos} de ${l.meta} para ${l.premio.toLowerCase()}`}</span>
      <div class="sellos" aria-hidden="true">
        {Array.from({ length: l.meta }, (_, i) => (
          <span key={i} class={`sello ${listo || i < l.sellos ? 'lleno' : ''}`}>{(listo || i < l.sellos) && <Icono n="tijeras" />}</span>
        ))}
      </div>
      {listo && onCanjear && <button type="button" class="btn filled tocable" onClick={onCanjear}>Canjear {l.premio.toLowerCase()}{l.premios > 1 ? ` (${l.premios})` : ''}</button>}
    </div>
  );
}

