import { Barra } from '../components/Barra';

export function Pronto({ titulo, aviso, texto, atras = '/', conNav = false }: { titulo: string; aviso: string; texto: string; atras?: string; conNav?: boolean }) {
  return (
    <main class={`pantalla ${conNav ? '' : 'sin-nav'}`}>
      <Barra titulo={titulo} atras={conNav ? undefined : atras} />
      <div class="contenido entra">
        <div class="card vacio">
          <p class="title-m" style="margin:0 0 4px;color:var(--on-surface)">{aviso}</p>
          <p class="muted" style="margin:0">{texto}</p>
        </div>
      </div>
    </main>
  );
}
