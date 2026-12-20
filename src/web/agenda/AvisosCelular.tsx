import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';

// Avisos al celular de cada cita nueva (Web Push). El aviso lo manda el servidor aunque la app esté cerrada.
// En iPhone solo funciona con Somos Style agregada a la pantalla de inicio (iOS 16.4 o más nuevo).

export type EstadoAvisos = 'activo' | 'inactivo' | 'bloqueado' | 'instalar' | 'viejo' | 'no';

const esIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Versión de iOS (16.4 → 16.4), o null si no es iPhone/iPad o no se sabe. */
const versionIos = () => { const m = navigator.userAgent.match(/OS (\d+)_(\d+)/); return esIphone() && m ? Number(m[1]) + Number(m[2]) / 10 : null; };
const instalada = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const soporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registro() {
  const r = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  return r;
}

async function suscripcionActual() {
  if (!soporta()) return null;
  const r = await navigator.serviceWorker.getRegistration();
  return (await r?.pushManager.getSubscription()) ?? null;
}

export async function estadoAvisos(): Promise<EstadoAvisos> {
  if (!soporta()) {
    const v = versionIos();
    if (v !== null && v < 16.4) return 'viejo';
    return esIphone() && !instalada() ? 'instalar' : 'no';
  }
  if (Notification.permission === 'denied') return 'bloqueado';
  const s = await suscripcionActual();
  if (!s || Notification.permission !== 'granted') return 'inactivo';
  const r = await api<{ activa: boolean }>(`/api/avisos/suscripcion?endpoint=${encodeURIComponent(s.endpoint)}`).catch(() => ({ activa: true }));
  return r.activa ? 'activo' : 'inactivo';
}

const aBytes = (b64: string) => {
  const t = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(t, (c) => c.charCodeAt(0));
};

async function activar(todas: boolean) {
  // Se pide el permiso primero, mientras el toque del botón sigue "fresco" (Safari lo exige).
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw new Error(permiso === 'denied' ? 'Bloqueaste los avisos. Actívalos en los ajustes del celular.' : (esIphone() ? 'El iPhone no mostró el permiso. Abre Somos Style desde su ícono en la pantalla de inicio y vuelve a intentar.' : 'Necesitamos tu permiso para mandarte avisos.'));
  const [{ llave }, r] = await Promise.all([api<{ llave: string }>('/api/avisos/llave'), registro()]);
  const opciones = { userVisibleOnly: true, applicationServerKey: aBytes(llave) };
  let s: PushSubscription;
  try {
    s = await r.pushManager.subscribe(opciones);
  } catch {
    // Había una suscripción vieja con otra llave: se quita y se vuelve a crear.
    await (await r.pushManager.getSubscription())?.unsubscribe();
    s = await r.pushManager.subscribe(opciones);
  }
  await api('/api/avisos/suscripcion', { method: 'POST', json: { ...s.toJSON(), todas } });
}

async function desactivar() {
  const s = await suscripcionActual();
  if (!s) return;
  await api('/api/avisos/suscripcion', { method: 'DELETE', json: { endpoint: s.endpoint } }).catch(() => {});
  await s.unsubscribe();
}

