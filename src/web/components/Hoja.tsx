import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Icono } from './Icono';

// Hoja inferior M3 sobre <dialog> modal nativo: foco, Esc, gesto de regreso y fondo inerte los da el navegador.
// Animación de salida con respaldo para navegadores sin transición de `overlay`/`display` (guía animate-to-from-top-layer).

let soportaDisplay: boolean | undefined;
function puedeTransicionarDisplay() {
  if (soportaDisplay !== undefined) return soportaDisplay;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) return (soportaDisplay = false);
  const p = document.createElement('div');
  p.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(p);
  getComputedStyle(p).display;
  p.style.display = 'none';
  soportaDisplay = getComputedStyle(p).display === 'block';
  p.remove();
  return soportaDisplay;
}
const soportaSalida = () => !!window.CSS?.supports?.('overlay', 'auto') && puedeTransicionarDisplay();

export async function cerrarConAnimacion(d: HTMLDialogElement) {
  if (!d.open) return;
  if (!soportaSalida()) {
    d.setAttribute('data-closing', '');
    const anims = d.getAnimations({ subtree: true });
    if (anims.length) await Promise.race([Promise.allSettled(anims.map((a) => a.finished)), new Promise((r) => setTimeout(r, 600))]);
    if (!d.hasAttribute('data-closing')) return;
    d.removeAttribute('data-closing');
  }
  d.close();
}

interface Props {
  abierta: boolean;
  onCerrar: () => void;
  titulo: string;
  children: ComponentChildren;
  pie?: ComponentChildren;
  clase?: 'hoja' | 'dialogo';
}

export function Hoja({ abierta, onCerrar, titulo, children, pie, clase = 'hoja' }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useRef(`h${Math.random().toString(36).slice(2, 8)}`).current;

  useEffect(() => {
    const d = ref.current!;
    if (abierta && !d.open) d.showModal();
    if (!abierta && d.open) cerrarConAnimacion(d);
  }, [abierta]);

  useEffect(() => {
    const d = ref.current!;
    const alCerrar = () => onCerrar();
    // Esc y gesto de regreso pasan por la misma salida animada.
    const alCancelar = (e: Event) => {
      e.preventDefault();
      cerrarConAnimacion(d);
    };
    // Tocar fuera cierra (closedby="any" donde exista; respaldo manual donde no).
    let fuera = false;
    const esFuera = (e: PointerEvent) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const down = (e: PointerEvent) => (fuera = esFuera(e));
    const up = (e: PointerEvent) => {
      if (fuera && esFuera(e)) cerrarConAnimacion(d);
    };
    d.addEventListener('close', alCerrar);
    d.addEventListener('cancel', alCancelar);
    d.addEventListener('pointerdown', down);
    d.addEventListener('pointerup', up);
    return () => {
      d.removeEventListener('close', alCerrar);
      d.removeEventListener('cancel', alCancelar);
      d.removeEventListener('pointerdown', down);
      d.removeEventListener('pointerup', up);
    };
  }, [onCerrar]);

  if (clase === 'dialogo')
    return (
      <dialog ref={ref} class="dialogo" aria-labelledby={id}>
        <h1 id={id}>{titulo}</h1>
        {abierta && children}
      </dialog>
    );

  return (
    <dialog ref={ref} class="hoja" aria-labelledby={id}>
      <span class="asa" aria-hidden="true" />
      <header>
        <h1 id={id}>{titulo}</h1>
        <button type="button" class="icon-btn tocable" aria-label="Cerrar" onClick={() => cerrarConAnimacion(ref.current!)}>
          <Icono n="x" />
        </button>
      </header>
      {abierta && <div class="cuerpo">{children}</div>}
      {abierta && pie && <div class="pie">{pie}</div>}
    </dialog>
  );
}

/** Confirmación M3 con la acción segura enfocada. Devuelve una promesa con la respuesta. */
export function Confirmar({ abierta, titulo, texto, si, no = 'No', peligro, onRespuesta }: {
  abierta: boolean; titulo: string; texto: string; si: string; no?: string; peligro?: boolean; onRespuesta: (ok: boolean) => void;
}) {
  const resp = useRef(false);
  return (
    <Hoja clase="dialogo" abierta={abierta} titulo={titulo} onCerrar={() => { onRespuesta(resp.current); resp.current = false; }}>
      <p>{texto}</p>
      <div class="acciones">
        <button type="button" class="btn tocable" autofocus onClick={(e) => cerrarConAnimacion((e.currentTarget as HTMLElement).closest('dialog')!)}>
          {no}
        </button>
        <button type="button" class={`btn tocable ${peligro ? 'error' : 'filled'}`} onClick={(e) => { resp.current = true; cerrarConAnimacion((e.currentTarget as HTMLElement).closest('dialog')!); }}>
          {si}
        </button>
      </div>
    </Hoja>
  );
}
