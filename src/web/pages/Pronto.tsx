import { Barra } from '../components/Barra';

export function Pronto({ titulo, fase, atras = '/', conNav = false }: { titulo: string; fase: string; atras?: string; conNav?: boolean }) {
  return (
    <main class={`pantalla ${conNav ? '' : 'sin-nav'}`}>
      <Barra titulo={titulo} atras={conNav ? undefined : atras} />
      <div class="contenido entra">
        <div class="card vacio">
          <p class="title-m" style="margin:0 0 4px;color:var(--on-surface)">Muy pronto</p>
          <p class="muted" style="margin:0">Esta sección llega en la {fase}.</p>
        </div>
      </div>
    </main>
  );
}
