import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, perfil } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Confirmar, Hoja } from '../components/Hoja';
import { useDeslizar } from '../components/deslizar';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { dinero } from '../formato';
import { DIAS_AGENDA, diaSemana, turnosLibres, separacionTurnos, sumarDias, turnosDeFecha, turnosDelDia, type HorarioFecha } from '../../shared/agenda';
import { diaEn } from '../../shared/fechas';
import { formatoTelefono, telefonoWhatsApp } from '../../shared/telefono';
import { listaNombres, type Servicio } from '../../shared/tipos';
import { Portafolio } from './Portafolio';
import { AvisosCelular, InvitarAvisos, estadoAvisos, type EstadoAvisos } from './AvisosCelular';
import { TarjetaLealtad, type Lealtad } from './Lealtad';
import { ZONA, capital, diaCorto, diaLargo, diaLargoDe, duracionTxt, hora24, horaCita, instante, numDia } from './util';

// Agenda de cada barbero: hoy + 50 días, citas, apartar horario (comida, vacaciones), horario semanal y servicios.
interface CitaPanel {
  id: string; token: string; inicio: string; fin: string; estado: string; precio: number; notas: string; origen: string; cliente_id: string; servicio_id: string;
  servicios: { nombre: string; duracion_min: number }; clientes: { nombre: string; telefono: string; email: string | null };
  anticipo?: { monto: number; estado: string; vence: string | null; metodo: string | null } | null;
}
const anticipoPagado = (c: CitaPanel) => (c.anticipo?.estado === 'aprobado' ? Number(c.anticipo.monto) : 0);
const porCobrar = (c: CitaPanel) => Math.max(0, Number(c.precio) - anticipoPagado(c));
const ANTICIPO: Record<string, string> = { aprobado: 'Anticipo pagado', pendiente: 'Esperando anticipo', vencido: 'Anticipo vencido', reembolsado: 'Anticipo reembolsado', rechazado: 'Anticipo rechazado' };
interface Bloqueo { id: string; inicio: string; fin: string; motivo: string }
interface HorarioFila { dia: number; abre: string; cierra: string }
interface EnEspera { id: string; estado: 'activa' | 'avisada'; servicios: { nombre: string }; clientes: { nombre: string; telefono: string } }
interface BarberoPanel { id: string; nombre: string }
interface DatosPanel {
  citas: CitaPanel[]; bloqueos: Bloqueo[]; horario: HorarioFila[]; fechas?: HorarioFecha[]; precios?: Record<string, Record<string, number>>; porDia: Record<string, number>; sinBarbero?: boolean; espera?: EnEspera[]; turnos?: Record<number, string[]>;
  barbero?: string; barberos?: BarberoPanel[];
}
type Renglon = { tipo: 'cita'; c: CitaPanel } | { tipo: 'bloqueo'; b: Bloqueo } | { tipo: 'libre'; l: { inicio: string; fin: string } };
interface ServicioPanel extends Servicio { activo: boolean; barberos?: string[] | null }

// Barbero cuya agenda está abierta. Cada barbero solo ve la suya (lo decide el servidor); el administrador
// cambia de barbero arriba. Todo lo que se guarda desde el panel va a la agenda de ese barbero.
let barberoAbierto = '';
const conBarbero = (url: string) => (barberoAbierto ? `${url}${url.includes('?') ? '&' : '?'}barbero=${barberoAbierto}` : url);
const primerNombre = (n: string) => n.trim().split(/\s+/)[0] || n;
// Cita que se pidió abrir al llegar (?cita=…, desde la agenda del día en Inicio).
let citaPedida = '';

const ESTADO: Record<string, string> = { pendiente: 'Agendada', confirmada: 'Confirmada', cancelada: 'Cancelada', completada: 'Atendida', no_asistio: 'No vino' };
const SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const hhmm = (t: string) => t.slice(0, 5);

/** Horario de un día en el panel: el especial de esa fecha (undefined si cierra) o el de su día de la semana. */
function horarioDelDia(d: DatosPanel | null | undefined, dia: string): HorarioFila | undefined {
  const e = d?.fechas?.find((f) => f.fecha === dia);
  if (e) return e.abre && e.cierra ? { dia: diaSemana(dia), abre: e.abre, cierra: e.cierra } : undefined;
  return d?.horario.find((h) => h.dia === diaSemana(dia));
}

