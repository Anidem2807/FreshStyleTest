import { useEffect, useRef, useState } from 'preact/hooks';
import { cargarMetodos, entrarConGoogle, entrarConPasskey, metodos, prepararBotonGoogle, soportaPasskey } from '../api';
import { Icono, avisar } from './ui';

const G = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);

/**
 * Botón de Google. Con GOOGLE_CLIENT_ID usa el botón oficial en la página (Google muestra nuestro dominio);
 * sin él, o si no carga, usa el flujo de redirección de Supabase.
 */
export function BotonGoogle({ destino, alEntrar, texto = 'continue_with' }: { destino?: string; alEntrar?: () => void; texto?: 'continue_with' | 'signup_with' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [oficial, setOficial] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    prepararBotonGoogle(ref.current!, () => (alEntrar ? alEntrar() : location.assign(destino ?? '/entrar?oauth=1')), avisar, texto)
      .then(setOficial)
      .catch(() => setOficial(false));
  }, []);
  const redirigir = async () => {
    setOcupado(true);
    try { await entrarConGoogle(destino); } catch (e) { avisar((e as Error).message); setOcupado(false); }
  };
  return (
    <>
      <div ref={ref} class="google-oficial" hidden={!oficial} />
      {oficial === false && <button type="button" class="boton contorno grande" disabled={ocupado} onClick={redirigir}><G /> Continuar con Google</button>}
    </>
  );
}

/** Botones de Google y huella / Face ID. `alEntrar` corre tras entrar con llave de acceso (Google redirige). */
export function AccesoRapido({ destinoGoogle, alEntrar, sinPasskey }: { destinoGoogle?: string; alEntrar?: () => void; sinPasskey?: boolean }) {
  const [ocupado, setOcupado] = useState(false);
  useEffect(cargarMetodos, []);
  const conGoogle = metodos.value.google;
  const conPasskey = !sinPasskey && metodos.value.passkey && soportaPasskey();
  const passkey = async () => {
    setOcupado(true);
    try {
      await entrarConPasskey();
      alEntrar?.();
    } catch (e) {
      if ((e as Error).message !== 'Cancelado') avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  if (!conGoogle && !conPasskey) return null;
  return (
    <div class="columna">
      {conGoogle && <BotonGoogle destino={destinoGoogle} />}
      {conPasskey && <button type="button" class="boton contorno grande" disabled={ocupado} onClick={passkey}><Icono n="fingerprint" /> Entrar con huella o Face ID</button>}
      <div class="separador"><span>o con tu correo</span></div>
    </div>
  );
}
