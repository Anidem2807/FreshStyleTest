import { useEffect, useRef, useState } from 'preact/hooks';
import { configPublica } from '../api';

// Cloudflare Turnstile. Casi siempre es invisible ("interaction-only"): solo aparece una casilla si
// Cloudflare duda. Sin llave configurada en el Worker no se muestra ni se carga nada.

interface Turnstile {
  render(el: HTMLElement, op: Record<string, unknown>): string;
  getResponse(id: string): string | undefined;
  reset(id: string): void;
  remove(id: string): void;
}
declare global { interface Window { turnstile?: Turnstile } }

let script: Promise<Turnstile> | null = null;
function cargarTurnstile(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? ok(window.turnstile) : mal(new Error('sin turnstile')));
    s.onerror = () => { script = null; mal(new Error('No cargó la verificación')); };
    document.head.append(s);
  });
  return script;
}

/** El widget que está en pantalla (solo hay un formulario público a la vez). */
let actual: { ts: Turnstile; id: string; esperando: ((t: string) => void)[] } | null = null;
let activo = false; // hay llave: el servidor va a pedir el token

/**
 * Token para mandar en la cabecera X-Captcha. Vacío si no hay captcha configurado.
 * Si el widget aún no termina (o está pidiendo que toquen la casilla), espera hasta 15 s.
 */
export async function tokenCaptcha(): Promise<string> {
  if (!activo || !actual) return '';
  const ya = actual.ts.getResponse(actual.id);
  if (ya) return ya;
  const w = actual;
  return new Promise<string>((ok) => {
    const t = setTimeout(() => ok(''), 15000);
    w.esperando.push((tk) => { clearTimeout(t); ok(tk); });
  });
}

/** Los tokens son de un solo uso: pide uno nuevo después de cada envío. */
export function reiniciarCaptcha() {
  if (actual) actual.ts.reset(actual.id);
}

/** Cabeceras para fetch/api con el token, o ninguna si no hay captcha. */
export async function cabeceraCaptcha(): Promise<Record<string, string>> {
  const t = await tokenCaptcha();
  return t ? { 'X-Captcha': t } : {};
}

/** Coloca el widget. `para` elige la llave: formularios públicos (Worker) o acceso del equipo (Supabase). */
export function Captcha({ para = 'publico' }: { para?: 'publico' | 'entrar' }) {
  const caja = useRef<HTMLDivElement>(null);
  const [falla, setFalla] = useState(false);
  const [visible, setVisible] = useState(false); // solo cuando Cloudflare pide tocar la casilla

  useEffect(() => {
    let id: string | null = null;
    let ts: Turnstile | null = null;
    let vivo = true;
    configPublica()
      .then(async (cfg) => {
        const llave = para === 'entrar' ? cfg.captchaEntrar : cfg.captchaSitio;
        if (!llave || !vivo) return;
        activo = true;
        ts = await cargarTurnstile();
        if (!vivo || !caja.current) return;
        const w = { ts, id: '', esperando: [] as ((t: string) => void)[] };
        id = ts.render(caja.current, {
          sitekey: llave,
          appearance: 'interaction-only',
          theme: ({ oscuro: 'dark', claro: 'light' } as Record<string, string>)[document.documentElement.dataset.tema ?? ''] ?? 'auto',
          language: 'es',
          size: 'flexible',
          callback: (tk: string) => { setFalla(false); w.esperando.splice(0).forEach((f) => f(tk)); },
          'error-callback': () => { setFalla(true); },
          'before-interactive-callback': () => setVisible(true),
          'after-interactive-callback': () => setVisible(false),
        });
        w.id = id;
        actual = w;
      })
      .catch(() => { if (vivo && activo) setFalla(true); });
    return () => {
      vivo = false;
      if (ts && id) { try { ts.remove(id); } catch { /* ya no está */ } }
      if (actual?.id === id) actual = null;
    };
  }, [para]);

  return (
    <>
      <div ref={caja} class={visible ? 'captcha visible' : 'captcha'} />
      {falla && <small class="ayuda" role="status">No se pudo cargar la verificación anti-robots. Revisa tu conexión o desactiva el bloqueador de anuncios para esta página.</small>}
    </>
  );
}
