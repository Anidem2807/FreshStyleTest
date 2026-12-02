import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Icono } from './Icono';
import { Marca, type Variante } from './Marca';

/** Barra superior M3 (small). Se eleva de tono al desplazar. */
export function Barra({ titulo, atras, onAtras, marca, children }: { titulo: string; atras?: string; onAtras?: () => void; marca?: Variante; children?: ComponentChildren }) {
  const elevada = useDesplazado();
  return (
    <header class={`app-bar ${elevada ? 'elevada' : ''}`}>
      {onAtras ? (
        <button type="button" class="icon-btn tocable" onClick={onAtras} aria-label="Regresar">
          <Icono n="atras" />
        </button>
      ) : atras ? (
        <a class="icon-btn tocable" href={atras} aria-label="Regresar">
          <Icono n="atras" />
        </a>
      ) : (
        <span style="width:4px" />
      )}
      {marca ? <h1 tabIndex={-1} class="con-marca"><span class="sr">{titulo}</span><Marca v={marca} tam="chica" giro={false} /></h1> : <h1 tabIndex={-1}>{titulo}</h1>}
      {children}
    </header>
  );
}

export function useDesplazado(umbral = 4) {
  const [v, setV] = useState(false);
  useEffect(() => {
    const f = () => setV(scrollY > umbral);
    f();
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, []);
  return v;
}

export const Cargando = () => (
  <div class="cargando" role="status" aria-label="Cargando">
    <div class="progreso" />
  </div>
);