/** Contenido de la hoja "Avisos de citas nuevas". */
export function AvisosCelular({ esAdmin, onCambio }: { esAdmin: boolean; onCambio?: (e: EstadoAvisos) => void }) {
  const [estado, setEstado] = useState<EstadoAvisos | null>(null);
  const [todas, setTodas] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const leer = async () => {
    const e = await estadoAvisos();
    setEstado(e);
    onCambio?.(e);
    if (e === 'activo') {
      const s = await suscripcionActual();
      if (s) api<{ todas: boolean }>(`/api/avisos/suscripcion?endpoint=${encodeURIComponent(s.endpoint)}`).then((r) => setTodas(r.todas)).catch(() => {});
    }
  };
  useEffect(() => { leer(); }, []);

  async function hacer(f: () => Promise<unknown>, ok?: string) {
    setOcupado(true);
    try {
      await f();
      if (ok) toast(ok);
    } catch (err) {
      toast((err as Error).message || 'No se pudo. Intenta de nuevo.');
    } finally {
      setOcupado(false);
      leer();
    }
  }

  if (!estado) return <div class="esqueleto" style="min-height:120px" />;

  return (
    <div class="form avisos-celular">
      <p class="muted" style="margin:0">Te llega un aviso en este celular cada que alguien reserva, aunque tengas la app cerrada. Al tocarlo se abre tu agenda en ese día.</p>

      {estado === 'instalar' && (
        <div class="card" style="display:grid;gap:8px">
          <b>Primero agrega Somos Style a tu pantalla de inicio</b>
          <ol class="pasos-instalar">
            <li>Abre esta página en Safari.</li>
            <li>Toca el botón <b>Compartir</b> (el cuadro con la flecha hacia arriba).</li>
            <li>Elige <b>Agregar a inicio</b>.</li>
            <li>Abre Somos Style desde el ícono nuevo y vuelve aquí para activar los avisos.</li>
          </ol>
          <small class="muted">¿Ya la tenías en inicio y sigue saliendo esto? Bórrala de la pantalla de inicio y vuelve a agregarla desde <b>somosstyle.com</b> en Safari (las que se agregaron con la dirección anterior no reciben avisos).</small>
        </div>
      )}

      {estado === 'viejo' && <p class="aviso info" style="margin:0">Tu iPhone tiene iOS {versionIos()}. Los avisos necesitan iOS 16.4 o más nuevo: actualízalo en Ajustes → General → Actualización de software.</p>}

      {estado === 'no' && <p class="aviso info" style="margin:0">Este navegador no puede recibir avisos. Abre Somos Style en Chrome (Android) o agrégala a la pantalla de inicio (iPhone).</p>}

      {estado === 'bloqueado' && (
        <p class="aviso error" style="margin:0">
          Los avisos están bloqueados para Somos Style. {esIphone() ? 'Ve a Ajustes → Notificaciones → Somos Style y actívalos.' : 'Toca el candado junto a la dirección (o Ajustes del celular → Apps → Chrome → Notificaciones) y permite las notificaciones.'}
        </p>
      )}

      {estado === 'inactivo' && (
        <>
          {esAdmin && (
            <label class="relleno">
              <span class="switch"><input type="checkbox" role="switch" checked={todas} onChange={(e) => setTodas(e.currentTarget.checked)} /><span class="pista" /></span>
              <span><b>También las citas de los demás</b><small>Si hay más de un barbero, te avisa de todas las reservas, no solo de las tuyas.</small></span>
            </label>
          )}
          <button type="button" class="btn filled tocable" disabled={ocupado} onClick={() => hacer(() => activar(todas), 'Listo: te avisaremos de cada cita nueva')}>
            <Icono n="campana" /> Activar avisos en este celular
          </button>
        </>
      )}

      {estado === 'activo' && (
        <>
          <p class="aviso info" style="margin:0;display:flex;gap:8px;align-items:center"><Icono n="check" /> Avisos activos en este celular.</p>
          {esAdmin && (
            <label class="relleno">
              <span class="switch"><input type="checkbox" role="switch" checked={todas} disabled={ocupado}
                onChange={(e) => { const v = e.currentTarget.checked; setTodas(v); hacer(() => activar(v), v ? 'Te avisaremos de las citas de todos' : 'Solo te avisaremos de las tuyas'); }} /><span class="pista" /></span>
              <span><b>También las citas de los demás</b><small>Si hay más de un barbero, te avisa de todas las reservas, no solo de las tuyas.</small></span>
            </label>
          )}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button type="button" class="btn tonal tocable" disabled={ocupado} onClick={() => hacer(() => api('/api/avisos/prueba', { method: 'POST' }), 'Aviso de prueba enviado')}>Probar aviso</button>
            <button type="button" class="btn tocable" disabled={ocupado} onClick={() => hacer(desactivar, 'Avisos desactivados en este celular')}>Desactivar</button>
          </div>
          <small class="muted">Si usas otro celular o tablet, actívalos también ahí.</small>
        </>
      )}
    </div>
  );
}

const OCULTO = 'avisos-celular-oculto';

/** Tarjeta en la agenda para invitar a activar los avisos (se puede cerrar y no vuelve a salir). */
export function InvitarAvisos({ onAbrir, estado }: { onAbrir: () => void; estado: EstadoAvisos | null }) {
  const [oculto, setOculto] = useState(() => localStorage.getItem(OCULTO) === '1');
  if (oculto || !estado || !['inactivo', 'instalar', 'viejo'].includes(estado)) return null;
  return (
    <div class="card invitar-avisos">
      <Icono n="campana" />
      <span class="txt"><b>¿Te avisamos de cada cita nueva?</b><small>Te llega al celular cuando alguien reserva.</small></span>
      <button type="button" class="btn tonal tocable" onClick={onAbrir}>Activar</button>
      <button type="button" class="icon-btn tocable" aria-label="No mostrar otra vez" onClick={() => { localStorage.setItem(OCULTO, '1'); setOculto(true); }}><Icono n="x" /></button>
    </div>
  );
}
