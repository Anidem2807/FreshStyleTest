import { useEffect, useRef, useState } from 'preact/hooks';
import { ErrorApi, configPublica } from '../api';

// Cloudflare Turnstile. Casi siempre es invisible ("interaction-only"): solo aparece una casilla si
// Cloudflare duda. Sin llave configurada en el Worker no se muestra ni se carga nada.
//
// El widget se resuelve en cuanto aparece el formulario, para que al tocar "Reservar" ya haya token.
// Un token dura 5 minutos y sirve una sola vez, así que al enviar se revisa que esté fresco y sin usar;
// si no, se pide otro en ese momento. Si el servidor lo rechaza, se pide otro y se reintenta solo una vez.

interface Turnstile {
  render(el: HTMLElement, op: Record<string, unknown>): string;
  getResponse(id: string): string | undefined;
  isExpired(id: string): boolean;
  reset(id: string): void;
  remove(id: string): void;
}
declare global { interface Window { turnstile?: Turnstile } }

const ESPERA_MS = 30_000; // celulares con mala señal pueden tardar en resolver el reto
const VIDA_MS = 270_000; // Turnstile caduca a los 300 s; se trata como vencido un poco antes

export const MENSAJE_CAPTCHA = 'La verificación anti-robots tardó demasiado. Tus datos siguen aquí: toca el botón otra vez.';

let script: Promise<Turnstile> | null = null;
function cargarTurnstile(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? ok(window.turnstile) : mal(new Error('sin turnstile')));
    s.onerror = () => { script = null; s.remove(); mal(new Error('No cargó la verificación')); };
    document.head.append(s);
  });
  return script;
}

interface Widget {
  ts: Turnstile;
  id: string;
  token: string; // último token sin usar
  desde: number; // cuándo llegó
  esperando: ((t: string) => void)[];
}

/** El widget que está en pantalla (solo hay un formulario público a la vez). */
let actual: Widget | null = null;
let activo = false; // hay llave: el servidor va a pedir el token
let listo: Promise<void> | null = null; // se resuelve cuando el widget ya está montado

function nuevoReto(w: Widget) {
  w.token = '';
  try { w.ts.reset(w.id); } catch { /* el widget ya no está */ }
}

/**
 * Token para mandar al servidor. Vacío si no hay captcha configurado.
 * Lo marca como usado: el siguiente envío pide uno nuevo.
 */
export async function tokenCaptcha(espera = ESPERA_MS): Promise<string> {
  if (!activo) return '';
  if (listo) await Promise.race([listo, new Promise((r) => setTimeout(r, espera))]);
  const w = actual;
  if (!w) return '';
  const fresco = w.token && Date.now() - w.desde < VIDA_MS && !w.ts.isExpired(w.id);
  if (!fresco && w.token) nuevoReto(w); // vencido: pide otro ya (si aún se está resolviendo, solo espera)
  const tk = fresco ? w.token : await new Promise<string>((ok) => {
    const t = setTimeout(() => { w.esperando = w.esperando.filter((f) => f !== listo1); ok(''); }, espera);
    const listo1 = (x: string) => { clearTimeout(t); ok(x); };
    w.esperando.push(listo1);
  });
  // Un solo uso: queda gastado y se pide el siguiente en segundo plano.
  if (tk && actual === w) { w.token = ''; setTimeout(() => actual === w && nuevoReto(w), 0); }
  return tk;
}

/**
 * Hace un envío protegido. Manda el token en X-Captcha; si el servidor dice que el captcha falló
 * (venció, ya se usó o tardó), pide otro y reintenta una vez sin que la persona haga nada.
 */
export async function conCaptcha<T>(enviar: (cabeceras: Record<string, string>) => Promise<T>): Promise<T> {
  for (let intento = 0; ; intento++) {
    const t = await tokenCaptcha();
    if (activo && !t) throw new ErrorApi(MENSAJE_CAPTCHA, 0, { captcha: true });
    try {
      return await enviar(t ? { 'X-Captcha': t } : {});
    } catch (e) {
      const rechazo = e instanceof ErrorApi && e.status === 403 && e.datos?.captcha;
      if (!rechazo || intento >= 1) throw e;
    }
  }
}

/** Coloca el widget. `para` elige la llave: formularios públicos (Worker) o acceso del equipo (Supabase). */
export function Captcha({ para = 'publico' }: { para?: 'publico' | 'entrar' }) {
  const caja = useRef<HTMLDivElement>(null);
  const [falla, setFalla] = useState(false);
  const [visible, setVisible] = useState(false); // solo cuando Cloudflare pide tocar la casilla

  useEffect(() => {
    let w: Widget | null = null;
    let vivo = true;
    let avisar: () => void = () => {};
    listo = new Promise<void>((r) => { avisar = r; });
    configPublica()
      .then(async (cfg) => {
        const llave = para === 'entrar' ? cfg.captchaEntrar : cfg.captchaSitio;
        if (!llave || !vivo) { if (!llave) activo = false; return; }
        activo = true;
        const ts = await cargarTurnstile();
        if (!vivo || !caja.current) return;
        const nuevo: Widget = { ts, id: '', token: '', desde: 0, esperando: [] };
        nuevo.id = ts.render(caja.current, {
          sitekey: llave,
          appearance: 'interaction-only',
          theme: ({ oscuro: 'dark', claro: 'light' } as Record<string, string>)[document.documentElement.dataset.tema ?? ''] ?? 'auto',
          language: 'es',
          size: 'flexible',
          'refresh-expired': 'auto',
          'refresh-timeout': 'auto',
          retry: 'auto',
          'retry-interval': 3000,
          callback: (tk: string) => {
            setFalla(false);
            nuevo.token = tk;
            nuevo.desde = Date.now();
            nuevo.esperando.splice(0).forEach((f) => f(tk));
          },
          'expired-callback': () => { nuevo.token = ''; },
          'timeout-callback': () => { nuevo.token = ''; },
          // Devolver true evita que Turnstile lance el error a la consola; igual reintenta solo (retry: auto).
          'error-callback': () => { nuevo.token = ''; setFalla(true); return true; },
          'before-interactive-callback': () => setVisible(true),
          'after-interactive-callback': () => setVisible(false),
        });
        w = nuevo;
        actual = nuevo;
      })
      .catch(() => { if (vivo && activo) setFalla(true); })
      .finally(avisar);
    return () => {
      vivo = false;
      avisar();
      if (w) {
        w.esperando.splice(0).forEach((f) => f(''));
        try { w.ts.remove(w.id); } catch { /* ya no está */ }
        if (actual === w) actual = null;
      }
    };
  }, [para]);

  return (
    <>
      <div ref={caja} class={visible ? 'captcha visible' : 'captcha'} />
      {falla && <small class="ayuda" role="status">La verificación anti-robots está tardando. Si no avanza, revisa tu señal o desactiva el bloqueador de anuncios para esta página.</small>}
    </>
  );
}
