import { Icono } from './Icono';

export function Barra({ titulo, atras, children }: { titulo: string; atras?: string; children?: preact.ComponentChildren }) {
  return (
    <header class="barra">
      {atras && (
        <a class="btn-icono" href={atras} aria-label="Regresar">
          <Icono n="atras" />
        </a>
      )}
      <h1>{titulo}</h1>
      {children}
    </header>
  );
}

export const Cargando = () => (
  <div class="cargando" aria-label="Cargando">
    <div class="girar" />
  </div>
);
