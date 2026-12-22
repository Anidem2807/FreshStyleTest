import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';

// Deslizar a los lados con el dedo para pasar al anterior o al siguiente (día, semana, mes).
// El navegador se queda con el movimiento vertical (touch-action: pan-y en .deslizable) y aquí solo llega el horizontal.
// Es un atajo: todo lo que hace también se puede con botones.

/** Franja pegada a la orilla que se deja libre: ahí viven los gestos de regresar de iPhone y Android. */
const ORILLA = 24;
const INICIO = 10;
/** Ancho del desvanecido de la tira (--fade-size). */
const BORDE = 48;

/** ¿Alcanza el gesto? Cuenta la distancia (un cuarto del ancho) o un movimiento corto pero rápido. */
export function alcanza(distancia: number, ms: number, tamano: number) {
  return distancia >= Math.min(tamano / 4, 120) || (distancia >= 30 && distancia / Math.max(ms, 1) >= 0.5);
}

const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** La tira de días sigue al día elegido cuando queda fuera de la vista o bajo el borde desvanecido (se ve también el día anterior). */
export function useSeguirDia(ref: RefObject<HTMLElement>, cambios: unknown[]) {
  useEffect(() => {
    const t = ref.current;
    const el = t?.querySelector<HTMLElement>('.dia:has(input:checked)');
    if (!t || !el || !t.clientWidth) return;
    const caja = t.getBoundingClientRect();
    const d = el.getBoundingClientRect();
    if (d.left >= caja.left + BORDE && d.right <= caja.right - BORDE) return;
    t.scrollTo({ left: t.scrollLeft + d.left - caja.left - d.width - 24, behavior: sinMovimiento() ? 'instant' : 'smooth' });
  }, cambios);
}

/** Sin `anterior` o `siguiente` no hay a dónde ir: el contenido cede un poco y regresa. */
export function useDeslizar(ref: RefObject<HTMLElement>, acciones: { anterior?: () => void; siguiente?: () => void }) {
  const actual = useRef(acciones);
  actual.current = acciones;

  useEffect(() => {
    const el = ref.current!;
    let g: { id: number; x: number; y: number; t: number; dx: number; firme: boolean } | null = null;
    let saliendo = false;
    let ultimoArrastre = -Infinity;
    let vivo = true;
    const destino = (dx: number) => (dx > 0 ? actual.current.anterior : actual.current.siguiente);
    const mover = (de: string, a: string, duration: number, easing: string) =>
      el.animate([{ translate: de }, { translate: a }], { duration: sinMovimiento() ? 0 : duration, easing });
    const regresar = () => {
      const de = el.style.translate;
      el.style.translate = '';
      if (de) mover(de, '0', 200, 'ease-out');
    };

    const abajo = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || saliendo) return;
      if (!e.isPrimary) { // segundo dedo: es un zoom, no un cambio de día
        if (g) { g = null; regresar(); }
        return;
      }
      if (e.clientX < ORILLA || e.clientX > innerWidth - ORILLA) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, dx: 0, firme: false };
    };
    const mueve = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      g.dx = e.clientX - g.x;
      if (!g.firme) {
        const dy = Math.abs(e.clientY - g.y);
        if (Math.abs(g.dx) < INICIO && dy < INICIO) return;
        if (Math.abs(g.dx) < dy * 1.5) { g = null; return; }
        g.firme = true;
        el.setPointerCapture(g.id);
      }
      if (!sinMovimiento()) el.style.translate = `${destino(g.dx) ? g.dx : g.dx / 5}px`;
    };
    const arriba = async (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      const { dx, t, firme } = g;
      g = null;
      if (!firme) return;
      ultimoArrastre = e.timeStamp;
      const ir = destino(dx);
      if (!ir || !alcanza(Math.abs(dx), e.timeStamp - t, el.clientWidth)) return regresar();
      const lado = Math.sign(dx);
      saliendo = true;
      const sale = mover(el.style.translate || '0', `${lado * 100}%`, 130, 'ease-in');
      el.style.translate = `${lado * 100}%`;
      await sale.finished.catch(() => {});
      saliendo = false;
      el.style.translate = '';
      if (!vivo) return;
      ir();
      // Si estaba a media lista, lo nuevo se lee desde arriba.
      if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start', behavior: 'instant' });
      mover(`${lado * -40}%`, '0', 220, 'cubic-bezier(0.05, 0.7, 0.1, 1)');
    };
    const cancela = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      g = null;
      regresar();
    };
    // Al soltar encima de una cita no se abre: el dedo venía deslizando.
    const clic = (e: MouseEvent) => {
      if (e.timeStamp - ultimoArrastre < 350) { e.preventDefault(); e.stopPropagation(); }
    };

    el.addEventListener('pointerdown', abajo);
    el.addEventListener('pointermove', mueve);
    el.addEventListener('pointerup', arriba);
    el.addEventListener('pointercancel', cancela);
    el.addEventListener('click', clic, true);
    return () => {
      vivo = false;
      el.removeEventListener('pointerdown', abajo);
      el.removeEventListener('pointermove', mueve);
      el.removeEventListener('pointerup', arriba);
      el.removeEventListener('pointercancel', cancela);
      el.removeEventListener('click', clic, true);
    };
  }, []);
}
