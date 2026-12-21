import { useEffect, useState } from 'preact/hooks';
import { api, ErrorApi, perfil, salir } from '../api';
import { Barra } from '../components/Barra';
import { Icono } from '../components/Icono';
import { Compartir } from '../components/Compartir';
import { Tablero } from './Tablero';
import { TemaToggle } from '../components/Tema';
import { Confirmar } from '../components/Hoja';
import { toast } from '../components/toast';
import { permisosDe } from '../../shared/tipos';

const MODULOS = [
  { id: 'pos', href: '/equipo/vender', icono: 'bolsa', titulo: 'Vender perfumes', sub: 'Punto de venta', clase: 'perfumeria', fase: '' },
  { id: 'pos', href: '/equipo/ventas', icono: 'recibo', titulo: 'Ventas', sub: 'Del día y cancelaciones', clase: 'perfumeria', fase: '' },
  { id: 'agenda', href: '/equipo/agenda', icono: 'calendario', titulo: 'Agenda', sub: 'Citas de hoy y próximas', clase: 'barberia', fase: '' },
  { id: 'agenda', href: '/equipo/clientes', icono: 'clientes', titulo: 'Clientes', sub: 'Historial, notas, faltas y anticipo', clase: 'barberia', fase: '' },
  { id: 'admin', href: '/equipo/catalogo', icono: 'frasco', titulo: 'Catálogo', sub: 'Perfumes, precios y fotos', clase: 'perfumeria', fase: '' },
  { id: 'inventario', href: '/equipo/inventario', icono: 'caja', titulo: 'Inventario', sub: 'Conteos, entradas y existencia baja', clase: 'perfumeria', fase: '' },
  { id: 'admin', href: '/equipo/finanzas', icono: 'grafica', titulo: 'Finanzas', sub: 'Balance, gastos y exportar', clase: '', fase: '' },
  { id: 'admin', href: '/equipo/supervision', icono: 'ojo', titulo: 'Supervisión', sub: 'Ventas por vendedor y bitácora', clase: '', fase: '' },
  { id: 'admin', href: '/equipo/usuarios', icono: 'usuarios', titulo: 'Equipo', sub: 'Cuentas y roles', clase: '', fase: '' },
];

const ROL: Record<string, string> = { admin: 'Administrador', barbero: 'Barbero', vendedor: 'Vendedor' };

export function Equipo() {
  const p = perfil.value!;
  const permitidos = permisosDe(p);
  const [bajos, setBajos] = useState(0);
  const [qr, setQr] = useState(false);
  useEffect(() => {
    if (permitidos.includes('inventario')) api<{ porAgotarse: number }>('/api/inventario/alertas').then((r) => setBajos(r.porAgotarse)).catch(() => {});
  }, []);
  return (
    <main class="pantalla">
      <Barra titulo={`Hola, ${p.nombre.split(' ')[0]}`}>
        <button class="icon-btn tocable" onClick={() => setQr(true)} aria-label="Compartir catálogo o reservas con QR">
          <Icono n="qr" />
        </button>
        <TemaToggle />
        <button class="icon-btn tocable" onClick={salir} aria-label="Salir">
          <Icono n="salir" />
        </button>
      </Barra>
      <div class="contenido entra">
        <p class="muted" style="margin:0 0 16px">{ROL[p.rol]}</p>
        <Tablero permitidos={permitidos} bajos={bajos} />
        <h2 class="title-s titulo-modulos">Módulos</h2>
        <div class="mosaicos">
          {MODULOS.filter((m) => permitidos.includes(m.id)).map((m) => (
            <a key={m.href} class={`mosaico tocable ${m.clase} ${m.fase ? 'pronto' : ''}`} href={m.href}>
              <span style="display:flex;justify-content:space-between;align-items:flex-start">
                <span class="ico"><Icono n={m.icono} /></span>
                {m.fase && <span class="etiqueta">{m.fase}</span>}
                {m.id === 'inventario' && bajos > 0 && <span class="etiqueta alerta">{bajos} por agotarse</span>}
              </span>
              <span>
                <b>{m.titulo}</b>
                <small>{m.sub}</small>
              </span>
            </a>
          ))}
        </div>
        <button type="button" class="banda-compartir tocable" onClick={() => setQr(true)}>
          <Icono n="qr" />
          <span><b>QR para el tianguis</b><small>Portada, catálogo de perfumes o reservas, para escanear, copiar o imprimir</small></span>
          <Icono n="siguiente" />
        </button>
        {p.rol === 'admin' && <AltaWhatsApp />}
        {p.rol === 'admin' && <ConectarWhatsApp />}
        {p.rol === 'admin' && <AvisoWhatsApp />}
        {p.rol === 'admin' && <DatosDemo />}
      </div>
      <Compartir abierta={qr} onCerrar={() => setQr(false)} elegir inicial={permitidos.includes('pos') ? 'catalogo' : 'reservar'} />
    </main>
  );
}

