import { Barra } from '../components/Barra';

export function Pronto({ titulo, fase, atras = '/' }: { titulo: string; fase: string; atras?: string }) {
  return (
    <main class="pagina">
      <Barra titulo={titulo} atras={atras} />
      <div class="tarjeta vacio">
        <p style="font-size:18px;color:var(--text);margin:0 0 6px">Muy pronto</p>
        <p class="sub">Esta sección llega en la {fase}.</p>
      </div>
    </main>
  );
}
