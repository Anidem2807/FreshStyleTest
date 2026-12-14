import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { esAdmin, yo } from '../api';
import { Icono } from './ui';

// Recorridos guiados del panel: uno de inicio rápido y uno por pantalla.
// Salen solos la primera vez que se abre cada pantalla en ese dispositivo; el botón ? los vuelve a mostrar.

type Paso = { sel?: string; titulo: string; texto: string; solo?: 'admin' | 'equipo' };
type Tour = { nombre: string; pasos: Paso[] };

const nav = (id: string) => `.nav a[href="${id === 'hoy' ? '/panel' : `/panel/${id}`}"]`;

export const RECORRIDOS: Record<string, Tour> = {
  hoy: {
    nombre: 'Inicio rápido',
    pasos: [
      { titulo: 'Bienvenido', texto: 'Te enseño lo básico en un minuto. Puedes saltarlo y volver a verlo cuando quieras con el botón de ayuda de arriba.' },
      { sel: '[data-tour=kpis]', titulo: 'Tu día de un vistazo', texto: 'Citas de hoy, las que faltan por confirmar y cómo va el mes.' },
      { sel: '[data-tour=configurar]', titulo: 'Termina de configurar', texto: 'Estos pasos dejan tu negocio listo para recibir reservas. Se van tachando solos conforme los haces.', solo: 'admin' },
      { sel: '#mi-pagina', titulo: 'Tu página de reservas', texto: 'Comparte este enlace en Instagram o WhatsApp, o imprime el QR para tu mostrador. Tus clientes reservan solos, sin llamarte.' },
      { sel: nav('agenda'), titulo: 'Agenda', texto: 'Las citas del día por hora y por profesional. Ahí agendas, mueves y cobras.' },
      { sel: nav('equipo'), titulo: 'Equipo y servicios', texto: 'Cada persona con su cuenta, su horario y su enlace. También tu lista de servicios con precio y duración.', solo: 'admin' },
      { sel: nav('finanzas'), titulo: 'Finanzas', texto: 'Cada cita que cobras entra sola a tus ingresos. Aquí anotas gastos y ves el balance del mes.', solo: 'admin' },
      { sel: nav('ajustes'), titulo: 'Ajustes', texto: 'Logo, colores, horario, avisos a tus clientes y tu plan.', solo: 'admin' },
      { sel: nav('perfil'), titulo: 'Mi perfil', texto: 'Tu enlace personal, tus datos y qué avisos quieres recibir.', solo: 'equipo' },
      { sel: '[data-tour=avisos]', titulo: 'Bandeja de avisos', texto: 'Cada correo y WhatsApp que se manda a tus clientes y a tu equipo.', solo: 'admin' },
      { sel: '[data-tour=ayuda]', titulo: '¿Dudas en alguna pantalla?', texto: 'Toca aquí y te explico esa sección.' },
    ],
  },
  agenda: {
    nombre: 'Agenda',
    pasos: [
      { sel: '[data-tour=semana]', titulo: 'Elige el día', texto: 'El punto marca los días con citas. Las flechas cambian de semana.' },
      { sel: '[data-tour=filtro]', titulo: 'Por profesional', texto: 'Toca a alguien para ver solo su agenda. "Todos" muestra una columna por persona.', solo: 'admin' },
      { sel: '.rejilla-agenda', titulo: 'El día por horas', texto: 'Toca un hueco para agendar ahí mismo. Para mover una cita, arrástrala; en el celular, déjala presionada un momento y luego muévela.' },
      { sel: '[data-tour=atender]', titulo: 'Atender ahora', texto: 'Para quien llega sin cita: queda registrado desde este momento y lo cobras al terminar.' },
      { sel: '.fab', titulo: 'Nueva cita', texto: 'Para cuando te llaman o te escriben. Al escribir el nombre o el teléfono te sugiere clientes que ya vinieron.' },
      { titulo: 'Al tocar una cita', texto: 'Puedes confirmarla, moverla, marcar que no vino o cancelarla (te pide confirmar). Con "Atendida y cobrar" eliges efectivo, tarjeta o transferencia y la propina.' },
      { sel: '[data-tour=vista]', titulo: 'Rejilla o lista', texto: 'Cambia entre la vista por horas y una lista sencilla.' },
    ],
  },
  equipo: {
    nombre: 'Equipo y servicios',
    pasos: [
      { sel: '[data-tour=tabs]', titulo: 'Equipo y servicios', texto: 'Cambia entre tu gente y tu lista de servicios con precio, duración y categoría.' },
      { sel: '[data-tour=miembros]', titulo: 'Cada persona', texto: 'Tócala para darle acceso con su propia cuenta, su horario, los servicios que hace, su rol y qué avisos recibe.' },
      { titulo: 'Enlace personal', texto: 'Cada profesional tiene su enlace y QR. Si está lleno ese día, la página le ofrece al cliente a sus compañeros con lugar.' },
      { sel: '.fab', titulo: 'Agregar', texto: 'Suma a alguien nuevo. Tu plan define cuántos profesionales puedes tener.' },
    ],
  },
  finanzas: {
    nombre: 'Finanzas',
    pasos: [
      { sel: '[data-tour=mes]', titulo: 'Cambia de mes', texto: 'Todo lo de esta pantalla es del mes que elijas.' },
      { sel: '.kpis', titulo: 'Cómo va el mes', texto: 'Ingresos, gastos y balance. Las citas cobradas entran solas.' },
      { sel: '[data-tour=registrar]', titulo: 'Registra lo demás', texto: 'Venta de productos, renta, insumos, sueldos… lo que no venga de una cita.' },
      { sel: '[data-tour=exportar]', titulo: 'Llévalo a Excel', texto: 'Descarga el mes para tu contador o tu hoja de cálculo.' },
      { sel: '[data-tour=movs]', titulo: 'Día por día', texto: 'Los movimientos agrupados por día con su total. Los que capturaste a mano se pueden borrar.' },
    ],
  },
  avisos: {
    nombre: 'Bandeja de avisos',
    pasos: [
      { sel: '[data-tour=avisos-titulo]', titulo: 'Todo lo que se envió', texto: 'Cada correo y WhatsApp: a quién, por qué y si llegó. Toca uno para leerlo completo. En la demo quedan como "simulado".' },
    ],
  },
  ajustes: {
    nombre: 'Ajustes',
    pasos: [
      { sel: '[data-tour=negocio]', titulo: 'Tu negocio', texto: 'La descripción, la dirección y el WhatsApp se ven en tu página de reservas.' },
      { sel: '#apariencia', titulo: 'Apariencia', texto: 'Sube tu logo y te sugerimos colores a partir de él. Se aplican a tu página y a tu panel.' },
      { sel: '[data-tour=horario]', titulo: 'Horario', texto: 'Días y horas en que abres. También eliges cada cuánto se ofrecen horarios en tu página (15, 30 o 60 minutos).' },
      { sel: '[data-tour=avisos-clientes]', titulo: 'Avisos a tus clientes', texto: 'Confirmación al reservar y recordatorio antes de la cita, por correo y, según tu plan, por WhatsApp.' },
      { sel: '#plan', titulo: 'Tu plan', texto: 'Cambia de plan cuando lo necesites.' },
    ],
  },
  perfil: {
    nombre: 'Mi perfil',
    pasos: [
      { sel: '[data-tour=mi-enlace]', titulo: 'Tu enlace personal', texto: 'Compártelo con tus clientes: verán solo tus horarios.' },
      { sel: '[data-tour=mis-avisos]', titulo: 'Tus avisos', texto: 'Elige qué te avisamos y por dónde: correo, WhatsApp o ambos.' },
    ],
  },
};