/** Datos de prueba para enseñar la app (marcados como demo). Se cargan y se borran con un toque. */
function DatosDemo() {
  const [n, setN] = useState<{ ventas: number; citas: number; clientes: number; gastos: number } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [preguntar, setPreguntar] = useState(false);
  const leer = () => api<NonNullable<typeof n>>('/api/demo').then(setN).catch(() => {});
  useEffect(() => { leer(); }, []);
  if (!n) return null;
  const hay = n.ventas + n.citas + n.clientes + n.gastos > 0;
  async function hacer(metodo: 'POST' | 'DELETE') {
    setOcupado(true);
    try {
      await api('/api/demo', { method: metodo });
      toast(metodo === 'POST' ? 'Datos de prueba cargados' : 'Datos de prueba borrados');
      await leer();
      setTimeout(() => location.reload(), 600);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section class="datos-demo">
      <span>
        <b>Datos de prueba</b>
        <small>{hay ? `${n.ventas} ventas, ${n.citas} citas, ${n.clientes} clientes y ${n.gastos} gastos de prueba. Bórralos antes de usar la app en serio.` : 'Llena esta semana con ventas, citas (un día lleno), cobros y gastos para enseñar la app.'}</small>
      </span>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn tonal tocable" disabled={ocupado} onClick={() => hacer('POST')}>{ocupado ? 'Un momento…' : hay ? 'Volver a cargar' : 'Cargar'}</button>
        {hay && <button type="button" class="btn tocable" style="color:var(--error)" disabled={ocupado} onClick={() => setPreguntar(true)}>Borrar todo</button>}
      </div>
      <Confirmar abierta={preguntar} titulo="¿Borrar los datos de prueba?" texto="Se borran solo las ventas, citas, clientes, cobros y gastos marcados como prueba. Lo real no se toca." si="Borrar" peligro
        onRespuesta={(ok) => { setPreguntar(false); if (ok) hacer('DELETE'); }} />
    </section>
  );
}

/** Conecta la cuenta de WhatsApp del número a la app de Meta para recibir los toques de Confirmar / Cancelar. */
function ConectarWhatsApp() {
  const [ocupado, setOcupado] = useState(false);
  const [res, setRes] = useState<{ ok?: boolean; error?: string; pasos?: unknown } | null>(null);
  const [waba, setWaba] = useState('');
  async function conectar() {
    setOcupado(true);
    try {
      const r = await api<{ ok: boolean; error?: string; pasos: unknown }>('/api/whatsapp/conectar', { method: 'POST', json: { waba } });
      setRes(r);
      toast(r.ok ? 'Listo: ya llegan las respuestas de WhatsApp' : 'No se pudo conectar');
    } catch (e) {
      setRes({ error: (e as Error).message });
    } finally {
      setOcupado(false);
    }
  }
  const pedirId = (res && !res.ok) || waba;
  return (
    <section class="datos-demo">
      <span>
        <b>Respuestas de WhatsApp</b>
        <small>Si tus clientes tocan Confirmar o Cancelar en WhatsApp y la cita no cambia, toca Revisar conexión.</small>
      </span>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        {pedirId && (
          <label class="campo" style="flex:1;min-width:200px">
            <span>ID de tu cuenta de WhatsApp Business (opcional)</span>
            <input inputMode="numeric" autocomplete="off" value={waba} onInput={(e) => setWaba(e.currentTarget.value.replace(/\D/g, ''))} />
          </label>
        )}
        <button type="button" class="btn tonal tocable" disabled={ocupado} onClick={conectar}>{ocupado ? 'Un momento…' : 'Revisar conexión'}</button>
      </div>
      {res?.ok && <small>Listo: ya llegan las respuestas.</small>}
      {res && !res.ok && <small>{res.error ?? 'No se pudo conectar. Intenta de nuevo o avísale a soporte.'}</small>}
      <DetalleSoporte datos={res?.pasos} />
    </section>
  );
}

type EstadoAviso = {
  configurado: boolean; waba: boolean; contacto: string | null; plantilla: { estado: string; categoria: string; cuerpo: string | null } | null; texto: { cuerpo: string; pie: string; botonEnlace: string; botonContacto: string };
  total: number; enviados: number; fallidos: number; pendientes: number;
};
const ESTADO_PLANTILLA: Record<string, string> = { APPROVED: 'aprobada', PENDING: 'en revisión', REJECTED: 'rechazada', PAUSED: 'pausada', DISABLED: 'desactivada' };
const CATEGORIA: Record<string, string> = { UTILITY: 'Utilidad', MARKETING: 'Marketing' };

/** Aviso del nuevo enlace por WhatsApp a los clientes que venían de Weibook, por tandas. */
function AvisoWhatsApp() {
  const [est, setEst] = useState<EstadoAviso | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [tanda, setTanda] = useState(200);
  const [prueba, setPrueba] = useState('');
  const [contacto, setContacto] = useState('');
  const [waba, setWaba] = useState('');
  const [preguntar, setPreguntar] = useState(false);
  const cargar = () => api<EstadoAviso>('/api/whatsapp/aviso').then(setEst).catch(() => setEst(null));
  useEffect(() => { cargar(); }, []);
  if (!est || !est.configurado || !est.total) return null;
  const aprobada = est.plantilla?.estado === 'APPROVED';
  // Sin la cuenta de Meta no se puede revisar la plantilla: se deja enviar igual (la prueba dice si está aprobada).
  const puedeEnviar = aprobada || !est.waba;

  async function crear() {
    setOcupado('plantilla');
    try {
      await api('/api/whatsapp/aviso/plantilla', { method: 'POST' });
      toast('Plantilla enviada a revisión de Meta');
      await cargar();
    } catch (e) { toast((e as Error).message); } finally { setOcupado(''); }
  }
  async function guardarWaba() {
    setOcupado('waba');
    try {
      await api('/api/whatsapp/aviso/waba', { method: 'POST', json: { waba } });
      toast('Cuenta guardada');
      setWaba('');
      await cargar();
    } catch (e) { toast((e as Error).message); } finally { setOcupado(''); }
  }
  async function guardarContacto() {
    setOcupado('contacto');
    try {
      await api('/api/whatsapp/contacto', { method: 'POST', json: { telefono: contacto } });
      toast('Listo: el botón Escribir a Snoop abre ese WhatsApp');
      setContacto('');
      await cargar();
    } catch (e) { toast((e as Error).message); } finally { setOcupado(''); }
  }
  async function probar() {
    setOcupado('prueba');
    try {
      await api('/api/whatsapp/aviso/enviar', { method: 'POST', json: { prueba } });
      toast('Prueba enviada');
    } catch (e) { toast((e as Error).message); } finally { setOcupado(''); }
  }
  async function enviar() {
    setOcupado('enviar');
    let faltan = Math.min(tanda, est!.pendientes);
    try {
      while (faltan > 0) {
        const r = await api<EstadoAviso>('/api/whatsapp/aviso/enviar', { method: 'POST', json: { limite: Math.min(40, faltan) } });
        setEst((x) => (x ? { ...x, ...r } : x));
        const hechos = Math.min(40, faltan);
        faltan -= hechos;
        if (!r.pendientes) break;
      }
      toast('Tanda enviada');
    } catch (e) { toast((e as Error).message); } finally { setOcupado(''); await cargar(); }
  }

  return (
    <section class="datos-demo">
      <span>
        <b>Aviso del nuevo enlace</b>
        <small>
          {est.enviados} de {est.total} clientes ya lo recibieron · {est.pendientes} pendientes
          {est.fallidos ? ` · ${est.fallidos} no se pudieron enviar` : ''}
        </small>
        <small>
          Plantilla: {est.plantilla ? `${ESTADO_PLANTILLA[est.plantilla.estado] ?? est.plantilla.estado}, ${CATEGORIA[est.plantilla.categoria] ?? est.plantilla.categoria}` : est.waba ? 'sin dar de alta' : 'no se pudo revisar en Meta'}
        </small>
      </span>
      <details>
        <summary>Ver el mensaje</summary>
        <p style="white-space:pre-line">{(est.plantilla?.cuerpo ?? est.texto.cuerpo).replace('{{1}}', 'Ana')}</p>
      </details>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <label class="campo" style="flex:1;min-width:160px">
          <span>WhatsApp de Snoop {est.contacto ? `(ahora …${est.contacto.slice(-4)})` : '(sin guardar)'}</span>
          <input inputMode="tel" autocomplete="off" value={contacto} onInput={(e) => setContacto(e.currentTarget.value.replace(/\D/g, '').slice(0, 10))} />
        </label>
        <button type="button" class="btn tonal tocable" disabled={!!ocupado || contacto.length !== 10} onClick={guardarContacto}>{ocupado === 'contacto' ? 'Guardando…' : 'Guardar'}</button>
      </div>
      {!est.waba && (
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
          <label class="campo" style="flex:1;min-width:160px">
            <span>ID de la cuenta de WhatsApp Business (para ver la plantilla)</span>
            <input inputMode="numeric" autocomplete="off" value={waba} onInput={(e) => setWaba(e.currentTarget.value.replace(/\D/g, ''))} />
          </label>
          <button type="button" class="btn tonal tocable" disabled={!!ocupado || waba.length < 6} onClick={guardarWaba}>{ocupado === 'waba' ? 'Guardando…' : 'Guardar'}</button>
        </div>
      )}
      {est.waba && !est.plantilla && (
        <button type="button" class="btn tonal tocable" disabled={!!ocupado} onClick={crear}>{ocupado === 'plantilla' ? 'Un momento…' : 'Dar de alta la plantilla'}</button>
      )}
      {puedeEnviar && (
        <>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
            <label class="campo" style="flex:1;min-width:160px">
              <span>Probar en mi WhatsApp</span>
              <input inputMode="tel" autocomplete="tel-national" value={prueba} onInput={(e) => setPrueba(e.currentTarget.value.replace(/\D/g, '').slice(0, 10))} />
            </label>
            <button type="button" class="btn tonal tocable" disabled={!!ocupado || prueba.length !== 10} onClick={probar}>{ocupado === 'prueba' ? 'Enviando…' : 'Enviar prueba'}</button>
          </div>
          {est.pendientes > 0 && (
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
              <label class="campo" style="width:120px">
                <span>Tanda</span>
                <input inputMode="numeric" value={tanda} onInput={(e) => setTanda(Math.max(1, Math.min(240, Number(e.currentTarget.value.replace(/\D/g, '')) || 1)))} />
              </label>
              <button type="button" class="btn tocable" disabled={!!ocupado} onClick={() => setPreguntar(true)}>
                {ocupado === 'enviar' ? `Enviando… quedan ${est.pendientes}` : `Enviar a ${Math.min(tanda, est.pendientes)} clientes`}
              </button>
            </div>
          )}
          <small>Se manda primero a los clientes más recientes. Meta permite unos 250 números distintos al día.</small>
        </>
      )}
      <Confirmar abierta={preguntar} titulo={`¿Enviar el aviso a ${Math.min(tanda, est.pendientes)} clientes?`} texto="Les llega por WhatsApp en este momento y no se puede deshacer." si="Enviar"
        onRespuesta={(ok) => { setPreguntar(false); if (ok) enviar(); }} />
    </section>
  );
}

/** Detalle técnico plegado: solo le sirve a soporte cuando algo falla. */
function DetalleSoporte({ datos }: { datos: unknown }) {
  if (datos === undefined) return null;
  return (
    <details>
      <summary><small>Detalle para soporte</small></summary>
      <pre style="white-space:pre-wrap;font-size:12px;margin:0;max-height:240px;overflow:auto">{JSON.stringify(datos, null, 2)}</pre>
    </details>
  );
}

type ConfigAlta = { listo: boolean; appId: string | null; configId: string | null; version: string; phoneIdActual: string | null; ultima: { en: string; phoneId?: string } | null };
type FBSdk = { init(o: Record<string, unknown>): void; login(cb: (r: { authResponse?: { code?: string } }) => void, o: Record<string, unknown>): void };

/** Carga el SDK de Facebook una sola vez (solo en esta pantalla y solo para el admin). */
function cargarSdk(appId: string, version: string): Promise<FBSdk> {
  const w = window as unknown as { FB?: FBSdk; fbAsyncInit?: () => void };
  if (w.FB) return Promise.resolve(w.FB);
  return new Promise((ok, falla) => {
    w.fbAsyncInit = () => { w.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version }); ok(w.FB!); };
    const s = Object.assign(document.createElement('script'), { src: 'https://connect.facebook.net/es_LA/sdk.js', async: true, defer: true, crossOrigin: 'anonymous' });
    s.onerror = () => falla(new Error('No cargó Facebook. Revisa tu señal o desactiva el bloqueador de anuncios.'));
    document.head.append(s);
  });
}

