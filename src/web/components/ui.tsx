import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { renderSVG } from 'uqr';

export const Icono = ({ n, lleno, etiqueta }: { n: string; lleno?: boolean; etiqueta?: string }) => (
  <span class={`icono${lleno ? ' lleno' : ''}`} aria-hidden={etiqueta ? undefined : 'true'} aria-label={etiqueta} role={etiqueta ? 'img' : undefined}>
    {n}
  </span>
);

export const Cargando = ({ texto = 'Cargando…' }: { texto?: string }) => (
  <div class="cargando" role="status">
    {texto}
  </div>
);

const mensaje = signal<{ texto: string; accion?: { texto: string; fn: () => void } } | null>(null);
let t: ReturnType<typeof setTimeout>;
/** Mensaje breve abajo. Con `accion` (p. ej. Deshacer) se queda 5 s. */
export function avisar(texto: string, accion?: { texto: string; fn: () => void }) {
  mensaje.value = { texto, accion };
  clearTimeout(t);
  t = setTimeout(() => (mensaje.value = null), accion ? 5000 : 3200);
}
export const Toast = () =>
  mensaje.value ? (
    <div class="toast" role="status" aria-live="polite">
      <span>{mensaje.value.texto}</span>
      {mensaje.value.accion && (
        <button type="button" class="toast-accion" onClick={() => { const a = mensaje.value?.accion; mensaje.value = null; a?.fn(); }}>{mensaje.value.accion.texto}</button>
      )}
    </div>
  ) : null;

/** Diálogo modal nativo: Esc y el gesto de atrás lo cierran; clic fuera también (closedby="any"). */
export function Dialogo({ abierto, alCerrar, titulo, children }: { abierto: boolean; alCerrar: () => void; titulo: string; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (abierto && !d.open) d.showModal();
    if (!abierto && d.open) d.close();
  }, [abierto]);
  useEffect(() => {
    const d = ref.current!;
    // Respaldo de closedby="any" donde no existe: clic en el fondo cierra.
    const fuera = (e: MouseEvent) => {
      if (!('closedBy' in d) && e.target === d) d.close();
    };
    d.addEventListener('click', fuera);
    return () => d.removeEventListener('click', fuera);
  }, []);
  return (
    <dialog ref={ref} onClose={alCerrar} aria-labelledby="dlg-titulo" {...{ closedby: 'any' }}>
      {abierto && (
        <div class="dialogo-cuerpo">
          <div class="fila entre">
            <h2 id="dlg-titulo" style={{ margin: 0 }}>{titulo}</h2>
            <button class="boton-icono" type="button" onClick={() => ref.current?.close()} aria-label="Cerrar">
              <Icono n="close" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export const Logo = ({ src, nombre, clase }: { src: string | null | undefined; nombre: string; clase?: string }) =>
  src ? <img class={clase ?? 'logo-redondo'} src={src} alt={`Logo de ${nombre}`} /> : <span class={clase ? `logo-letra ${clase}` : 'logo-letra'} aria-hidden="true">{nombre.trim().charAt(0).toUpperCase()}</span>;

export const Qr = ({ texto }: { texto: string }) => <div class="qr" dangerouslySetInnerHTML={{ __html: renderSVG(texto, { border: 1 }) }} />;

export const MarcaSoft = () => (
  <a href="/" class="marca">
    <span class="logo-letra" aria-hidden="true" style={{ borderRadius: 12 }}>S</span>
    Soft Service
  </a>
);

export async function compartir(url: string, titulo: string, texto?: string) {
  if (navigator.share) {
    try {
      await navigator.share(texto ? { url, title: titulo, text: texto } : { url, title: titulo });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  await navigator.clipboard?.writeText(texto ? `${texto}\n${url}` : url);
  avisar(texto ? 'Copiado' : 'Enlace copiado');
}

/** Enlace de un toque para entrar con un acceso recién creado. Los datos van después de #, así que nunca llegan al servidor. */
export function enlaceAcceso(correo: string, password: string) {
  const datos = btoa(unescape(encodeURIComponent(JSON.stringify({ c: correo, p: password })))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${location.origin}/entrar#acceso=${datos}`;
}

export function leerEnlaceAcceso(): { c: string; p: string } | null {
  const m = location.hash.match(/acceso=([\w-]+)/);
  if (!m) return null;
  try {
    const v = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
    return typeof v?.c === 'string' && typeof v?.p === 'string' ? v : null;
  } catch {
    return null;
  }
}

export const Interruptor = ({ checked, onChange, etiqueta }: { checked: boolean; onChange: (v: boolean) => void; etiqueta: string }) => (
  <input type="checkbox" role="switch" class="interruptor" checked={checked} aria-label={etiqueta} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
);