const activo = signal<{ id: string; i: number } | null>(null);
const clave = (id: string) => `recorrido-${id}`;
export const recorridoVisto = (id: string) => localStorage.getItem(clave(id)) === '1';

function pasosDe(id: string) {
  const admin = esAdmin();
  return (RECORRIDOS[id]?.pasos ?? []).filter((p) => (!p.solo || (p.solo === 'admin') === admin) && (!p.sel || document.querySelector(p.sel)));
}

/** Empieza el recorrido de una pantalla. `forzar` lo muestra aunque ya se haya visto. */
export function iniciarRecorrido(id: string, forzar = false) {
  if (!RECORRIDOS[id] || (!forzar && recorridoVisto(id))) return;
  if (pasosDe(id).length) activo.value = { id, i: 0 };
}

function terminar() {
  if (activo.value) localStorage.setItem(clave(activo.value.id), '1');
  activo.value = null;
}

export function Recorrido({ seccion }: { seccion: string }) {
  const { query } = useLocation();
  // La primera vez en cada pantalla (o con ?guia=1 desde la Ayuda) sale solo, cuando ya cargó el contenido.
  useEffect(() => {
    if (!yo.value) return;
    const t = setTimeout(() => iniciarRecorrido(seccion, query.guia === '1'), 1200);
    return () => { clearTimeout(t); activo.value = null; };
  }, [seccion]);

  const a = activo.value;
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tarjeta = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const pasos = a ? pasosDe(a.id) : [];
  const paso = a ? pasos[Math.min(a.i, pasos.length - 1)] : null;

  // Lleva el elemento a la vista y sigue su posición.
  useEffect(() => {
    if (!paso) return;
    const el = paso.sel ? document.querySelector<HTMLElement>(paso.sel) : null;
    const fijo = el && getComputedStyle(el).position === 'fixed';
    if (el && !fijo && !el.closest('.nav, .barra-sup')) el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const medir = () => setRect(el ? el.getBoundingClientRect() : null);
    medir();
    const t = setTimeout(medir, 350);
    addEventListener('scroll', medir, true);
    addEventListener('resize', medir);
    return () => { clearTimeout(t); removeEventListener('scroll', medir, true); removeEventListener('resize', medir); };
  }, [a?.id, a?.i]);

  // La tarjeta va debajo del elemento si cabe; si no, arriba; sin elemento, al centro.
  useLayoutEffect(() => {
    const t = tarjeta.current;
    if (!t || !paso) return;
    const h = t.offsetHeight, w = t.offsetWidth, m = 12;
    if (!rect) return setPos({ top: (innerHeight - h) / 2, left: (innerWidth - w) / 2 });
    let top = rect.bottom + m;
    if (top + h > innerHeight - m) top = rect.top - h - m;
    if (top < m) top = Math.min(innerHeight - h - m, Math.max(m, rect.bottom + m));
    const left = Math.min(Math.max(m, rect.left + rect.width / 2 - w / 2), innerWidth - w - m);
    setPos({ top, left });
  }, [rect, a?.i, a?.id]);

  useEffect(() => {
    if (!a) return;
    tarjeta.current?.focus();
    const teclas = (e: KeyboardEvent) => {
      if (e.key === 'Escape') terminar();
      if (e.key === 'ArrowRight') siguiente();
      if (e.key === 'ArrowLeft' && a.i > 0) activo.value = { ...a, i: a.i - 1 };
    };
    addEventListener('keydown', teclas);
    return () => removeEventListener('keydown', teclas);
  }, [a?.id, a?.i]);

  if (!a || !paso) return null;
  const ultimo = a.i >= pasos.length - 1;
  function siguiente() {
    if (!activo.value) return;
    if (activo.value.i >= pasos.length - 1) terminar();
    else activo.value = { ...activo.value, i: activo.value.i + 1 };
  }
  const p = 6;
  return (
    <div class="recorrido" onClick={(e) => e.target === e.currentTarget && siguiente()}>
      {rect ? (
        <div class="recorrido-foco" style={{ top: rect.top - p, left: rect.left - p, width: rect.width + p * 2, height: rect.height + p * 2 }} />
      ) : <div class="recorrido-velo" />}
      <div class="recorrido-tarjeta" ref={tarjeta} role="dialog" aria-modal="true" aria-labelledby="rec-titulo" aria-describedby="rec-texto" tabIndex={-1} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}>
        <div class="fila entre" style={{ flexWrap: 'nowrap' }}>
          <small class="tenue">{RECORRIDOS[a.id].nombre} · {a.i + 1} de {pasos.length}</small>
          <button class="boton-icono" onClick={terminar} aria-label="Cerrar guía"><Icono n="close" /></button>
        </div>
        <h3 id="rec-titulo">{paso.titulo}</h3>
        <p id="rec-texto">{paso.texto}</p>
        <div class="recorrido-puntos" aria-hidden="true">{pasos.map((_, i) => <i class={i === a.i ? 'si' : ''} />)}</div>
        <div class="fila entre">
          {ultimo ? <span /> : <button class="boton texto" onClick={terminar}>Saltar</button>}
          <div class="fila">
            {a.i > 0 && <button class="boton contorno" onClick={() => (activo.value = { ...a, i: a.i - 1 })}>Atrás</button>}
            <button class="boton" onClick={siguiente}>{ultimo ? 'Listo' : 'Siguiente'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