/** Alta del número de la barbería con Embedded Signup de Meta, en coexistencia con la app WhatsApp Business. */
function AltaWhatsApp() {
  const [cfg, setCfg] = useState<ConfigAlta | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [res, setRes] = useState<{ ok?: boolean; phoneId?: string | null; cambiarPhoneId?: boolean; error?: string; pasos?: unknown } | null>(null);
  useEffect(() => { api<ConfigAlta>('/api/whatsapp/alta').then(setCfg).catch(() => setCfg(null)); }, []);
  if (!cfg?.listo) return null;

  async function iniciar() {
    setOcupado(true);
    setRes(null);
    try {
      const FB = await cargarSdk(cfg!.appId!, cfg!.version);
      // Meta manda los IDs por postMessage y el código por el callback; puede llegar uno antes que otro.
      let ids: { waba_id?: string; phone_number_id?: string } | null = null;
      let code: string | null = null;
      let quitar = () => {};
      const fin = new Promise<void>((listo, cancelar) => {
        const revisar = () => { if (ids && code) listo(); };
        const oir = (e: MessageEvent) => {
          if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return;
          try {
            const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
            if (d?.type !== 'WA_EMBEDDED_SIGNUP') return;
            if (d.event === 'FINISH' || d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') { ids = d.data ?? {}; revisar(); }
            else if (d.event === 'CANCEL') cancelar(new Error('Cerraste la ventana de Meta antes de terminar.'));
            else if (d.event === 'ERROR') cancelar(new Error(d.data?.error_message ?? 'Meta reportó un error.'));
          } catch { /* otros mensajes de Facebook */ }
        };
        window.addEventListener('message', oir);
        FB.login((r) => {
          code = r.authResponse?.code ?? null;
          if (!code) cancelar(new Error('No terminaste los pasos en Meta. Vuelve a intentar y toca Finalizar al final.'));
          else { setTimeout(() => (ids ? revisar() : cancelar(new Error('Meta no confirmó la conexión. Intenta de nuevo.'))), 3000); revisar(); }
        }, {
          config_id: cfg!.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' },
        });
        quitar = () => window.removeEventListener('message', oir);
      });
      try { await fin; } finally { quitar(); }
      const r = await api<NonNullable<typeof res>>('/api/whatsapp/alta', { method: 'POST', json: { code, ...(ids as { waba_id?: string; phone_number_id?: string } | null) } });
      setRes(r);
      toast(r.ok ? 'Número conectado. Deja abierta la app de WhatsApp unos minutos.' : 'La conexión quedó a medias. Intenta de nuevo o avísale a soporte.');
    } catch (e) {
      setRes({ error: (e as Error).message, pasos: (e as ErrorApi).datos?.pasos });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section class="datos-demo">
      <span>
        <b>Conecta el WhatsApp del negocio</b>
        <small>Sigues usando tu app de WhatsApp Business como siempre. Ten tu teléfono a la mano: Meta te manda un código y te pide tocar Conectar.</small>
      </span>
      <button type="button" class="btn tonal tocable" disabled={ocupado} onClick={iniciar}>{ocupado ? 'En Meta…' : 'Conectar con Meta'}</button>
      {cfg.ultima && !res && <small>Conectado el {new Date(cfg.ultima.en).toLocaleString('es-MX')}{cfg.ultima.phoneId && cfg.ultima.phoneId !== cfg.phoneIdActual ? ' · falta un último ajuste: avísale a soporte' : ''}</small>}
      {res?.error && <small>{res.error}</small>}
      {res?.cambiarPhoneId && <small><b>Falta un último ajuste</b> para que los avisos salgan desde este número. Avísale a soporte.</small>}
      <DetalleSoporte datos={res?.pasos === undefined ? undefined : { phoneId: res.phoneId, ...(res.pasos as object) }} />
    </section>
  );
}
