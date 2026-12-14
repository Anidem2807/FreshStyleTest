import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { Dialogo, Icono } from './ui';

type EventoInstalar = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

/** Aviso del navegador para instalar (Chrome y Edge en Android y escritorio). Se guarda en cuanto llega. */
const aviso = signal<EventoInstalar | null>(null);
const instalada = signal(false);

export function prepararInstalacion() {
  instalada.value = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); aviso.value = e as EventoInstalar; });
  addEventListener('appinstalled', () => { aviso.value = null; instalada.value = true; });
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}

const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** ¿Tiene sentido ofrecerla? Ya instalada, no; en iPhone siempre (se agrega a mano); en el resto, si el navegador lo permite. */
export function puedeInstalar() {
  return !instalada.value && (!!aviso.value || esIOS());
}

/** Botón que instala la app o, en iPhone, explica cómo agregarla a la pantalla de inicio. */
export function BotonInstalar({ clase = 'boton tonal' }: { clase?: string }) {
  const [ayuda, setAyuda] = useState(false);
  if (!puedeInstalar()) return null;
  const instalar = async () => {
    const ev = aviso.value;
    if (!ev) return setAyuda(true);
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === 'accepted') aviso.value = null;
  };
  return (
    <>
      <button type="button" class={clase} onClick={instalar}><Icono n="install_mobile" /> Instalar la app</button>
      <Dialogo abierto={ayuda} titulo="Agrega Soft Service a tu inicio" alCerrar={() => setAyuda(false)}>
          <ol class="columna" style={{ paddingInlineStart: '1.2em', margin: 0 }}>
            <li>Abre esta página en <b>Safari</b>.</li>
            <li>Toca <b>Compartir</b> <Icono n="ios_share" /> en la barra de abajo.</li>
            <li>Elige <b>Agregar a inicio</b> y luego <b>Agregar</b>.</li>
          </ol>
          <p class="tenue chico">Se abrirá como app, a pantalla completa y con su propio ícono.</p>
      </Dialogo>
    </>
  );
}

/** Tarjeta discreta en Inicio. Se puede ocultar y no vuelve a salir en ese dispositivo. */
export function TarjetaInstalar() {
  const [oculta, setOculta] = useState(() => localStorage.getItem('instalar-oculto') === '1');
  if (oculta || !puedeInstalar()) return null;
  return (
    <div class="tarjeta fila entre" style={{ alignItems: 'center' }}>
      <div class="fila" style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
        <Icono n="install_mobile" />
        <span>Tenla a un toque: instala Soft Service en tu celular o computadora.</span>
      </div>
      <div class="fila">
        <BotonInstalar />
        <button type="button" class="boton texto" onClick={() => { localStorage.setItem('instalar-oculto', '1'); setOculta(true); }}>Ahora no</button>
      </div>
    </div>
  );
}