export function AgendaPanel() {
  const hoy = diaEn(new Date(), ZONA);
  // Al tocar el aviso de una cita nueva se abre la agenda en ese día (y de ese barbero): ?dia=…&barbero=…
  const [dia, setDia] = useState(() => {
    const q = new URLSearchParams(location.search);
    const b = q.get('barbero');
    if (b && /^[0-9a-f-]{36}$/i.test(b)) barberoAbierto = b;
    const d = q.get('dia');
    const ci = q.get('cita');
    citaPedida = ci && /^[0-9a-f-]{36}$/i.test(ci) ? ci : '';
    if (q.has('dia') || b || ci) history.replaceState(history.state, '', location.pathname);
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= hoy && d < sumarDias(hoy, DIAS_AGENDA) ? d : hoy;
  });
  const [datos, setDatos] = useState<DatosPanel | null>(null);
  // Día al que pertenecen las citas de `datos`: al cambiar de día no se muestran las del anterior mientras llegan las nuevas.
  const [diaDatos, setDiaDatos] = useState('');
  const pedido = useRef(0);
  const [error, setError] = useState('');
  const [cita, setCita] = useState<CitaPanel | null>(null);
  const [cobrando, setCobrando] = useState(false);
  const [metodoCobro, setMetodoCobro] = useState('Efectivo');
  const [propina, setPropina] = useState('');
  useEffect(() => { setCobrando(false); setMetodoCobro('Efectivo'); setPropina(''); }, [cita?.id]);
  const [nuevo, setNuevo] = useState<'cita' | 'apartar' | null>(null);
  const [horaNueva, setHoraNueva] = useState('');
  const [horarioAbierto, setHorarioAbierto] = useState(false);
  const [horarioDia, setHorarioDia] = useState(false);
  const [serviciosAbierto, setServiciosAbierto] = useState(false);
  const [opiniones, setOpiniones] = useState(false);
  const [portafolio, setPortafolio] = useState(false);
  const [avisosAbierto, setAvisosAbierto] = useState(false);
  const [avisos, setAvisos] = useState<EstadoAvisos | null>(null);
  useEffect(() => { estadoAvisos().then(setAvisos).catch(() => {}); }, []);
  const [quitar, setQuitar] = useState<Bloqueo | null>(null);
  const [cancelar, setCancelar] = useState<CitaPanel | null>(null);
  const [editando, setEditando] = useState(false);
  useEffect(() => setEditando(false), [cita?.id]);
  // En laptop o tablet, Snoop puede ver la semana completa.
  const [vista, setVista] = useState<'dia' | 'semana' | 'mes'>(() => (matchMedia('(min-width: 1024px)').matches ? 'semana' : 'dia'));
  const [recarga, setRecarga] = useState(0);
  const [barbero, setBarbero] = useState(barberoAbierto);
  barberoAbierto = barbero;

  const cargar = () => {
    setRecarga((n) => n + 1);
    // Al pasar varios días seguidos, solo cuenta la última respuesta pedida.
    const este = ++pedido.current;
    return api<DatosPanel>(conBarbero(`/api/agenda/panel?desde=${dia}`)).then((d) => {
      if (este !== pedido.current) return;
      // El servidor dice de quién es la agenda que mandó (él mismo, o el elegido por el administrador).
      if (d.barbero && d.barbero !== barberoAbierto) { barberoAbierto = d.barbero; setBarbero(d.barbero); }
      setDatos(d);
      setDiaDatos(dia);
      setError('');
      if (citaPedida) {
        const c = d.citas.find((x) => x.id === citaPedida);
        citaPedida = '';
        if (c) setCita(c);
      }
    }).catch((e) => { if (este === pedido.current) setError(e.message); });
  };
  useEffect(() => { cargar(); }, [dia, barbero]);
  // Las reservas llegan desde la página pública: al volver a la pestaña y cada minuto se trae lo nuevo.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') cargar(); };
    const cada = setInterval(alVolver, 60_000);
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(cada); document.removeEventListener('visibilitychange', alVolver); };
  }, [dia, barbero]);
  const varios = (datos?.barberos?.length ?? 0) > 1;
  const nombreAbierto = datos?.barberos?.find((b) => b.id === datos.barbero)?.nombre ?? '';
  const esAdmin = perfil.value?.rol === 'admin';

  const dias = useMemo(() => Array.from({ length: DIAS_AGENDA }, (_, i) => sumarDias(hoy, i)), [hoy]);
  const abierto = horarioDelDia(datos, dia);
  const especial = datos?.fechas?.find((f) => f.fecha === dia);
  const delDia = datos && diaDatos === dia ? datos : null;
  const activas = (delDia?.citas ?? []).filter((c) => ['pendiente', 'confirmada', 'completada'].includes(c.estado));
  const ingreso = activas.reduce((s, c) => s + Number(c.precio), 0);

  // Turnos de 45 min donde todavía cabe alguien (sin citas activas ni horarios apartados; lo que ya pasó no cuenta).
  // Siguen las horas de inicio del día si Snoop las tiene puestas.
  const libres = useMemo(() => {
    if (!datos || !delDia) return [];
    const fijos = especial ? (especial.turnos?.length ? especial.turnos : null) : datos.turnos?.[diaSemana(dia)];
    const turnos = fijos?.length || (especial && datos.turnos?.[diaSemana(dia)]?.length)
      ? turnosDeFecha(dia, new Map(datos.horario.map((h) => [h.dia, h])), datos.turnos ?? {}, new Map((datos.fechas ?? []).map((f) => [f.fecha, f])))
      : null;
    return turnosLibres({ dia, zona: ZONA, horario: abierto, turnos, ocupados: [...activas, ...datos.bloqueos] });
  }, [datos, delDia, dia, recarga]);
  const inicioDe = (x: Renglon) => (x.tipo === 'cita' ? x.c.inicio : x.tipo === 'bloqueo' ? x.b.inicio : x.l.inicio);

  // Citas, horarios apartados y espacios libres en una sola línea de tiempo.
  const linea = useMemo(() => {
    const l: Renglon[] = [
      ...(delDia?.citas ?? []).map((c) => ({ tipo: 'cita' as const, c })),
      ...(delDia?.bloqueos ?? []).map((b) => ({ tipo: 'bloqueo' as const, b })),
      ...libres.map((l) => ({ tipo: 'libre' as const, l })),
    ];
    return l.sort((a, z) => inicioDe(a).localeCompare(inicioDe(z)));
  }, [delDia, libres]);

  // Deslizar a los lados cambia de día, sin salirse de los días que se pueden agendar.
  const zonaDia = useRef<HTMLDivElement>(null);
  useDeslizar(zonaDia, {
    anterior: dia === hoy ? undefined : () => setDia(sumarDias(dia, -1)),
    siguiente: dia === dias[dias.length - 1] ? undefined : () => setDia(sumarDias(dia, 1)),
  });
  // La tira de días sigue al día elegido cuando queda fuera de la vista (se ve también el día anterior).
  const tira = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = tira.current;
    const el = t?.querySelector<HTMLElement>('.dia:has(input:checked)');
    if (!t || !el || !t.clientWidth) return;
    const caja = t.getBoundingClientRect();
    const d = el.getBoundingClientRect();
    if (d.left >= caja.left && d.right <= caja.right) return;
    t.scrollTo({ left: t.scrollLeft + d.left - caja.left - d.width - 24, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [dia, vista]);
  const agendarEn = (iso: string) => { setHoraNueva(hora24(iso)); setNuevo('cita'); };

  async function estado(c: CitaPanel, e: string) {
    try {
      const cobro = e === 'completada' ? { metodo: metodoCobro, propina: Number(propina) || 0 } : undefined;
      await api(`/api/agenda/citas/${c.id}`, { method: 'PATCH', json: { estado: e, cobro } });
      toast(e === 'cancelada' ? 'Cita cancelada. Le avisamos al cliente.' : e === 'completada' ? `Atendido · cobrado ${dinero(porCobrar(c) + (Number(propina) || 0))}` : `Marcada: ${ESTADO[e]}`);
      setCita(null);
      cargar();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function recordar(c: CitaPanel) {
    try {
      const r = await api<{ canal: string }>(`/api/agenda/citas/${c.id}/recordatorio`, { method: 'POST' });
      toast(r.canal === 'whatsapp' ? 'Recordatorio enviado por WhatsApp' : 'WhatsApp no salió; recordatorio enviado por correo');
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function borrarBloqueo(b: Bloqueo) {
    try {
      await api(conBarbero(`/api/agenda/bloqueos/${b.id}`), { method: 'DELETE' });
      toast('Horario liberado');
      cargar();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  // Un bloqueo de varios días muestra solo la parte de este día.
  const rangoEnDia = (b: Bloqueo) => {
    const iniDia = instante(dia, '00:00');
    const finDia = instante(sumarDias(dia, 1), '00:00');
    const todo = b.inicio <= iniDia && b.fin >= finDia;
    return todo ? 'Todo el día' : `${b.inicio < iniDia ? 'Desde antes' : horaCita(b.inicio)} – ${b.fin > finDia ? 'sigue' : horaCita(b.fin)}`;
  };

  return (
    <main class="pantalla">
      <Barra titulo={varios && nombreAbierto ? `Agenda de ${primerNombre(nombreAbierto)}` : 'Agenda'}>
        <button type="button" class="icon-btn tocable" aria-label="Avisos de citas nuevas" onClick={() => setAvisosAbierto(true)}>
          <Icono n="campana" />
        </button>
        <button type="button" class="icon-btn tocable" aria-label="Portafolio de trabajos" onClick={() => setPortafolio(true)}>
          <Icono n="camara" />
        </button>
        <button type="button" class="icon-btn tocable" aria-label="Opiniones de clientes" onClick={() => setOpiniones(true)}>
          <Icono n="estrella" />
        </button>
        <button type="button" class="icon-btn tocable" aria-label="Servicios y precios" onClick={() => setServiciosAbierto(true)}>
          <Icono n="tijeras" />
        </button>
        <button type="button" class="icon-btn tocable" aria-label="Horario semanal" onClick={() => setHorarioAbierto(true)}>
          <Icono n="reloj" />
        </button>
      </Barra>
      <div class={`contenido con-deslizar ${vista !== 'dia' ? 'con-semana' : ''} ${vista === 'mes' ? 'con-mes' : ''}`}>
        {varios && (
          <div class="chips selector-barbero" role="group" aria-label="Agenda de">
            {datos!.barberos!.map((b) => (
              <button key={b.id} type="button" class="chip tocable" aria-pressed={datos!.barbero === b.id} onClick={() => { if (b.id !== barbero) { setDatos(null); setBarbero(b.id); } }}>
                {datos!.barbero === b.id && <Icono n="check" />}{primerNombre(b.nombre)}
              </button>
            ))}
          </div>
        )}
        <div class="fila-vista">
        <div class="segmentado compacto selector-vista" role="group" aria-label="Vista">
          <button type="button" class="tocable" aria-pressed={vista === 'dia'} onClick={() => setVista('dia')}><Icono n="check" class="check" />Día</button>
          <button type="button" class="tocable solo-ancho" aria-pressed={vista === 'semana'} onClick={() => setVista('semana')}><Icono n="check" class="check" />Semana</button>
          <button type="button" class="tocable" aria-pressed={vista === 'mes'} onClick={() => setVista('mes')}><Icono n="check" class="check" />Mes</button>
        </div>
        {vista !== 'mes' && dia !== hoy && <button type="button" class={`btn tonal tocable ${vista === 'semana' ? 'solo-dia' : ''}`} onClick={() => setDia(hoy)}>Hoy</button>}
        </div>
        {vista === 'mes' && (
          <Mes dia={dia} hoy={hoy} recarga={recarga} barbero={barbero} onDia={(d) => { setDia(d); setVista('dia'); }} onCambiarDia={setDia} />
        )}
        {vista === 'semana' && (
          <Semana dia={dia} hoy={hoy} recarga={recarga} barbero={barbero} onCita={setCita} onDia={(d) => { setDia(d); setVista('dia'); }}
            onNueva={(d) => { setDia(d); setHoraNueva(''); setNuevo('cita'); }} onCambiarDia={setDia} />
        )}
        <div class={`vista-dia ${vista === 'mes' ? 'oculta' : ''}`} hidden={vista !== 'dia'}>
        <div class="dias" role="radiogroup" aria-label="Día" ref={tira}>
          {dias.map((d, i) => (
            <label key={d} class={`dia opcion tocable ${i === 0 ? 'hoy' : ''}`}>
              <input type="radio" name="dia-panel" value={d} checked={dia === d} onChange={() => setDia(d)} aria-label={diaLargo(d)} />
              <small>{i === 0 ? 'Hoy' : diaCorto(d)}</small>
              <b>{numDia(d)}</b>
              <span class={`punto ${datos?.porDia[d] ? '' : 'sin'}`} title={datos?.porDia[d] ? `${datos.porDia[d]} citas` : ''} />
            </label>
          ))}
        </div>

        <InvitarAvisos estado={avisos} onAbrir={() => setAvisosAbierto(true)} />
        {datos?.sinBarbero && <p class="aviso info">Aún nadie atiende citas. En Equipo, abre la cuenta de quien da los cortes y activa “Atiende citas”.</p>}
        {error && <p class="aviso error">{error}</p>}

        <div class="deslizable zona-dia" ref={zonaDia}>
        <div class="resumen-dia">
          <h1 class="title-m" style="margin:0" tabIndex={-1}>{dia === hoy ? 'Hoy, ' : ''}{diaLargo(dia).replace(/^\w+, /, (m) => (dia === hoy ? '' : m))}</h1>
          <span class="muted">{delDia && `${activas.length} ${activas.length === 1 ? 'cita' : 'citas'}`}{ingreso ? ` · ${dinero(ingreso)}` : ''}</span>
        </div>
        {datos && (
          <p class="horario-del-dia muted">
            <span>
              {especial ? <span class="etiqueta-especial">{especial.motivo || 'Horario especial'}</span> : null}
              {datos.precios?.[dia] ? <span class="etiqueta-especial">Precios especiales</span> : null}
              {abierto ? `Abierto ${hhmm(abierto.abre)} a ${hhmm(abierto.cierra)}` : 'Cerrado este día'}
            </span>
            {dia >= hoy && <button type="button" class="btn tocable cambiar-dia" onClick={() => setHorarioDia(true)}>Cambiar horario de este día</button>}
          </p>
        )}

        {!delDia && !error && <Cargando />}
        <div class="linea-dia">
          {linea.map((x) =>
            x.tipo === 'libre' ? (
              <button key={`libre-${x.l.inicio}`} type="button" class="bloque libre tocable" onClick={() => agendarEn(x.l.inicio)}
                aria-label={`Libre de ${horaCita(x.l.inicio)} a ${horaCita(x.l.fin)}. Agendar aquí`}>
                <span class="hr"><b>{hora24(x.l.inicio)}</b><small>{hora24(x.l.fin)}</small></span>
                <span class="txt"><b>Libre</b></span>
                <span class="agendar-aqui"><Icono n="mas" /> Agendar</span>
              </button>
            ) : x.tipo === 'cita' ? (
              <button key={x.c.id} type="button" class={`bloque tocable ${x.c.estado}`} onClick={() => setCita(x.c)}>
                <span class="hr"><b>{hora24(x.c.inicio)}</b><small>{hora24(x.c.fin)}</small></span>
                <span class="txt">
                  <b>{x.c.clientes.nombre}</b>
                  <small>{x.c.servicios.nombre} · {dinero(Number(x.c.precio))}</small>
                  {x.c.anticipo && x.c.anticipo.estado !== 'cancelado' && <span class={`etiqueta-pago ${x.c.anticipo.estado}`}>{ANTICIPO[x.c.anticipo.estado] ?? 'Anticipo'} · {dinero(x.c.anticipo.monto)}</span>}
                </span>
                <span class={`estado ${x.c.estado}`}>{ESTADO[x.c.estado]}</span>
              </button>
            ) : (
              <div key={x.b.id} class="bloque apartado">
                <span class="hr"><Icono n="candado" /></span>
                <span class="txt">
                  <b>{x.b.motivo || 'Apartado'}</b>
                  <small>{rangoEnDia(x.b)}</small>
                </span>
                <button type="button" class="icon-btn tocable" aria-label="Liberar horario" onClick={() => setQuitar(x.b)}><Icono n="basura" /></button>
              </div>
            ),
          )}
          {delDia && !linea.length && <p class="vacio">{abierto ? 'Sin citas este día.' : 'Día cerrado.'}</p>}
        </div>

        {!!delDia?.espera?.length && (
          <section class="card" style="display:grid;gap:8px;margin-top:16px" aria-label="Lista de espera">
            <b style="display:flex;gap:8px;align-items:center"><Icono n="espera" /> Lista de espera · {delDia.espera.length}</b>
            <small class="muted">Si cancelas o liberas un horario, les avisamos por correo solos.</small>
            {delDia.espera.map((e) => (
              <div key={e.id} class="item" style="padding:8px 0">
                <span class="txt"><b>{e.clientes.nombre}</b><small>{e.servicios.nombre}{e.estado === 'avisada' ? ' · Ya le avisamos' : ''}</small></span>
                <a class="icon-btn tocable" target="_blank" rel="noopener" aria-label={`WhatsApp a ${e.clientes.nombre}`}
                  href={`https://wa.me/${telefonoWhatsApp(e.clientes.telefono)}?text=${encodeURIComponent(`Hola ${e.clientes.nombre.split(' ')[0]}, te escribo de Renew Style: se liberó un lugar el ${diaLargo(dia).toLowerCase()}.`)}`}>
                  <Icono n="wa" />
                </a>
              </div>
            ))}
          </section>
        )}
        <p class="muted solo-tacto">Desliza a los lados para cambiar de día.</p>
        </div>
        </div>
      </div>

      <div class="fab-fijo" style="display:flex;gap:12px">
        <button type="button" class="fab tocable" onClick={() => setNuevo('apartar')}><Icono n="candado" /> Apartar</button>
        <button type="button" class="fab primario tocable" onClick={() => { setHoraNueva(''); setNuevo('cita'); }}><Icono n="mas" /> Cita</button>
      </div>

      <Hoja abierta={!!cita} onCerrar={() => setCita(null)} titulo={cita ? cita.clientes.nombre : ''}
        pie={cita && ['pendiente', 'confirmada'].includes(cita.estado) && (cobrando ? (
          <div class="cobro-cita">
            <div class="cobro-desglose">
              <span>Servicio <b>{dinero(Number(cita.precio))}</b></span>
              {anticipoPagado(cita) > 0 && <span>Anticipo pagado <b>− {dinero(anticipoPagado(cita))}</b></span>}
              <span class="por-cobrar">Por cobrar <b>{dinero(porCobrar(cita))}</b></span>
            </div>
            <div class="segmentado compacto" role="group" aria-label="Cómo pagó">
              {['Efectivo', 'Tarjeta', 'Transferencia'].map((m) => (
                <button key={m} type="button" class="tocable" aria-pressed={metodoCobro === m} onClick={() => setMetodoCobro(m)}><Icono n="check" class="check" />{m}</button>
              ))}
            </div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:end">
              <label class="campo"><span>Propina (opcional)</span>
                <input inputMode="decimal" value={propina} onInput={(e) => setPropina(e.currentTarget.value.replace(/[^0-9.]/g, ''))} placeholder="0" autocomplete="off" /></label>
              <button type="button" class="btn filled tocable" onClick={() => estado(cita, 'completada')}><Icono n="check" /> Cobrar {dinero(porCobrar(cita) + (Number(propina) || 0))}</button>
            </div>
          </div>
        ) : (
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button type="button" class="btn tonal tocable" onClick={() => estado(cita, 'no_asistio')}>No vino</button>
            <button type="button" class="btn filled tocable" onClick={() => setCobrando(true)}><Icono n="check" /> Atendido</button>
          </div>
        ))}>
        {cita && (
          <>
            <div class="boleto">
              <span class={`estado ${cita.estado}`}>{ESTADO[cita.estado]}</span>
              <span class="title-m">{diaLargoDe(cita.inicio)}</span>
              <span>{horaCita(cita.inicio)} – {horaCita(cita.fin)} · {cita.servicios.nombre}</span>
              <span class="muted">{dinero(Number(cita.precio))} · {cita.origen === 'web' ? 'Reservó en línea' : 'Agendada por ti'}</span>
              {cita.anticipo && cita.anticipo.estado !== 'cancelado' && (
                <span class={`etiqueta-pago ${cita.anticipo.estado}`} style="justify-self:start">
                  {ANTICIPO[cita.anticipo.estado] ?? 'Anticipo'} · {dinero(cita.anticipo.monto)}{cita.anticipo.estado === 'aprobado' ? ` · cobra ${dinero(Math.max(0, Number(cita.precio) - cita.anticipo.monto))} al terminar` : ''}
                </span>
              )}
              {cita.anticipo?.estado === 'aprobado' && cita.estado === 'cancelada' && <span class="aviso error" style="margin:0">Pagó anticipo y la cita está cancelada: reembolsa desde tu cuenta de Mercado Pago.</span>}
              {cita.notas && <span>“{cita.notas}”</span>}
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <a class="btn tonal tocable" href={`tel:+52${cita.clientes.telefono}`}><Icono n="telefono" /> Llamar</a>
              <a class="btn tonal tocable" target="_blank" rel="noopener"
                href={`https://wa.me/${telefonoWhatsApp(cita.clientes.telefono)}?text=${encodeURIComponent(`Hola ${cita.clientes.nombre.split(' ')[0]}, te escribo de Renew Style por tu cita del ${diaLargoDe(cita.inicio)} a las ${horaCita(cita.inicio)}.`)}`}>
                <Icono n="wa" /> WhatsApp
              </a>
            </div>
            <p class="muted" style="margin:0">{formatoTelefono(cita.clientes.telefono)}{cita.clientes.email ? ` · ${cita.clientes.email}` : ''}</p>
            <FichaCliente id={cita.cliente_id} />
            {['pendiente', 'confirmada'].includes(cita.estado) && (editando
              ? <CambiarHorario cita={cita} precios={datos?.precios ?? {}} horarioDe={(f) => horarioDelDia(datos, f)} onCerrar={() => setEditando(false)} onListo={(c) => { setCita({ ...cita, ...c }); setEditando(false); cargar(); }} />
              : <button type="button" class="btn tonal tocable" onClick={() => setEditando(true)}><Icono n="reloj" /> Cambiar servicio, hora o duración</button>)}
            {cita.estado === 'pendiente' && <button type="button" class="btn tocable" onClick={() => estado(cita, 'confirmada')}>Marcar confirmada</button>}
            {['pendiente', 'confirmada'].includes(cita.estado) && Date.parse(cita.inicio) > Date.now() && (
              <button type="button" class="btn tonal tocable" onClick={() => recordar(cita)}><Icono n="wa" /> Enviar recordatorio</button>
            )}
            {['pendiente', 'confirmada'].includes(cita.estado) && (
              <button type="button" class="btn tocable" style="color:var(--error)" onClick={() => setCancelar(cita)}>Cancelar cita</button>
            )}
          </>
        )}
      </Hoja>

      <Hoja abierta={!!nuevo} onCerrar={() => setNuevo(null)} titulo={nuevo === 'apartar' ? 'Apartar horario' : 'Nueva cita'}>
        {nuevo === 'cita' && <NuevaCita dia={dia} hora={horaNueva} onListo={() => { setNuevo(null); cargar(); }} />}
        {nuevo === 'apartar' && <Apartar dia={dia} abierto={abierto} onListo={() => { setNuevo(null); cargar(); }} />}
      </Hoja>

      <Hoja abierta={horarioAbierto} onCerrar={() => setHorarioAbierto(false)} titulo={varios && nombreAbierto ? `Horario de ${primerNombre(nombreAbierto)}` : 'Horario semanal'}>
        {horarioAbierto && datos && <Horario actual={datos.horario} turnos={datos.turnos ?? {}} fechas={(datos.fechas ?? []).filter((f) => f.fecha >= hoy)} precios={datos.precios ?? {}} onIrA={(f) => { setHorarioAbierto(false); setDia(f); setVista('dia'); setHorarioDia(true); }} onListo={() => { setHorarioAbierto(false); cargar(); }} />}
      </Hoja>

      <Hoja abierta={horarioDia} onCerrar={() => setHorarioDia(false)} titulo="Horario de este día">
        {horarioDia && datos && <HorarioDeUnDia dia={dia} especial={especial} semanal={datos.horario} turnos={datos.turnos ?? {}} precios={datos.precios?.[dia] ?? {}} esAdmin={esAdmin} onListo={() => { setHorarioDia(false); cargar(); }} />}
      </Hoja>

      <Hoja abierta={serviciosAbierto} onCerrar={() => setServiciosAbierto(false)} titulo="Servicios y precios">
        {serviciosAbierto && <Servicios barberos={datos?.barberos ?? []} esAdmin={esAdmin} />}
      </Hoja>

      <Hoja abierta={portafolio} onCerrar={() => setPortafolio(false)} titulo="Portafolio">
        {portafolio && <Portafolio />}
      </Hoja>

      <Hoja abierta={avisosAbierto} onCerrar={() => setAvisosAbierto(false)} titulo="Avisos de citas nuevas">
        {avisosAbierto && <AvisosCelular esAdmin={esAdmin} onCambio={setAvisos} />}
      </Hoja>

      <Hoja abierta={opiniones} onCerrar={() => setOpiniones(false)} titulo="Opiniones">
        {opiniones && <Opiniones />}
      </Hoja>

      <Confirmar abierta={!!quitar} titulo="¿Liberar este horario?" texto="Vuelve a quedar disponible para reservar." si="Liberar"
        onRespuesta={(ok) => { const b = quitar; setQuitar(null); if (ok && b) borrarBloqueo(b); }} />
      <Confirmar abierta={!!cancelar} titulo="¿Cancelar la cita?" peligro si="Cancelar cita" no="Conservar"
        texto={cancelar ? `${cancelar.clientes.nombre}, ${horaCita(cancelar.inicio)}. Si dejó correo, le avisamos.` : ''}
        onRespuesta={(ok) => { const c = cancelar; setCancelar(null); if (ok && c) estado(c, 'cancelada'); }} />
    </main>
  );
}

const DURACIONES = [15, 30, 45, 60, 75, 90, 120];

/** Cambiar el servicio, mover la cita a otra hora (u otro día) y alargarla o acortarla. */
function CambiarHorario({ cita, precios, horarioDe, onCerrar, onListo }: {
  cita: CitaPanel; precios: Record<string, Record<string, number>>; horarioDe: (dia: string) => HorarioFila | undefined; onCerrar: () => void;
  onListo: (c: Pick<CitaPanel, 'inicio' | 'fin' | 'precio' | 'servicio_id' | 'servicios'>) => void;
}) {
  const actual = Math.round((Date.parse(cita.fin) - Date.parse(cita.inicio)) / 60000);
  const [servicios, setServicios] = useState<Servicio[] | null>(null);
  const [servicio, setServicio] = useState(cita.servicio_id);
  useEffect(() => { api<Servicio[]>('/api/servicios').then(setServicios).catch(() => setServicios([])); }, []);
  const [fecha, setFecha] = useState(diaEn(new Date(cita.inicio), ZONA));
  const [hora, setHora] = useState(hora24(cita.inicio));
  const [duracion, setDuracion] = useState(actual);
  const [otra, setOtra] = useState(!DURACIONES.includes(actual));
  const [guardando, setGuardando] = useState(false);
  const inicio = fecha && /^\d{2}:\d{2}$/.test(hora) ? instante(fecha, hora) : '';
  const fin = inicio && duracion >= 5 ? new Date(Date.parse(inicio) + duracion * 60000).toISOString() : '';
  const otroServicio = servicio !== cita.servicio_id;
  const elegido = servicios?.find((x) => x.id === servicio);
  // Precio del servicio nuevo ese día (especial si lo hay); el servidor lo confirma al guardar.
  const precio = otroServicio && elegido ? precios[fecha]?.[elegido.id] ?? Number(elegido.precio) : Number(cita.precio);
  const sinCambios = inicio === new Date(cita.inicio).toISOString() && duracion === actual && !otroServicio;
  function elegir(x: Servicio) {
    setServicio(x.id);
    // Al cambiar de servicio, la duración pasa a ser la del servicio (se puede ajustar después).
    const m = x.id === cita.servicio_id ? actual : x.duracion_min;
    setDuracion(m);
    setOtra(!DURACIONES.includes(m));
  }
  // En el reloj de 12 horas es fácil pasar de 11:30 a.m. a "12:15 a.m." (medianoche): se avisa antes de guardar.
  const h = fecha ? horarioDe(fecha) : undefined;
  const finTxt = fin ? hora24(fin) : '';
  const fuera = !!inicio && !!fin && (!h || hora24(inicio) < hhmm(h.abre) || (finTxt !== '00:00' && finTxt > hhmm(h.cierra)) || diaEn(new Date(fin), ZONA) !== fecha);
  const [seguro, setSeguro] = useState(false);
  useEffect(() => setSeguro(false), [fecha, hora, duracion]);

  async function guardar(e: Event) {
    e.preventDefault();
    if (!(e.currentTarget as HTMLFormElement).reportValidity() || !inicio || !fin) return;
    if (fuera && !seguro) { setSeguro(true); return; }
    setGuardando(true);
    try {
      const r = await api<{ movida: boolean; encimaApartado: boolean; precio: number }>(`/api/agenda/citas/${cita.id}/horario`, { method: 'PATCH', json: { inicio, duracion_min: duracion, servicio_id: servicio } });
      toast(r.encimaApartado ? 'Cita cambiada. Ojo: queda encimada con un horario apartado.' : r.movida ? 'Cita cambiada. Avísale al cliente de la nueva hora.' : otroServicio ? `Ahora es ${elegido?.nombre ?? 'otro servicio'} · ${dinero(r.precio)}` : `Ahora dura ${duracionTxt(duracion)}`);
      onListo({ inicio, fin, precio: r.precio, servicio_id: servicio, servicios: otroServicio && elegido ? { nombre: elegido.nombre, duracion_min: elegido.duracion_min } : cita.servicios });
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form class="form" onSubmit={guardar} style="border:1px solid var(--outline-variant);border-radius:16px;padding:16px;grid-template-columns:minmax(0,1fr)">
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Servicio</legend>
        <div class="chips envolver">
          {servicios === null ? <span class="muted">Cargando servicios…</span> : (
            <>
              {/* El servicio actual siempre aparece, aunque ya no se ofrezca. */}
              {!servicios.some((x) => x.id === cita.servicio_id) && (
                <button type="button" class="chip tocable" aria-pressed={!otroServicio} onClick={() => { setServicio(cita.servicio_id); setDuracion(actual); setOtra(!DURACIONES.includes(actual)); }}>{!otroServicio && <Icono n="check" />}{cita.servicios.nombre}</button>
              )}
              {servicios.map((x) => (
                <button key={x.id} type="button" class="chip tocable" aria-pressed={servicio === x.id} onClick={() => elegir(x)}>{servicio === x.id && <Icono n="check" />}{x.nombre}</button>
              ))}
            </>
          )}
        </div>
      </fieldset>
      <div class="fila-2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)">
        <label class="campo"><span>Día</span><input type="date" style="min-width:0;width:100%" required value={fecha} onInput={(e) => setFecha(e.currentTarget.value)} /></label>
        <label class="campo"><span>Hora</span><input type="time" style="min-width:0;width:100%" required step={300} value={hora} onInput={(e) => setHora(e.currentTarget.value)} /></label>
      </div>
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Duración</legend>
        <div class="chips envolver">
          {DURACIONES.map((m) => (
            <button key={m} type="button" class="chip tocable" aria-pressed={!otra && duracion === m} onClick={() => { setOtra(false); setDuracion(m); }}>{!otra && duracion === m && <Icono n="check" />}{duracionTxt(m)}</button>
          ))}
          <button type="button" class="chip tocable" aria-pressed={otra} onClick={() => setOtra(true)}>{otra && <Icono n="check" />}Otra</button>
        </div>
      </fieldset>
      {otra && (
        <label class="campo"><span>Minutos</span>
          <input inputMode="numeric" required pattern="[0-9]+" value={String(duracion || '')} onInput={(e) => setDuracion(Number(e.currentTarget.value.replace(/\D/g, '')) || 0)} min={5} autocomplete="off" />
        </label>
      )}
      <p class="muted" style="margin:0">{fin ? `Queda de ${horaCita(inicio)} a ${horaCita(fin)} · ${duracionTxt(duracion)}` : 'Escribe cuántos minutos dura'}{duracion !== actual ? ` (antes ${duracionTxt(actual)})` : ''}. {otroServicio ? `Precio: ${dinero(precio)} (antes ${dinero(Number(cita.precio))}).` : 'El precio no cambia.'}</p>
      {fuera && <p class={`aviso ${seguro ? 'error' : 'info'}`} style="margin:0">{h ? `Queda fuera del horario de ese día (${hhmm(h.abre)} a ${hhmm(h.cierra)}).` : 'Ese día está cerrado.'} Revisa que la hora sea a.m. o p.m. como querías.</p>}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button type="button" class="btn tocable" onClick={onCerrar}>No cambiar</button>
        <button class="btn filled tocable" disabled={guardando || sinCambios || !fin || duracion < 5 || duracion > 600}>{guardando ? 'Guardando…' : fuera && seguro ? 'Guardar así' : 'Guardar'}</button>
      </div>
    </form>
  );
}

function NuevaCita({ dia, hora, onListo }: { dia: string; hora?: string; onListo: () => void }) {
  const [servicios, setServicios] = useState<Servicio[] | null>(null);
  const [servicio, setServicio] = useState('');
  const [libres, setLibres] = useState<string[] | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { api<Servicio[]>('/api/servicios').then((s) => { setServicios(s); setServicio(s[0]?.id ?? ''); }); }, []);
  useEffect(() => {
    if (!servicio) return;
    api<{ horarios: string[] }>(conBarbero(`/api/agenda/horarios?servicio=${servicio}&dia=${dia}`)).then((r) => setLibres(r.horarios)).catch(() => setLibres([]));
  }, [servicio, dia]);

  async function guardar(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    setGuardando(true);
    try {
      await api('/api/agenda/citas', {
        method: 'POST',
        json: { servicio_id: servicio, barbero_id: barberoAbierto || null, inicio: instante(dia, String(f.get('hora'))), nombre: f.get('nombre'), telefono: f.get('tel'), email: f.get('email'), notas: f.get('notas') },
      });
      toast('Cita agendada');
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form class="form" onSubmit={guardar}>
      <p class="muted" style="margin:0">{diaLargo(dia)}</p>
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Servicio</legend>
        <div class="chips" style="flex-wrap:wrap;overflow:visible;margin:0;padding:0">
          {servicios?.map((s) => (
            <button key={s.id} type="button" class="chip tocable" aria-pressed={servicio === s.id} onClick={() => setServicio(s.id)}>
              {servicio === s.id && <Icono n="check" />}{s.nombre} · {duracionTxt(s.duracion_min)}
            </button>
          ))}
        </div>
      </fieldset>
      <label class="campo">
        <span>Hora</span>
        <input name="hora" type="time" required step={300} defaultValue={hora || (libres?.[0] ? hora24(libres[0]) : '')} key={hora || (libres?.[0] ?? 'vacio')} />
        <small class="ayuda">{libres === null ? 'Buscando huecos…' : libres.length ? `Libres: ${libres.slice(0, 6).map(hora24).join(', ')}${libres.length > 6 ? '…' : ''}` : 'No hay huecos libres de este largo; puedes poner otra hora si no choca.'}</small>
      </label>
      <label class="campo"><span>Nombre del cliente</span><input name="nombre" required minLength={2} autocomplete="off" autocapitalize="words" enterKeyHint="next" /></label>
      <label class="campo"><span>Teléfono</span><input name="tel" type="tel" required inputMode="tel" autocomplete="off" placeholder="33 1234 5678" enterKeyHint="next" /></label>
      <label class="campo"><span>Correo (opcional)</span><input name="email" type="email" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} enterKeyHint="next" /></label>
      <label class="campo"><span>Notas</span><input name="notas" autocomplete="off" enterKeyHint="done" /></label>
      <button class="btn filled grande ancho tocable" disabled={guardando || !servicio}>{guardando ? 'Guardando…' : 'Agendar'}</button>
    </form>
  );
}

const MOTIVOS = ['Comida', 'Personal', 'Descanso', 'Vacaciones'];

function Apartar({ dia, abierto, onListo }: { dia: string; abierto?: HorarioFila; onListo: () => void }) {
  const [modo, setModo] = useState<'horas' | 'dia' | 'varios'>('horas');
  const [motivo, setMotivo] = useState('Comida');
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    let inicio: string, fin: string;
    if (modo === 'horas') { inicio = instante(dia, String(f.get('desde'))); fin = instante(dia, String(f.get('hasta'))); }
    else if (modo === 'dia') { inicio = instante(dia, '00:00'); fin = instante(sumarDias(dia, 1), '00:00'); }
    else { inicio = instante(String(f.get('del')), '00:00'); fin = instante(sumarDias(String(f.get('al')), 1), '00:00'); }
    if (fin <= inicio) return toast('El final debe ser después del inicio');
    setGuardando(true);
    try {
      const r = await api<{ citasDentro: number }>(conBarbero('/api/agenda/bloqueos'), { method: 'POST', json: { inicio, fin, motivo } });
      toast(r.citasDentro ? `Apartado. Ojo: ${r.citasDentro} ${r.citasDentro === 1 ? 'cita queda' : 'citas quedan'} dentro; cancélalas si no vas a atender.` : 'Horario apartado');
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form class="form" onSubmit={guardar}>
      <div class="segmentado compacto" role="group" aria-label="Cuánto tiempo">
        {([['horas', 'Unas horas'], ['dia', 'Todo el día'], ['varios', 'Varios días']] as const).map(([m, t]) => (
          <button key={m} type="button" class="tocable" aria-pressed={modo === m} onClick={() => setModo(m)}><Icono n="check" class="check" />{t}</button>
        ))}
      </div>
      {modo !== 'varios' && <p class="muted" style="margin:0">{diaLargo(dia)}</p>}
      {modo === 'horas' && (
        <div class="fila-2">
          <label class="campo"><span>Desde</span><input name="desde" type="time" required step={300} defaultValue="14:00" min={abierto ? hhmm(abierto.abre) : undefined} /></label>
          <label class="campo"><span>Hasta</span><input name="hasta" type="time" required step={300} defaultValue="15:00" /></label>
        </div>
      )}
      {modo === 'varios' && (
        <div class="fila-2">
          <label class="campo"><span>Del</span><input name="del" type="date" required defaultValue={dia} /></label>
          <label class="campo"><span>Al (incluido)</span><input name="al" type="date" required defaultValue={sumarDias(dia, 1)} /></label>
        </div>
      )}
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Motivo</legend>
        <div class="chips" style="flex-wrap:wrap;overflow:visible;margin:0;padding:0">
          {MOTIVOS.map((m) => (
            <button key={m} type="button" class="chip tocable" aria-pressed={motivo === m} onClick={() => setMotivo(m)}>{motivo === m && <Icono n="check" />}{m}</button>
          ))}
        </div>
      </fieldset>
      <p class="muted" style="margin:0;font-size:.875rem">Nadie podrá reservar en ese horario. Las citas que ya estén ahí no se cancelan solas.</p>
      <button class="btn filled grande ancho tocable" disabled={guardando}>{guardando ? 'Guardando…' : 'Apartar'}</button>
    </form>
  );
}

function Horario({ actual, turnos, fechas, precios, onIrA, onListo }: { actual: HorarioFila[]; turnos: Record<number, string[]>; fechas: HorarioFecha[]; precios: Record<string, Record<string, number>>; onIrA: (fecha: string) => void; onListo: () => void }) {
  const [dias, setDias] = useState(() =>
    SEMANA.map((_, d) => {
      const h = actual.find((x) => x.dia === d);
      const abre = h ? hhmm(h.abre) : '10:00';
      const cierra = h ? hhmm(h.cierra) : '19:00';
      return { dia: d, abierto: !!h, abre, cierra, turnos: turnosDelDia({ abre, cierra }, turnos[d]) };
    }),
  );
  const [nueva, setNueva] = useState<Record<number, string>>({});
  const [guardando, setGuardando] = useState(false);
  type Dia = (typeof dias)[number];
  const cambiar = (d: number, c: Partial<Dia>) => setDias((l) => l.map((x) => (x.dia === d ? { ...x, ...c } : x)));
  const cada = (x: Dia, min: number) => cambiar(x.dia, { turnos: turnosDelDia({ abre: x.abre, cierra: x.cierra }, null, min) });
  const dentro = (x: Dia) => x.turnos.filter((t) => t >= x.abre && t < x.cierra);

  function agregar(x: Dia) {
    const h = nueva[x.dia];
    if (!h) return;
    if (h < x.abre || h >= x.cierra) return toast(`Debe quedar entre ${x.abre} y ${x.cierra}`);
    cambiar(x.dia, { turnos: [...new Set([...x.turnos, h])].sort() });
    setNueva((n) => ({ ...n, [x.dia]: '' }));
  }

  function copiarATodos(x: Dia) {
    setDias((l) => l.map((y) => (y.abierto && y.dia !== x.dia ? { ...y, turnos: x.turnos.filter((t) => t >= y.abre && t < y.cierra) } : y)));
    toast('Horas copiadas a los demás días abiertos');
  }

  async function guardar() {
    const vacio = dias.find((d) => d.abierto && !dentro(d).length);
    if (vacio) return toast(`${SEMANA[vacio.dia]} no tiene horas de inicio`);
    setGuardando(true);
    try {
      await api(conBarbero('/api/agenda/horario'), { method: 'PUT', json: { dias: dias.filter((d) => d.abierto).map((d) => ({ dia: d.dia, abre: d.abre, cierra: d.cierra, turnos: dentro(d) })) } });
      toast('Horario guardado');
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  // Lunes primero, domingo al final.
  const orden = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div class="form">
      <p class="muted" style="margin:0;font-size:.875rem">Tus clientes solo pueden reservar a estas horas. Toca una hora para quitarla.</p>
      <div class="semana">
        {orden.map((d) => {
          const x = dias[d];
          return (
            <div class="fila" key={d}>
              <span class="title-m">{SEMANA[d]}</span>
              <label class="switch">
                <input type="checkbox" role="switch" checked={x.abierto} onChange={(e) => cambiar(d, { abierto: e.currentTarget.checked })} aria-label={`Abrir ${SEMANA[d]}`} />
                <span class="pista" />
              </label>
              {x.abierto && (
                <>
                  <div class="horas-dia">
                    <input type="time" step={900} value={x.abre} onInput={(e) => cambiar(d, { abre: e.currentTarget.value })} aria-label={`${SEMANA[d]} abre`} />
                    <span class="muted">a</span>
                    <input type="time" step={900} value={x.cierra} onInput={(e) => cambiar(d, { cierra: e.currentTarget.value })} aria-label={`${SEMANA[d]} cierra`} />
                  </div>
                  <div class="turnos" role="group" aria-label={`Horas de inicio del ${SEMANA[d].toLowerCase()}`}>
                    {dentro(x).map((t) => (
                      <button key={t} type="button" class="chip tocable" onClick={() => cambiar(d, { turnos: x.turnos.filter((y) => y !== t) })} aria-label={`Quitar ${horaCita(instante('2027-01-04', t))}`}>
                        {horaCita(instante('2027-01-04', t))}<Icono n="x" />
                      </button>
                    ))}
                    <span class="agregar-turno">
                      <input type="time" step={900} value={nueva[d] ?? ''} onInput={(e) => setNueva((n) => ({ ...n, [d]: e.currentTarget.value }))} aria-label={`Nueva hora del ${SEMANA[d].toLowerCase()}`} />
                      <button type="button" class="icon-btn tocable" aria-label="Agregar hora" onClick={() => agregar(x)}><Icono n="mas" /></button>
                    </span>
                  </div>
                  <div class="acciones-turno">
                    <button type="button" class="btn tocable" onClick={() => cada(x, 60)}>Cada hora</button>
                    <button type="button" class="btn tocable" onClick={() => cada(x, 45)}>Cada 45 min</button>
                    <button type="button" class="btn tocable" onClick={() => copiarATodos(x)}>Copiar a todos</button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <p class="muted" style="margin:0;font-size:.875rem">Para la comida o un pendiente, usa “Apartar” en el día que lo necesites. Para un día con otro horario o cerrado (festivos, vacaciones), entra a ese día y toca “Cambiar horario de este día”.</p>
      {fechas.length > 0 && (
        <section class="dias-especiales" aria-label="Días especiales">
          <b>Días especiales</b>
          {fechas.map((f) => (
            <button key={f.fecha} type="button" class="item tocable" onClick={() => onIrA(f.fecha)}>
              <span class="txt"><b>{diaLargo(f.fecha)}</b><small>{f.abre && f.cierra ? `${f.abre} a ${f.cierra}` : 'Cerrado'}{f.motivo ? ` · ${f.motivo}` : ''}{precios[f.fecha] ? ' · Precios especiales' : ''}</small></span>
              <Icono n="editar" />
            </button>
          ))}
        </section>
      )}
      <button type="button" class="btn filled grande ancho tocable" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar horario'}</button>
    </div>
  );
}

const MOTIVOS_DIA = ['Navidad', 'Año Nuevo', 'Día festivo', 'Vacaciones'];

/** Otro horario o cerrado solo para una fecha. El horario de la semana no cambia. */
function HorarioDeUnDia({ dia, especial, semanal, turnos, precios, esAdmin, onListo }: {
  dia: string; especial?: HorarioFecha; semanal: HorarioFila[]; turnos: Record<number, string[]>; precios: Record<string, number>; esAdmin: boolean; onListo: () => void;
}) {
  // Precios especiales de este día (toda la barbería, solo el administrador). Vacío = precio normal.
  const [servicios, setServicios] = useState<ServicioPanel[] | null>(null);
  const [especiales, setEspeciales] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(precios).map(([id, p]) => [id, String(p)])));
  const [conPrecios, setConPrecios] = useState(Object.keys(precios).length > 0);
  useEffect(() => { if (esAdmin) api<ServicioPanel[]>('/api/agenda/servicios').then((l) => setServicios(l.filter((x) => x.activo))).catch(() => setServicios([])); }, []);
  const preciosAGuardar = () => {
    if (!conPrecios || modo === 'cerrado') return {};
    const r: Record<string, number> = {};
    for (const [id, v] of Object.entries(especiales)) if (v.trim() !== '' && servicios?.some((x) => x.id === id)) r[id] = Number(v);
    return r;
  };
  // Subir o bajar todos los precios un porcentaje de una vez (redondeado a $10).
  const ajustarTodos = (pct: number) => setEspeciales(Object.fromEntries((servicios ?? []).map((x) => [x.id, String(Math.round((Number(x.precio) * (1 + pct / 100)) / 10) * 10)])));
  const normal = semanal.find((h) => h.dia === diaSemana(dia));
  const [modo, setModo] = useState<'otro' | 'cerrado'>(especial && !especial.abre ? 'cerrado' : 'otro');
  const [abre, setAbre] = useState(especial?.abre ?? (normal ? hhmm(normal.abre) : '10:00'));
  const [cierra, setCierra] = useState(especial?.cierra ?? (normal ? hhmm(normal.cierra) : '19:00'));
  const [motivo, setMotivo] = useState(especial?.motivo ?? '');
  // Horas de inicio: las que ya tenía el día especial, o la misma separación que su día de la semana.
  const [horas, setHoras] = useState<string[]>(() => especial?.turnos?.length ? especial.turnos : []);
  const [nueva, setNueva] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [quitar, setQuitar] = useState(false);
  const cada = separacionTurnos(turnos[diaSemana(dia)]);
  const sugeridas = turnosDeFecha(dia, new Map(), turnos, new Map([[dia, { fecha: dia, abre, cierra }]]));
  const lista = (horas.length ? horas : sugeridas).filter((t) => t >= abre && t < cierra);

  function agregar() {
    if (!nueva) return;
    if (nueva < abre || nueva >= cierra) return toast(`Debe quedar entre ${abre} y ${cierra}`);
    setHoras([...new Set([...lista, nueva])].sort());
    setNueva('');
  }

  async function guardar() {
    if (modo === 'otro' && cierra <= abre) return toast('Debe cerrar después de abrir');
    if (modo === 'otro' && !lista.length) return toast('Deja al menos una hora para reservar');
    const nuevos = esAdmin ? preciosAGuardar() : null;
    if (nuevos && Object.values(nuevos).some((p) => !(p >= 0 && p < 100000))) return toast('Revisa los precios');
    setGuardando(true);
    try {
      const r = await api<{ citasFuera: number }>(conBarbero(`/api/agenda/fechas/${dia}`), {
        method: 'PUT', json: modo === 'cerrado' ? { cerrado: true, motivo } : { abre, cierra, turnos: horas.length ? lista : undefined, motivo },
      });
      // Solo si cambiaron (o si cierra y tenía), para no tocar la tabla de más.
      if (nuevos && JSON.stringify(nuevos) !== JSON.stringify(precios)) await api(`/api/agenda/precios/${dia}`, { method: 'PUT', json: { precios: nuevos } });
      toast(r.citasFuera
        ? `Guardado. Ojo: ${r.citasFuera} ${r.citasFuera === 1 ? 'cita queda' : 'citas quedan'} fuera de este horario; muévelas o cancélalas.`
        : modo === 'cerrado' ? 'Listo, ese día queda cerrado' : 'Horario de este día guardado');
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function volverANormal() {
    setGuardando(true);
    try {
      await api(conBarbero(`/api/agenda/fechas/${dia}`), { method: 'DELETE' });
      if (esAdmin && Object.keys(precios).length) await api(`/api/agenda/precios/${dia}`, { method: 'PUT', json: { precios: {} } });
      toast('Este día vuelve a su horario normal');
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div class="form">
      <p class="muted" style="margin:0">{diaLargo(dia)}</p>
      <p class="muted" style="margin:0;font-size:.875rem">
        Solo cambia este día. {normal ? `Normalmente abres de ${hhmm(normal.abre)} a ${hhmm(normal.cierra)}.` : 'Normalmente este día está cerrado.'}
      </p>
      <div class="segmentado compacto" role="group" aria-label="Este día">
        <button type="button" class="tocable" aria-pressed={modo === 'otro'} onClick={() => setModo('otro')}><Icono n="check" class="check" />Otro horario</button>
        <button type="button" class="tocable" aria-pressed={modo === 'cerrado'} onClick={() => setModo('cerrado')}><Icono n="check" class="check" />Cerrado</button>
      </div>
      {modo === 'otro' && (
        <>
          <div class="fila-2">
            <label class="campo"><span>Abre</span><input type="time" step={900} required value={abre} onInput={(e) => { setAbre(e.currentTarget.value); setHoras([]); }} /></label>
            <label class="campo"><span>Cierra</span><input type="time" step={900} required value={cierra} onInput={(e) => { setCierra(e.currentTarget.value); setHoras([]); }} /></label>
          </div>
          <div class="turnos turnos-dia" role="group" aria-label="Horas para reservar este día">
            {lista.map((t) => (
              <button key={t} type="button" class="chip tocable" onClick={() => setHoras(lista.filter((y) => y !== t))} aria-label={`Quitar ${horaCita(instante(dia, t))}`}>
                {horaCita(instante(dia, t))}<Icono n="x" />
              </button>
            ))}
            <span class="agregar-turno">
              <input type="time" step={900} value={nueva} onInput={(e) => setNueva(e.currentTarget.value)} aria-label="Nueva hora" />
              <button type="button" class="icon-btn tocable" aria-label="Agregar hora" onClick={agregar}><Icono n="mas" /></button>
            </span>
          </div>
          <small class="muted">Tus clientes pueden reservar a estas horas{horas.length ? '' : ` (una cada ${cada} min, como el resto de la semana)`}. Toca una para quitarla.</small>
          {esAdmin && (
            <section class="precios-dia" aria-labelledby="precios-dia-t">
              <label class="relleno">
                <span class="switch"><input type="checkbox" role="switch" checked={conPrecios} onChange={(e) => setConPrecios(e.currentTarget.checked)} /><span class="pista" /></span>
                <span><b id="precios-dia-t">Precios especiales este día</b><small>Para toda la barbería. Tus clientes lo ven al elegir este día.</small></span>
              </label>
              {conPrecios && !servicios && <div class="esqueleto" style="min-height:96px" />}
              {conPrecios && servicios && (
                <>
                  <div class="chips" style="flex-wrap:wrap;overflow:visible;margin:0;padding:0" role="group" aria-label="Ajustar todos">
                    {[10, 20, 30].map((p) => <button key={p} type="button" class="chip tocable" onClick={() => ajustarTodos(p)}>+{p}% a todos</button>)}
                    <button type="button" class="chip tocable" onClick={() => setEspeciales({})}>Precio normal</button>
                  </div>
                  {servicios.map((x) => (
                    <label key={x.id} class="campo precio-dia">
                      <span>{x.nombre} <small class="muted">· normal {dinero(Number(x.precio))}</small></span>
                      <input inputMode="decimal" autocomplete="off" placeholder={String(Number(x.precio))} value={especiales[x.id] ?? ''}
                        onInput={(e) => setEspeciales({ ...especiales, [x.id]: e.currentTarget.value.replace(/[^\d.]/g, '') })} />
                    </label>
                  ))}
                  <small class="muted">Deja vacío el que se queda con su precio normal. Las citas que ya estaban conservan su precio.</small>
                </>
              )}
            </section>
          )}
        </>
      )}
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Motivo (lo ven tus clientes)</legend>
        <div class="chips" style="flex-wrap:wrap;overflow:visible;margin:0 0 8px;padding:0">
          {MOTIVOS_DIA.map((m) => (
            <button key={m} type="button" class="chip tocable" aria-pressed={motivo === m} onClick={() => setMotivo(motivo === m ? '' : m)}>{motivo === m && <Icono n="check" />}{m}</button>
          ))}
        </div>
        <input type="text" maxLength={60} value={motivo} onInput={(e) => setMotivo(e.currentTarget.value)} placeholder="Ej. Nochebuena" aria-label="Motivo" />
      </fieldset>
      {modo === 'cerrado' && <p class="muted" style="margin:0;font-size:.875rem">Nadie podrá reservar este día. Las citas que ya estén no se cancelan solas.</p>}
      <button type="button" class="btn filled grande ancho tocable" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar este día'}</button>
      {especial && <button type="button" class="btn outlined grande ancho tocable" disabled={guardando} onClick={() => setQuitar(true)}>Volver al horario normal</button>}
      <Confirmar abierta={quitar} titulo="¿Volver al horario normal?" texto={`${normal ? `Este día abrirá de ${hhmm(normal.abre)} a ${hhmm(normal.cierra)}, como siempre.` : 'Este día quedará cerrado, como siempre.'}${esAdmin && Object.keys(precios).length ? ' Los precios también vuelven a los normales.' : ''}`} si="Volver al normal"
        onRespuesta={(ok) => { setQuitar(false); if (ok) volverANormal(); }} />
    </div>
  );
}

function Servicios({ barberos, esAdmin }: { barberos: BarberoPanel[]; esAdmin: boolean }) {
  const [lista, setLista] = useState<ServicioPanel[] | null>(null);
  const [editar, setEditar] = useState<ServicioPanel | 'nuevo' | null>(null);
  const cargar = () => api<ServicioPanel[]>('/api/agenda/servicios').then(setLista).catch((e) => toast(e.message));
  useEffect(() => { cargar(); }, []);

  async function guardar(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    // Quién lo hace: todos marcados = lo hacen todos (también los barberos que entren después).
    const quienes = barberos.filter((b) => f.get(`hace-${b.id}`) === 'on').map((b) => b.id);
    if (barberos.length > 1 && !quienes.length) return toast('Marca al menos a un barbero');
    const datos = {
      nombre: f.get('nombre'), precio: Number(f.get('precio')), duracion_min: Number(f.get('duracion')), descripcion: f.get('descripcion'), activo: f.get('activo') === 'on',
      ...(barberos.length > 1 ? { barberos: quienes.length === barberos.length ? null : quienes } : {}),
    };
    try {
      if (editar === 'nuevo') await api('/api/agenda/servicios', { method: 'POST', json: datos });
      else await api(`/api/agenda/servicios/${editar!.id}`, { method: 'PATCH', json: datos });
      toast('Servicio guardado');
      setEditar(null);
      cargar();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  if (editar) {
    const s = editar === 'nuevo' ? null : editar;
    return (
      <form class="form" onSubmit={guardar}>
        <label class="campo"><span>Nombre</span><input name="nombre" required minLength={2} defaultValue={s?.nombre} autocomplete="off" /></label>
        <div class="fila-2">
          <label class="campo"><span>Precio</span><input name="precio" required inputMode="decimal" defaultValue={s ? String(s.precio) : ''} autocomplete="off" /></label>
          <label class="campo"><span>Duración (min)</span><input name="duracion" required inputMode="numeric" pattern="[0-9]+" defaultValue={s ? String(s.duracion_min) : '45'} autocomplete="off" /></label>
        </div>
        <label class="campo"><span>Descripción</span><input name="descripcion" defaultValue={s?.descripcion ?? ''} autocomplete="off" /></label>
        <label class="relleno">
          <span class="switch"><input type="checkbox" role="switch" name="activo" defaultChecked={s ? s.activo : true} /><span class="pista" /></span>
          <span>Se puede reservar</span>
        </label>
        {barberos.length > 1 && (
          <fieldset class="campo" style="border:0;padding:0;margin:0">
            <legend class="label-l muted" style="margin-bottom:8px">Quién lo hace</legend>
            {barberos.map((b) => (
              <label key={b.id} class="relleno">
                <span class="switch"><input type="checkbox" role="switch" name={`hace-${b.id}`} defaultChecked={!s?.barberos?.length || s.barberos.includes(b.id)} /><span class="pista" /></span>
                <span>{b.nombre}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button type="button" class="btn tonal tocable" onClick={() => setEditar(null)}>Volver</button>
          <button class="btn filled tocable">Guardar</button>
        </div>
      </form>
    );
  }

  return (
    <>
      {!lista && <Cargando />}
      <div class="lista">
        {lista?.map((s) => (
          <button key={s.id} type="button" class={`item tocable ${s.activo ? '' : 'cancelada'}`} disabled={!esAdmin} onClick={() => setEditar(s)}>
            <span class="txt"><b>{s.nombre}</b><small>{duracionTxt(s.duracion_min)}{s.activo ? '' : ' · No se ofrece'}{barberos.length > 1 && s.barberos?.length ? ` · Solo ${listaNombres(barberos.filter((b) => s.barberos!.includes(b.id)).map((b) => primerNombre(b.nombre)))}` : ''}</small></span>
            <b class="num">{dinero(Number(s.precio))}</b>
          </button>
        ))}
      </div>
      {esAdmin ? (
        <>
          <button type="button" class="btn tonal ancho tocable" onClick={() => setEditar('nuevo')}><Icono n="mas" /> Agregar servicio</button>
          <AjustesLealtad />
          <AjustesAnticipo />
        </>
      ) : <p class="muted" style="margin:0;font-size:.875rem">Los precios y servicios los cambia el administrador.</p>}
    </>
  );
}


interface Ficha {
  lealtad: Lealtad | null;
  id: string; notas: string; visitas: number; faltas: number; gastado: number; sin_correos: boolean;
  anticipo?: 'siempre' | 'nunca' | null; faltasAnticipo?: number;
  historial: { inicio: string; estado: string; servicio: string; calificacion: number | null }[];
}

/** Historial y notas del cliente (estilo, alergias, cómo le gusta). */
export function FichaCliente({ id }: { id: string }) {
  const [f, setF] = useState<Ficha | null>(null);
  const [notas, setNotas] = useState('');
  useEffect(() => { api<Ficha>(`/api/agenda/clientes/${id}`).then((x) => { setF(x); setNotas(x.notas); }).catch(() => {}); }, [id]);
  if (!f) return null;
  async function guardar() {
    if (notas === f!.notas) return;
    try {
      await api(`/api/agenda/clientes/${id}`, { method: 'PATCH', json: { notas } });
      setF({ ...f!, notas });
      toast('Notas guardadas');
    } catch (e) {
      toast((e as Error).message);
    }
  }
  async function canjear() {
    try {
      const l = await api<Lealtad>(`/api/agenda/clientes/${id}/canjear`, { method: 'POST' });
      setF({ ...f!, lealtad: l });
      toast(`Premio canjeado: ${f!.lealtad!.premio}`);
    } catch (e) {
      toast((e as Error).message);
    }
  }
  async function marcarAnticipo(v: 'siempre' | 'nunca' | null) {
    try {
      await api(`/api/agenda/clientes/${id}`, { method: 'PATCH', json: { anticipo: v } });
      setF({ ...f!, anticipo: v });
      toast(v === 'siempre' ? 'A este cliente siempre se le pedirá anticipo' : v === 'nunca' ? 'A este cliente nunca se le pedirá anticipo' : 'Anticipo según las reglas');
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const pasadas = f.historial.filter((h) => Date.parse(h.inicio) < Date.now());
  const marca = f.anticipo ?? null;
  return (
    <section class="card" style="display:grid;gap:8px" aria-label="Historial del cliente">
      <div style="display:flex;gap:16px;flex-wrap:wrap">
        <span><b>{f.visitas}</b> <span class="muted">{f.visitas === 1 ? 'visita' : 'visitas'}</span></span>
        {f.faltas > 0 && <span style="color:var(--error)"><b>{f.faltas}</b> {f.faltas === 1 ? 'falta' : 'faltas'}</span>}
        <span><b>{dinero(f.gastado)}</b> <span class="muted">en total</span></span>
      </div>
      {pasadas[0] && (
        <small class="muted">
          Última: {diaLargoDe(pasadas[0].inicio)} · {pasadas[0].servicio}{pasadas[0].calificacion ? ` · ${'★'.repeat(pasadas[0].calificacion)}` : ''}
        </small>
      )}
      {f.lealtad?.activa && <TarjetaLealtad l={f.lealtad} onCanjear={canjear} />}
      {f.historial.length > 1 && (
        <details class="historial-cliente">
          <summary>Historial ({f.historial.length}{f.historial.length === 10 ? '+' : ''})</summary>
          <ul>
            {f.historial.map((h) => (
              <li key={h.inicio}>
                <span>{diaLargoDe(h.inicio).replace(/^\w+, /, '')} · {h.servicio}</span>
                <span class={`estado ${h.estado}`}>{ESTADO[h.estado] ?? h.estado}{h.calificacion ? ` ${'★'.repeat(h.calificacion)}` : ''}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div style="display:grid;gap:4px">
        <small class="muted">Anticipo al reservar en línea{f.faltasAnticipo ? ` · ${f.faltasAnticipo} ${f.faltasAnticipo === 1 ? 'falta o cancelación' : 'faltas o cancelaciones'}` : ''}</small>
        <div class="segmentado compacto" role="group" aria-label="Anticipo para este cliente">
          {([[null, 'Según reglas'], ['siempre', 'Siempre'], ['nunca', 'Nunca']] as const).map(([v, t]) => (
            <button key={t} type="button" class="tocable" aria-pressed={marca === v} onClick={() => marca !== v && marcarAnticipo(v)}><Icono n="check" class="check" />{t}</button>
          ))}
        </div>
      </div>
      <label class="campo">
        <span>Notas del cliente</span>
        <textarea value={notas} onInput={(e) => setNotas(e.currentTarget.value)} onBlur={guardar} placeholder="Corte, degradado, alergias, cómo le gusta…" maxLength={1000} style="min-height:72px" />
      </label>
    </section>
  );
}

interface DatosOpiniones {
  promedio: number | null; total: number; porEstrellas: number[];
  recientes: { calificacion: number; comentario: string; creado: string; cliente: string; servicio: string; inicio: string }[];
}

function Opiniones() {
  const [d, setD] = useState<DatosOpiniones | null>(null);
  useEffect(() => { api<DatosOpiniones>('/api/agenda/opiniones').then(setD).catch((e) => toast(e.message)); }, []);
  if (!d) return <Cargando />;
  if (!d.total) return <p class="vacio">Aún no hay calificaciones. Llegan solas por correo unas horas después de cada cita.</p>;
  const max = Math.max(...d.porEstrellas, 1);
  return (
    <>
      <div style="display:flex;align-items:center;gap:20px">
        <div style="text-align:center">
          <b style="font-size:2.5rem;line-height:1">{d.promedio!.toFixed(1)}</b>
          <div style="color:var(--primary)">{'★'.repeat(Math.round(d.promedio!))}</div>
          <small class="muted">{d.total} {d.total === 1 ? 'opinión' : 'opiniones'}</small>
        </div>
        <div style="flex:1;display:grid;gap:4px">
          {[5, 4, 3, 2, 1].map((n) => (
            <div key={n} style="display:flex;align-items:center;gap:8px;font-size:.8125rem">
              <span style="width:12px">{n}</span>
              <span style="flex:1;height:8px;border-radius:4px;background:var(--surface-container-highest);overflow:hidden">
                <span style={`display:block;height:100%;width:${(d.porEstrellas[n - 1] / max) * 100}%;background:var(--primary)`} />
              </span>
              <span class="muted" style="width:24px;text-align:end">{d.porEstrellas[n - 1]}</span>
            </div>
          ))}
        </div>
      </div>
      <div class="lista">
        {d.recientes.map((o, i) => (
          <div class="item" key={i}>
            <span class="txt">
              <b><span style="color:var(--primary)">{'★'.repeat(o.calificacion)}</span> {o.cliente}</b>
              <small>{o.servicio} · {diaLargoDe(o.inicio)}</small>
              {o.comentario && <small style="color:var(--on-surface)">“{o.comentario}”</small>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Ajustes de la tarjeta de lealtad (cuántos cortes y qué premio). */
function AjustesLealtad() {
  const [l, setL] = useState<Pick<Lealtad, 'activa' | 'meta' | 'premio'> | null>(null);
  useEffect(() => { api<Pick<Lealtad, 'activa' | 'meta' | 'premio'>>('/api/agenda/lealtad').then(setL).catch(() => {}); }, []);
  if (!l) return null;
  async function guardar(e: Event) {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    try {
      await api('/api/agenda/lealtad', { method: 'PUT', json: { activa: f.get('activa') === 'on', sellos: Number(f.get('sellos')), premio: f.get('premio') } });
      toast('Tarjeta de lealtad guardada');
    } catch (err) {
      toast((err as Error).message);
    }
  }
  return (
    <form class="form card" onSubmit={guardar} style="margin-top:8px">
      <b style="display:flex;gap:8px;align-items:center"><Icono n="regalo" /> Tarjeta de lealtad</b>
      <div class="fila-2">
        <label class="campo"><span>Cortes</span><input name="sellos" required inputMode="numeric" pattern="[0-9]+" defaultValue={String(l.meta)} autocomplete="off" /></label>
        <label class="campo"><span>Premio</span><input name="premio" required minLength={3} maxLength={60} defaultValue={l.premio} autocomplete="off" /></label>
      </div>
      <label class="relleno">
        <span class="switch"><input type="checkbox" role="switch" name="activa" defaultChecked={l.activa} /><span class="pista" /></span>
        <span>Activa (se ve en la ficha y en la página de la cita)</span>
      </label>
      <button class="btn tonal tocable">Guardar tarjeta</button>
    </form>
  );
}

/** Anticipo con Mercado Pago al reservar: apagado, porcentaje del servicio o monto fijo. */
function AjustesAnticipo() {
  const [a, setA] = useState<{ activo: boolean; tipo: 'porcentaje' | 'monto'; valor: number; minutos: number; para: 'todos' | 'reglas'; nuevos: boolean; faltas: number; mercadoPago: boolean; cuentaMp?: { nickname: string; prueba: boolean; pais: string } | null } | null>(null);
  const [tipo, setTipo] = useState<'porcentaje' | 'monto'>('porcentaje');
  const [para, setPara] = useState<'todos' | 'reglas'>('reglas');
  useEffect(() => { api<NonNullable<typeof a>>('/api/agenda/anticipo').then((x) => { setA(x); setTipo(x.tipo); setPara(x.para ?? 'reglas'); }).catch(() => {}); }, []);
  if (!a) return null;
  async function guardar(e: Event) {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    try {
      await api('/api/agenda/anticipo', { method: 'PUT', json: {
        activo: f.get('activo') === 'on', tipo, valor: Number(f.get('valor')), minutos: Number(f.get('minutos')),
        para, nuevos: para === 'todos' ? a!.nuevos : f.get('nuevos') === 'on', faltas: para === 'todos' ? a!.faltas : Number(f.get('faltas') || 0),
      } });
      toast(f.get('activo') === 'on' ? 'Anticipo activado' : 'Anticipo guardado (apagado)');
    } catch (err) {
      toast((err as Error).message);
    }
  }
  return (
    <form class="form card" onSubmit={guardar} style="margin-top:8px">
      <b style="display:flex;gap:8px;align-items:center"><Icono n="candado" /> Anticipo con Mercado Pago</b>
      <small class="muted">Al reservar en línea, el cliente paga una parte para apartar. Si no paga a tiempo, el horario se libera solo.</small>
      {!a.mercadoPago && <p class="aviso info" style="margin:0">Mercado Pago aún no está conectado. Pide a soporte que lo active para cobrar anticipos.</p>}
      {a.mercadoPago && a.cuentaMp && (
        <small class="muted">Mercado Pago conectado · {a.cuentaMp.nickname}{a.cuentaMp.prueba ? ' · modo de prueba: los pagos no son reales' : ' · cobros reales'}</small>
      )}
      {a.mercadoPago && !a.cuentaMp && <p class="aviso error" style="margin:0">Mercado Pago rechazó la conexión. Pide a soporte que la revise.</p>}
      <div class="segmentado compacto" role="group" aria-label="Tipo de anticipo">
        <button type="button" class="tocable" aria-pressed={tipo === 'porcentaje'} onClick={() => setTipo('porcentaje')}><Icono n="check" class="check" />Porcentaje</button>
        <button type="button" class="tocable" aria-pressed={tipo === 'monto'} onClick={() => setTipo('monto')}><Icono n="check" class="check" />Monto fijo</button>
      </div>
      <div class="fila-2">
        <label class="campo"><span>{tipo === 'porcentaje' ? 'Porcentaje (%)' : 'Monto ($)'}</span>
          <input key={tipo} name="valor" required inputMode="numeric" pattern="[0-9]+" defaultValue={String(tipo === a.tipo ? a.valor : tipo === 'porcentaje' ? 50 : 100)} autocomplete="off" /></label>
        <label class="campo"><span>Minutos para pagar</span><input name="minutos" required inputMode="numeric" pattern="[0-9]+" defaultValue={String(a.minutos)} autocomplete="off" /></label>
      </div>
      <small class="muted">¿A quién se le pide?</small>
      <div class="segmentado compacto" role="group" aria-label="A quién se le pide anticipo">
        <button type="button" class="tocable" aria-pressed={para === 'reglas'} onClick={() => setPara('reglas')}><Icono n="check" class="check" />Nuevos y con faltas</button>
        <button type="button" class="tocable" aria-pressed={para === 'todos'} onClick={() => setPara('todos')}><Icono n="check" class="check" />A todos</button>
      </div>
      {para === 'reglas' && (
        <>
          <label class="relleno">
            <span class="switch"><input type="checkbox" role="switch" name="nuevos" defaultChecked={a.nuevos} /><span class="pista" /></span>
            <span>Clientes nuevos (sin visitas atendidas)</span>
          </label>
          <label class="campo"><span>Clientes con tantas faltas o cancelaciones (0 = no)</span>
            <input name="faltas" required inputMode="numeric" pattern="[0-9]+" defaultValue={String(a.faltas)} autocomplete="off" /></label>
        </>
      )}
      <small class="muted">En la ficha de cada cliente puedes marcar “Siempre” o “Nunca”, y eso gana sobre estas reglas.</small>
      <label class="relleno">
        <span class="switch"><input type="checkbox" role="switch" name="activo" defaultChecked={a.activo} disabled={!a.mercadoPago} /><span class="pista" /></span>
        <span>Pedir anticipo al reservar en línea</span>
      </label>
      <button class="btn tonal tocable">Guardar anticipo</button>
    </form>
  );
}

// ---------------------------------------------------------------- Vista de semana (laptop)

const minutos = (hhmmTxt: string) => { const [h, m] = hhmmTxt.split(':').map(Number); return h * 60 + m; };
const ALTO_HORA = 56; // px por hora

/** Semana de lunes a domingo en rejilla de horas. ← y → cambian de semana; clic en un hueco agenda ahí. */
function Semana({ dia, hoy, recarga, barbero, onCita, onDia, onNueva, onCambiarDia }: {
  dia: string; hoy: string; recarga: number; barbero: string;
  onCita: (c: CitaPanel) => void; onDia: (d: string) => void; onNueva: (d: string) => void; onCambiarDia: (d: string) => void;
}) {
  const lunes = sumarDias(dia, -((diaSemana(dia) + 6) % 7));
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const [d, setD] = useState<DatosPanel | null>(null);
  useEffect(() => {
    setD(null);
    api<DatosPanel>(conBarbero(`/api/agenda/panel?desde=${lunes}&hasta=${dias[6]}`)).then(setD).catch((e) => toast(e.message));
  }, [lunes, recarga, barbero]);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); onCambiarDia(sumarDias(lunes, -7)); }
      if (e.key === 'ArrowRight') { e.preventDefault(); onCambiarDia(sumarDias(lunes, 7)); }
      if (e.key.toLowerCase() === 't') { e.preventDefault(); onCambiarDia(hoy); }
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [lunes, hoy]);

  const zona = useRef<HTMLElement>(null);
  useDeslizar(zona, { anterior: () => onCambiarDia(sumarDias(lunes, -7)), siguiente: () => onCambiarDia(sumarDias(lunes, 7)) });

  const horario = dias.map((x) => horarioDelDia(d, x)).filter((h): h is HorarioFila => !!h);
  // La rejilla abarca el horario y también cualquier cita que quede fuera de él, para que ninguna se esconda.
  const deCitas = (d?.citas ?? []).flatMap((c) => [minutos(hora24(c.inicio)), diaEn(new Date(c.fin), ZONA) === diaEn(new Date(c.inicio), ZONA) ? minutos(hora24(c.fin)) : 1440]);
  const desdeMin = Math.floor(Math.min(...(horario.length ? horario.map((h) => minutos(h.abre)) : [600]), ...deCitas) / 60) * 60;
  const hastaMin = Math.ceil(Math.max(...(horario.length ? horario.map((h) => minutos(h.cierra)) : [1140]), ...deCitas) / 60) * 60;
  const horas = Array.from({ length: (hastaMin - desdeMin) / 60 }, (_, i) => desdeMin / 60 + i);
  const y = (iso: string) => ((minutos(hora24(iso)) - desdeMin) / 60) * ALTO_HORA;
  const alto = (a: string, z: string) => Math.max(22, ((Date.parse(z) - Date.parse(a)) / 3600e3) * ALTO_HORA - 2);
  const delDia = (iso: string) => diaEn(new Date(iso), ZONA);
  const ahora = new Date();
  const ahoraY = ((minutos(hora24(ahora.toISOString())) - desdeMin) / 60) * ALTO_HORA;
  const mesDe = (x: string) => new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(`${x}T12:00:00Z`));
  const titulo = dias[0].slice(0, 7) === dias[6].slice(0, 7)
    ? `${numDia(dias[0])} – ${numDia(dias[6])} de ${mesDe(dias[6])} ${dias[6].slice(0, 4)}`
    : `${numDia(dias[0])} de ${mesDe(dias[0])} – ${numDia(dias[6])} de ${mesDe(dias[6])} ${dias[6].slice(0, 4)}`;
  const activas = (d?.citas ?? []).filter((c) => ['pendiente', 'confirmada', 'completada'].includes(c.estado));

  return (
    <section class="semana-agenda deslizable" aria-label="Semana" ref={zona}>
      <header class="semana-cab">
        <div class="semana-nav">
          <button type="button" class="icon-btn tocable" aria-label="Semana anterior" aria-keyshortcuts="ArrowLeft" onClick={() => onCambiarDia(sumarDias(lunes, -7))}><Icono n="atras" /></button>
          <button type="button" class="btn tonal tocable" onClick={() => onCambiarDia(hoy)} aria-keyshortcuts="t">Hoy <kbd>T</kbd></button>
          <button type="button" class="icon-btn tocable" aria-label="Semana siguiente" aria-keyshortcuts="ArrowRight" style="transform:scaleX(-1)" onClick={() => onCambiarDia(sumarDias(lunes, 7))}><Icono n="atras" /></button>
          <h1 class="title-m" tabIndex={-1}>{titulo}</h1>
        </div>
        <span class="muted">{activas.length} citas · {dinero(activas.reduce((n, c) => n + Number(c.precio), 0))}</span>
      </header>
      <div class="semana-rejilla" style={`--horas:${horas.length};--alto-hora:${ALTO_HORA}px`}>
        <div class="semana-esquina" />
        {dias.map((x) => (
          <button key={x} type="button" class={`semana-dia-cab tocable ${x === hoy ? 'hoy' : ''}`} onClick={() => onDia(x)} aria-label={`Ver ${diaLargo(x)}`}>
            <small>{diaCorto(x)}</small><b>{numDia(x)}</b>
          </button>
        ))}
        <div class="semana-horas">{horas.map((h) => <span key={h}>{`${String(h).padStart(2, '0')}:00`}</span>)}</div>
        {dias.map((x) => {
          const hd = horarioDelDia(d, x);
          return (
            <div key={x} class={`semana-col ${x === hoy ? 'hoy' : ''} ${hd ? '' : 'cerrado'}`}
              onClick={(e) => { if (e.target === e.currentTarget && hd && x >= hoy) onNueva(x); }} title={hd ? 'Clic para agendar este día' : 'Cerrado'}>
              {hd && <div class="semana-abierto" style={`top:${((minutos(hd.abre) - desdeMin) / 60) * ALTO_HORA}px;height:${((minutos(hd.cierra) - minutos(hd.abre)) / 60) * ALTO_HORA}px`} />}
              {(d?.bloqueos ?? []).filter((b) => delDia(b.inicio) <= x && delDia(b.fin) >= x).map((b) => {
                const ini = delDia(b.inicio) < x ? 0 : y(b.inicio);
                const fin = delDia(b.fin) > x ? horas.length * ALTO_HORA : y(b.fin);
                return <div key={b.id} class="semana-bloqueo" style={`top:${Math.max(0, ini)}px;height:${Math.max(18, fin - ini)}px`}><Icono n="candado" />{b.motivo || 'Apartado'}</div>;
              })}
              {(d?.citas ?? []).filter((c) => delDia(c.inicio) === x).map((c) => (
                <button key={c.id} type="button" class={`semana-cita tocable ${c.estado}${alto(c.inicio, c.fin) < 40 ? ' corta' : ''}`} style={`top:${y(c.inicio)}px;height:${alto(c.inicio, c.fin)}px`} onClick={() => onCita(c)}
                  aria-label={`${hora24(c.inicio)} ${c.clientes.nombre}, ${c.servicios.nombre}, ${ESTADO[c.estado]}`}>
                  <b>{hora24(c.inicio)} {c.clientes.nombre.split(' ')[0]}</b>
                  <small>{c.servicios.nombre}</small>
                </button>
              ))}
              {x === hoy && ahoraY > 0 && ahoraY < horas.length * ALTO_HORA && <div class="semana-ahora" style={`top:${ahoraY}px`} aria-hidden="true" />}
            </div>
          );
        })}
      </div>
      {!d && <Cargando />}
      <p class="muted semana-ayuda">Clic en una cita para verla, en un día vacío para agendar, en la fecha para ver el día. Teclas: ← → cambian de semana, T vuelve a hoy.</p>
    </section>
  );
}


// ---------------------------------------------------------------- Vista de mes

const MAX_EN_CELDA = 3;

/** Mes completo de lunes a domingo. En cada día: citas, cobro esperado y si cierra; tocar un día abre su agenda. */
function Mes({ dia, hoy, recarga, barbero, onDia, onCambiarDia }: {
  dia: string; hoy: string; recarga: number; barbero: string; onDia: (d: string) => void; onCambiarDia: (d: string) => void;
}) {
  const primero = `${dia.slice(0, 7)}-01`;
  const sigMes = (x: string, n: number) => { const [a, m] = x.split('-').map(Number); const t = a * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`; };
  const ultimo = sumarDias(sigMes(primero, 1), -1);
  const desde = sumarDias(primero, -((diaSemana(primero) + 6) % 7));
  const hasta = sumarDias(ultimo, (7 - diaSemana(ultimo)) % 7);
  const celdas: string[] = [];
  for (let x = desde; x <= hasta; x = sumarDias(x, 1)) celdas.push(x);
  const [d, setD] = useState<DatosPanel | null>(null);
  useEffect(() => {
    setD(null);
    api<DatosPanel>(conBarbero(`/api/agenda/panel?desde=${desde}&hasta=${hasta}`)).then(setD).catch((e) => toast(e.message));
  }, [desde, recarga, barbero]);
  const irA = (x: string) => onCambiarDia(x.slice(0, 7) === hoy.slice(0, 7) ? hoy : x);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); irA(sigMes(primero, -1)); }
      if (e.key === 'ArrowRight') { e.preventDefault(); irA(sigMes(primero, 1)); }
      if (e.key.toLowerCase() === 't') { e.preventDefault(); onCambiarDia(hoy); }
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [primero, hoy]);

  const delDia = (iso: string) => diaEn(new Date(iso), ZONA);
  const esActiva = (c: CitaPanel) => ['pendiente', 'confirmada', 'completada'].includes(c.estado);
  const zona = useRef<HTMLElement>(null);
  useDeslizar(zona, { anterior: () => irA(sigMes(primero, -1)), siguiente: () => irA(sigMes(primero, 1)) });
  const porDia = new Map<string, CitaPanel[]>();
  for (const c of d?.citas ?? []) { const k = delDia(c.inicio); porDia.set(k, [...(porDia.get(k) ?? []), c]); }
  const delMes = (d?.citas ?? []).filter((c) => esActiva(c) && delDia(c.inicio) >= primero && delDia(c.inicio) <= ultimo);
  const mes = capital(new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${primero}T12:00:00Z`)));
  const titulos = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  return (
    <section class="mes-agenda deslizable" aria-label="Mes" ref={zona}>
      <header class="semana-cab">
        <div class="semana-nav">
          <button type="button" class="icon-btn tocable" aria-label="Mes anterior" aria-keyshortcuts="ArrowLeft" onClick={() => irA(sigMes(primero, -1))}><Icono n="atras" /></button>
          <button type="button" class="btn tonal tocable" onClick={() => onCambiarDia(hoy)} aria-keyshortcuts="t">Hoy <kbd>T</kbd></button>
          <button type="button" class="icon-btn tocable" aria-label="Mes siguiente" aria-keyshortcuts="ArrowRight" style="transform:scaleX(-1)" onClick={() => irA(sigMes(primero, 1))}><Icono n="atras" /></button>
          <h1 class="title-m" tabIndex={-1}>{mes}</h1>
        </div>
        <span class="muted">{delMes.length} {delMes.length === 1 ? 'cita' : 'citas'}{delMes.length ? ` · ${dinero(delMes.reduce((n, c) => n + Number(c.precio), 0))}` : ''}</span>
      </header>
      <div class="mes-rejilla" role="grid" aria-label={mes}>
        {titulos.map((t) => <div key={t} class="mes-titulo" role="columnheader">{t}</div>)}
        {celdas.map((x) => {
          const citas = porDia.get(x) ?? [];
          const activas = citas.filter(esActiva);
          const hd = d ? horarioDelDia(d, x) : true;
          const especial = d?.fechas?.find((f) => f.fecha === x);
          const apartado = (d?.bloqueos ?? []).some((b) => delDia(b.inicio) <= x && delDia(b.fin) >= x);
          const total = activas.reduce((n, c) => n + Number(c.precio), 0);
          const fuera = x.slice(0, 7) !== primero.slice(0, 7);
          const etiqueta = `${diaLargo(x)}: ${activas.length ? `${activas.length} ${activas.length === 1 ? 'cita' : 'citas'}` : hd ? 'sin citas' : 'cerrado'}`;
          return (
            <button key={x} type="button" role="gridcell" class={`mes-dia tocable ${x === hoy ? 'hoy' : ''} ${fuera ? 'fuera' : ''} ${x < hoy ? 'pasado' : ''} ${hd ? '' : 'cerrado'}`}
              onClick={() => onDia(x)} aria-label={etiqueta} aria-current={x === dia ? 'date' : undefined}>
              <span class="mes-num">
                <b>{numDia(x)}</b>
                {apartado && <Icono n="candado" class="mes-candado" />}
              </span>
              {!hd && d && <small class="mes-cerrado">{especial?.motivo || 'Cerrado'}</small>}
              {activas.length > 0 && <span class="mes-cuenta">{activas.length}<span class="mes-cuenta-txt"> {activas.length === 1 ? 'cita' : 'citas'}</span></span>}
              <span class="mes-lista">
                {activas.slice(0, MAX_EN_CELDA).map((c) => (
                  <small key={c.id} class={`mes-cita ${c.estado}`}>{hora24(c.inicio)} {primerNombre(c.clientes.nombre)}</small>
                ))}
                {activas.length > MAX_EN_CELDA && <small class="muted">+{activas.length - MAX_EN_CELDA} más</small>}
              </span>
              {total > 0 && <small class="mes-total">{dinero(total)}</small>}
            </button>
          );
        })}
      </div>
      {!d && <Cargando />}
      <p class="muted semana-ayuda">Toca un día para ver su agenda. <span class="solo-tacto">Desliza a los lados para cambiar de mes.</span><span class="solo-teclas">Teclas: ← → cambian de mes, T vuelve a hoy.</span></p>
    </section>
  );
}
