import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Cita, Estado, Horario, Miembro, Servicio } from '../../shared/tipos';
import { ETIQUETA_ESTADO } from '../../shared/tipos';
import { sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { formatoTelefono } from '../../shared/telefono';
import { api, esAdmin, yo } from '../api';
import { dinero, duracion, fechaCorta, fechaLarga, hora } from '../formato';
import { Cargando, Dialogo, Icono, Interruptor, avisar } from '../components/ui';
import { HorasAgrupadas } from '../components/Horas';

export type MiembroConServicios = Miembro & { servicios: string[] };
type Bloqueo = { id: string; miembro_id: string | null; inicio: string; fin: string; motivo: string | null };
type Datos = { citas: Cita[]; bloqueos: Bloqueo[] };

let cacheEquipo: MiembroConServicios[] | null = null;
export function useEquipo(recargar = 0) {
  const [e, setE] = useState<MiembroConServicios[] | null>(cacheEquipo);
  useEffect(() => {
    api<MiembroConServicios[]>('/api/p/equipo').then((r) => { cacheEquipo = r; setE(r); });
  }, [recargar]);
  return e;
}
export const olvidarEquipo = () => (cacheEquipo = null);

let cacheServicios: Servicio[] | null = null;
function useServicios(activo = true) {
  const [s, setS] = useState<Servicio[]>(cacheServicios ?? []);
  useEffect(() => { if (activo) api<Servicio[]>('/api/p/servicios').then((r) => { cacheServicios = r.filter((x) => x.activo); setS(cacheServicios); }); }, [activo]);
  return s;
}

const iniciales = (n: string) => n.replace(/\(.*?\)/g, '').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const Avatar = ({ m, chico }: { m: Pick<Miembro, 'nombre' | 'color'>; chico?: boolean }) => (
  <span class="avatar" style={{ background: m.color, ...(chico ? { width: 28, height: 28, fontSize: '.75rem' } : {}) }} aria-hidden="true">{iniciales(m.nombre)}</span>
);
const corto = (n: string) => n.replace(/\s*\(.*?\)/g, '');

export function TarjetaCita({ c, equipo, zona, abrir }: { c: Cita; equipo: MiembroConServicios[] | null; zona: string; abrir: () => void }) {
  const m = equipo?.find((x) => x.id === c.miembro_id);
  return (
    <button class={`cita tocable ${c.estado}`} onClick={abrir}>
      <span class="h">{hora(c.inicio, zona)}</span>
      <span class="crece">
        <b>{c.cliente}</b>
        <small class="tenue cita-detalle">
          {m && <span class="cita-quien"><i style={{ background: m.color }} aria-hidden="true" />{corto(m.nombre)}</span>}
          <span>{c.servicio}{c.origen === 'en_linea' ? ' · en línea' : ''}</span>
        </small>
      </span>
      <span class={`etiqueta e-${c.estado}`}>{ETIQUETA_ESTADO[c.estado]}</span>
    </button>
  );
}

async function guardarCita(id: string, cambios: Record<string, unknown>) {
  return api<Cita>(`/api/p/citas/${id}`, { method: 'PUT', json: cambios });
}

export function DetalleCita({ cita, equipo, alCerrar, alCambiar }: { cita: Cita | null; equipo: MiembroConServicios[] | null; alCerrar: () => void; alCambiar: () => void }) {
  const [modo, setModo] = useState<'acciones' | 'cobrar' | 'mover' | 'cancelar'>('acciones');
  const [metodo, setMetodo] = useState('efectivo');
  const [propina, setPropina] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setModo('acciones'); setPropina(''); }, [cita?.id]);
  if (!cita) return <Dialogo abierto={false} alCerrar={alCerrar} titulo="">{null}</Dialogo>;
  const { negocio } = yo.value!;
  const zona = negocio.zona;
  const m = equipo?.find((x) => x.id === cita.miembro_id);
  const cambiar = async (cambios: { estado?: Estado; metodo?: string; propina?: number; inicio?: string }) => {
    setOcupado(true);
    try {
      await guardarCita(cita.id, cambios);
      const antes = cita.estado;
      if (cambios.estado === 'falta') avisar('Marcada como "No vino"', { texto: 'Deshacer', fn: () => guardarCita(cita.id, { estado: antes }).then(alCambiar) });
      else avisar(cambios.estado === 'atendida' ? 'Listo: cobro registrado en finanzas' : cambios.inicio ? 'Cita movida' : cambios.estado === 'cancelada' ? 'Cita cancelada' : 'Cita actualizada');
      alCambiar();
      alCerrar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  const activa = cita.estado === 'pendiente' || cita.estado === 'confirmada';
  const tel = cita.telefono;
  const canales = [negocio.avisos_cliente?.correo && cita.correo ? 'correo' : null, negocio.avisos_cliente?.whatsapp && tel ? 'WhatsApp' : null].filter(Boolean);
  return (
    <Dialogo abierto={!!cita} alCerrar={alCerrar} titulo={cita.cliente}>
      <div class="fila"><span class={`etiqueta e-${cita.estado}`}>{ETIQUETA_ESTADO[cita.estado]}</span>{cita.origen === 'en_linea' && <span class="etiqueta">Reservó en línea</span>}</div>
      <div class="ficha-cita">
        <div><Icono n="content_cut" /><span><b>{cita.servicio}</b> · {dinero(cita.precio)}</span></div>
        <div><Icono n="schedule" /><span>{fechaLarga(diaEn(new Date(cita.inicio), zona))}<br />{hora(cita.inicio, zona)} a {hora(cita.fin, zona)}</span></div>
        {m && <div><Avatar m={m} chico /><span>con {corto(m.nombre)}</span></div>}
      </div>
      {cita.notas && <p class="aviso chico">{cita.notas}</p>}
      {(tel || cita.correo) && (
        <div class="fila">
          {tel && <a class="boton tonal" href={`https://wa.me/52${tel}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
          {tel && <a class="boton contorno" href={`tel:${tel}`}><Icono n="call" /> {formatoTelefono(tel)}</a>}
          {cita.correo && <a class="boton texto" href={`mailto:${cita.correo}`}><Icono n="mail" /> Correo</a>}
        </div>
      )}
      {activa && modo === 'acciones' && (
        <div class="acciones-cita">
          <div class="dos">
            {cita.estado === 'pendiente' && <button class="boton contorno" disabled={ocupado} onClick={() => cambiar({ estado: 'confirmada' })}><Icono n="check" /> Marcar confirmada</button>}
            <button class="boton contorno" disabled={ocupado} onClick={() => setModo('mover')}><Icono n="event_repeat" /> Mover</button>
            <button class="boton contorno" disabled={ocupado} onClick={() => cambiar({ estado: 'falta' })}><Icono n="person_off" /> No vino</button>
            <button class="boton peligro" disabled={ocupado} onClick={() => setModo('cancelar')}><Icono n="event_busy" /> Cancelar cita</button>
          </div>
          <button class="boton grande ancho" disabled={ocupado} onClick={() => setModo('cobrar')}><Icono n="payments" /> Atendida y cobrar</button>
        </div>
      )}
      {modo === 'cancelar' && (
        <div class="columna confirmar">
          <p style={{ margin: 0 }}><b>¿Cancelar la cita de {cita.cliente.split(' ')[0]}?</b><br />
            <span class="tenue chico">{canales.length ? `Se le avisará por ${canales.join(' y ')}. Esto no se puede deshacer.` : 'No tiene correo ni WhatsApp registrado, así que no se le avisará.'}</span></p>
          <div class="dos">
            <button class="boton contorno" onClick={() => setModo('acciones')}>No, regresar</button>
            <button class="boton peligro-lleno" disabled={ocupado} onClick={() => cambiar({ estado: 'cancelada' })}>Sí, cancelar</button>
          </div>
        </div>
      )}
      {modo === 'cobrar' && (
        <div class="columna">
          <Cobro metodo={metodo} setMetodo={setMetodo} propina={propina} setPropina={setPropina} />
          <div class="dos">
            <button class="boton contorno" onClick={() => setModo('acciones')}>Atrás</button>
            <button class="boton" disabled={ocupado} onClick={() => cambiar({ estado: 'atendida', metodo, propina: Number(propina) || 0 })}>Registrar {dinero(cita.precio + (Number(propina) || 0))}</button>
          </div>
        </div>
      )}
      {modo === 'mover' && <Mover cita={cita} alElegir={(inicio) => cambiar({ inicio })} alCancelar={() => setModo('acciones')} />}
    </Dialogo>
  );
}

function Cobro({ metodo, setMetodo, propina, setPropina }: { metodo: string; setMetodo: (m: string) => void; propina: string; setPropina: (p: string) => void }) {
  return (
    <>
      <div class="segmentado" role="group" aria-label="Método de pago">
        {[['efectivo', 'Efectivo', 'payments'], ['tarjeta', 'Tarjeta', 'credit_card'], ['transferencia', 'Transferencia', 'account_balance']].map(([id, t, i]) => (
          <button type="button" aria-pressed={metodo === id} onClick={() => setMetodo(id)}><Icono n={i} /> {t}</button>
        ))}
      </div>
      <div class="columna" style={{ gap: 6 }}>
        <span class="chico" style={{ fontWeight: 600 }}>Propina</span>
        <div class="chips">
          {['0', '20', '50', '100'].map((p) => <button type="button" class="chip" aria-pressed={(propina || '0') === p} onClick={() => setPropina(p)}>{p === '0' ? 'Sin propina' : dinero(Number(p))}</button>)}
          <input class="propina-otra" type="number" inputMode="decimal" min="0" placeholder="Otra" aria-label="Otra propina" value={['0', '20', '50', '100', ''].includes(propina) ? '' : propina} onInput={(e) => setPropina((e.target as HTMLInputElement).value)} />
        </div>
      </div>
    </>
  );
}

/** Tira de días: hoy y las próximas semanas, con punto si hay citas. */
function TiraDias({ dia, setDia, desde, n = 21, conCitas }: { dia: string; setDia: (d: string) => void; desde: string; n?: number; conCitas?: Set<string> }) {
  const zona = yo.value!.negocio.zona;
  const hoy = diaEn(new Date(), zona);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [dia]);
  return (
    <div class="dias" role="group" aria-label="Día" ref={ref}>
      {Array.from({ length: n }, (_, i) => sumarDias(desde, i)).map((d) => {
        const f = new Date(`${d}T12:00:00Z`);
        return (
          <button type="button" class="dia" aria-pressed={d === dia} onClick={() => setDia(d)} aria-label={fechaLarga(d)}>
            <small>{d === hoy ? 'hoy' : new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' }).format(f).replace('.', '')}</small>
            <b>{f.getUTCDate()}</b>
            <i class={conCitas?.has(d) ? 'punto' : 'punto sin'} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

function Mover({ cita, alElegir, alCancelar }: { cita: Cita; alElegir: (iso: string) => void; alCancelar: () => void }) {
  const zona = yo.value!.negocio.zona;
  const hoy = diaEn(new Date(), zona);
  const [dia, setDia] = useState(diaEn(new Date(cita.inicio), zona));
  const [libres, setLibres] = useState<string[] | null>(null);
  useEffect(() => {
    setLibres(null);
    if (cita.servicio_id) api<{ libres: string[] }>(`/api/p/libres?servicio=${cita.servicio_id}&miembro=${cita.miembro_id}&dia=${dia}&ignorar=${cita.id}`).then((r) => setLibres(r.libres));
    else setLibres([]);
  }, [dia]);
  return (
    <div class="columna">
      <TiraDias dia={dia} setDia={setDia} desde={dia < hoy ? dia : hoy} />
      {!libres ? <Cargando /> : libres.length ? <HorasAgrupadas libres={libres} zona={zona} alElegir={alElegir} destacarPrimera={false} /> : <p class="tenue">Sin horarios libres ese día.</p>}
      <button class="boton contorno" onClick={alCancelar}>Atrás</button>
    </div>
  );
}

type Cliente = { cliente: string; telefono: string | null; correo: string | null; visitas: number };
/** Nombre o teléfono con sugerencias de clientes que ya vinieron. */
function CampoCliente({ f, setF, requerido = true }: { f: { cliente: string; telefono: string; correo: string }; setF: (x: Partial<{ cliente: string; telefono: string; correo: string }>) => void; requerido?: boolean }) {
  const [sug, setSug] = useState<Cliente[]>([]);
  const [abierto, setAbierto] = useState(false);
  const buscar = (q: string) => {
    if (q.trim().length < 2) return setSug([]);
    api<Cliente[]>(`/api/p/clientes?q=${encodeURIComponent(q)}`).then(setSug).catch(() => setSug([]));
  };
  useEffect(() => { const t = setTimeout(() => buscar(f.cliente), 250); return () => clearTimeout(t); }, [f.cliente]);
  return (
    <div class="columna" style={{ gap: 8, position: 'relative' }}>
      <label class="campo">Cliente
        <input value={f.cliente} onInput={(e) => { setF({ cliente: (e.target as HTMLInputElement).value }); setAbierto(true); }} onBlur={() => setTimeout(() => setAbierto(false), 150)} autocomplete="off" placeholder={requerido ? 'Nombre' : 'Nombre (opcional)'} required={requerido} />
      </label>
      {abierto && sug.length > 0 && (
        <div class="sugerencias" role="listbox">
          {sug.map((s) => (
            <button type="button" role="option" class="item" onMouseDown={(e) => e.preventDefault()} onClick={() => { setF({ cliente: s.cliente, telefono: s.telefono ?? '', correo: s.correo ?? '' }); setAbierto(false); }}>
              <span class="crece"><b>{s.cliente}</b><br /><small class="tenue">{s.telefono ? formatoTelefono(s.telefono) : s.correo ?? ''}</small></span>
              <small class="tenue">{s.visitas} {s.visitas === 1 ? 'visita' : 'visitas'}</small>
            </button>
          ))}
        </div>
      )}
      <div class="dos">
        <label class="campo">Teléfono<input type="tel" inputMode="tel" value={f.telefono} onInput={(e) => setF({ telefono: (e.target as HTMLInputElement).value })} placeholder="10 dígitos" /></label>
        <label class="campo">Correo<input type="email" value={f.correo} onInput={(e) => setF({ correo: (e.target as HTMLInputElement).value })} /></label>
      </div>
    </div>
  );
}

function ChipsServicio({ servicios, valor, alElegir }: { servicios: Servicio[]; valor: string; alElegir: (id: string) => void }) {
  return (
    <div class="servicios-chips" role="group" aria-label="Servicio">
      {servicios.map((s) => (
        <button type="button" class="chip-servicio" aria-pressed={valor === s.id} onClick={() => alElegir(s.id)}>
          <b>{s.nombre}</b><small>{duracion(s.duracion)} · {dinero(s.precio)}</small>
        </button>
      ))}
    </div>
  );
}

function ChipsProfesional({ quienes, valor, alElegir }: { quienes: MiembroConServicios[]; valor: string; alElegir: (id: string) => void }) {
  return (
    <div class="chips" role="group" aria-label="Con quién">
      {quienes.map((m) => <button type="button" class="chip" aria-pressed={valor === m.id} onClick={() => alElegir(m.id)}><Avatar m={m} chico /> {corto(m.nombre)}</button>)}
    </div>
  );
}

export type Inicial = { dia: string; miembro?: string; inicio?: string };

type PasoCita = 'servicio' | 'quien' | 'cuando' | 'cliente';

export function NuevaCita({ abierta, alCerrar, alCrear, inicial }: { abierta: boolean; alCerrar: () => void; alCrear: () => void; inicial: Inicial }) {
  const { negocio, miembro } = yo.value!;
  const admin = esAdmin();
  const equipo = useEquipo();
  const servicios = useServicios(abierta);
  const hoy = diaEn(new Date(), negocio.zona);
  const vacio = { servicio: '', miembro: admin ? '' : miembro.id, dia: hoy, inicio: '', cliente: '', telefono: '', correo: '', notas: '', avisar: true };
  const [f, setF] = useState(vacio);
  const [paso, setPaso] = useState<PasoCita>('servicio');
  const [pedida, setPedida] = useState<string | null>(null);
  const [libres, setLibres] = useState<string[] | null>(null);
  const [choque, setChoque] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!abierta) return;
    setF({ ...vacio, dia: inicial.dia, miembro: inicial.miembro ?? vacio.miembro });
    setPedida(inicial.inicio ?? null);
    setChoque(null);
    setPaso('servicio');
  }, [abierta, inicial.dia, inicial.miembro, inicial.inicio]);
  useEffect(() => {
    setLibres(null);
    if (f.servicio && f.miembro) api<{ libres: string[] }>(`/api/p/libres?servicio=${f.servicio}&miembro=${f.miembro}&dia=${f.dia}`).then((r) => {
      setLibres(r.libres);
      // Llegó desde un hueco de la rejilla y ese horario cabe: se salta directo a los datos del cliente.
      if (pedida && r.libres.includes(pedida)) { setF((x) => ({ ...x, inicio: pedida })); setPaso((p) => (p === 'cuando' ? 'cliente' : p)); }
    });
  }, [f.servicio, f.miembro, f.dia]);
  const puedenHacer = (id: string) => (equipo ?? []).filter((m) => m.activo && m.atiende && m.servicios.includes(id) && (admin || m.id === miembro.id));
  const quienes = f.servicio ? puedenHacer(f.servicio) : [];
  const elegirServicio = (id: string) => {
    const puede = puedenHacer(id);
    const sigue = puede.some((m) => m.id === f.miembro) ? f.miembro : puede.length === 1 ? puede[0].id : '';
    setF({ ...f, servicio: id, inicio: '', miembro: sigue });
    setPaso(sigue ? 'cuando' : 'quien');
  };
  const guardar = async (e: Event, forzar = false) => {
    e.preventDefault();
    setOcupado(true);
    try {
      await api('/api/p/citas', { method: 'POST', json: { ...f, forzar } });
      avisar('Cita agendada');
      alCrear();
      alCerrar();
    } catch (err) {
      const m = (err as Error).message;
      if (/cruza/.test(m)) setChoque(m); else avisar(m);
    } finally {
      setOcupado(false);
    }
  };
  const serv = servicios.find((s) => s.id === f.servicio);
  const prof = equipo?.find((m) => m.id === f.miembro);
  const orden: PasoCita[] = ['servicio', ...(admin ? ['quien' as PasoCita] : []), 'cuando', 'cliente'];
  const n = orden.indexOf(paso);
  const titulos: Record<PasoCita, string> = { servicio: 'Servicio', quien: 'Con quién', cuando: 'Día y hora', cliente: 'Cliente' };
  return (
    <Dialogo abierto={abierta} alCerrar={alCerrar} titulo="Nueva cita">
      <div class="pasos-dialogo">
        <div class="pasos-barra"><div style={{ width: `${((n + 1) / orden.length) * 100}%` }} /></div>
        <div class="resumen-chips">
          {serv && <button type="button" class="resumen-chip" onClick={() => setPaso('servicio')}><Icono n="content_cut" /><span>{serv.nombre}</span></button>}
          {prof && n > orden.indexOf('quien') && admin && <button type="button" class="resumen-chip" onClick={() => setPaso('quien')}><Avatar m={prof} chico /><span>{corto(prof.nombre)}</span></button>}
          {f.inicio && paso === 'cliente' && <button type="button" class="resumen-chip" onClick={() => setPaso('cuando')}><Icono n="schedule" /><span>{fechaCorta(f.dia)} · {hora(f.inicio, negocio.zona)}</span></button>}
          {!serv && pedida && <span class="resumen-chip"><Icono n="schedule" /><span>{fechaCorta(f.dia)} · {hora(pedida, negocio.zona)}{prof ? ` · ${corto(prof.nombre)}` : ''}</span></span>}
        </div>
        <p class="paso-num-txt">Paso {n + 1} de {orden.length} · {titulos[paso]}</p>
      </div>

      <div class="paso-anim" key={paso}>
        {paso === 'servicio' && (servicios.length ? <ChipsServicio servicios={servicios} valor={f.servicio} alElegir={elegirServicio} /> : <Cargando />)}

        {paso === 'quien' && (quienes.length ? (
          <div class="profesionales" role="group" aria-label="Con quién">
            {quienes.map((m) => (
              <button type="button" class="profesional" aria-pressed={f.miembro === m.id} onClick={() => { setF({ ...f, miembro: m.id, inicio: '' }); setPaso('cuando'); }}>
                <Avatar m={m} /><span>{corto(m.nombre)}</span>
              </button>
            ))}
          </div>
        ) : <p class="tenue">Nadie del equipo tiene asignado este servicio.</p>)}

        {paso === 'cuando' && (
          <div class="columna">
            <TiraDias dia={f.dia} setDia={(d) => { setPedida(null); setF({ ...f, dia: d, inicio: '' }); }} desde={f.dia < hoy ? f.dia : hoy} />
            {pedida && libres && !libres.includes(pedida) && <p class="tenue chico" style={{ margin: 0 }}>A las {hora(pedida, negocio.zona)} no cabe {serv?.nombre ?? 'ese servicio'}. Elige otra hora.</p>}
            {libres === null ? <Cargando /> : libres.length ? <HorasAgrupadas libres={libres} zona={negocio.zona} elegida={f.inicio} alElegir={(iso) => { setF({ ...f, inicio: iso }); setPaso('cliente'); }} destacarPrimera={false} /> : <p class="tenue">Sin horarios libres ese día.</p>}
          </div>
        )}

        {paso === 'cliente' && (
          <form class="columna formulario-cita" onSubmit={guardar}>
            <CampoCliente f={f} setF={(x) => setF({ ...f, ...x })} />
            <label class="fila"><Interruptor checked={f.avisar} onChange={(v) => setF({ ...f, avisar: v })} etiqueta="Avisar al cliente" /> Mandarle la confirmación al cliente</label>
            {choque && (
              <div class="aviso columna" style={{ gap: 8 }}>
                <span>{choque}.</span>
                <button type="button" class="boton contorno" onClick={(e) => guardar(e, true)}>Agendar de todos modos</button>
              </div>
            )}
            <div class="pegajoso-abajo">
              <button class="boton grande ancho" disabled={ocupado || !f.inicio || f.cliente.trim().length < 2}>
                {f.inicio && serv ? `Agendar ${hora(f.inicio, negocio.zona)} · ${dinero(serv.precio)}` : 'Agendar'}
              </button>
            </div>
          </form>
        )}
      </div>
      {n > 0 && <button type="button" class="boton texto" onClick={() => setPaso(orden[n - 1])}><Icono n="arrow_back" /> Atrás</button>}
    </Dialogo>
  );
}

/** Cliente sin cita que llega al mostrador: se registra en este momento y, si ya terminó, se cobra. */
function AtenderAhora({ abierto, alCerrar, alCrear, ocupados }: { abierto: boolean; alCerrar: () => void; alCrear: () => void; ocupados: Set<string> }) {
  const { negocio, miembro } = yo.value!;
  const admin = esAdmin();
  const equipo = useEquipo();
  const servicios = useServicios(abierto);
  const [f, setF] = useState({ servicio: '', miembro: '', cliente: '', telefono: '', correo: '' });
  const [cobrar, setCobrar] = useState(false);
  const [metodo, setMetodo] = useState('efectivo');
  const [propina, setPropina] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (abierto) { setF({ servicio: '', miembro: admin ? '' : miembro.id, cliente: '', telefono: '', correo: '' }); setCobrar(false); setPropina(''); } }, [abierto]);
  const quienes = (equipo ?? []).filter((m) => m.activo && m.atiende && (!f.servicio || m.servicios.includes(f.servicio)) && (admin || m.id === miembro.id));
  const elegirServicio = (id: string) => {
    const puede = quienes.filter((m) => m.servicios.includes(id));
    const libre = puede.find((m) => !ocupados.has(m.id));
    setF({ ...f, servicio: id, miembro: puede.some((m) => m.id === f.miembro) ? f.miembro : libre?.id ?? puede[0]?.id ?? '' });
  };
  const serv = servicios.find((s) => s.id === f.servicio);
  const crear = async () => {
    setOcupado(true);
    try {
      const cita = await api<Cita>('/api/p/citas', { method: 'POST', json: { ...f, ahora: true, avisar: false } });
      if (cobrar) await guardarCita(cita.id, { estado: 'atendida', metodo, propina: Number(propina) || 0 });
      avisar(cobrar ? 'Listo: cobro registrado en finanzas' : 'Registrado. Cóbralo al terminar desde la agenda.');
      alCrear();
      alCerrar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Dialogo abierto={abierto} alCerrar={alCerrar} titulo="Atender ahora">
      <p class="tenue chico" style={{ margin: 0 }}>Para quien llega sin cita. Queda en la agenda desde este momento y cuenta en finanzas.</p>
      <div class="columna" style={{ gap: 6 }}>
        <span class="etiqueta-campo">Servicio</span>
        {servicios.length ? <ChipsServicio servicios={servicios} valor={f.servicio} alElegir={elegirServicio} /> : <Cargando />}
      </div>
      {admin && f.servicio && (
        <div class="columna" style={{ gap: 6 }}>
          <span class="etiqueta-campo">Lo atiende</span>
          <div class="chips" role="group" aria-label="Lo atiende">
            {quienes.map((m) => <button type="button" class="chip" aria-pressed={f.miembro === m.id} onClick={() => setF({ ...f, miembro: m.id })}><Avatar m={m} chico /> {corto(m.nombre)}{ocupados.has(m.id) && <small class="tenue"> · ocupado</small>}</button>)}
          </div>
        </div>
      )}
      <CampoCliente f={f} setF={(x) => setF({ ...f, ...x })} requerido={false} />
      <label class="fila"><Interruptor checked={cobrar} onChange={setCobrar} etiqueta="Ya terminó, cobrar" /> Ya terminó, cobrar ahora</label>
      {cobrar && <Cobro metodo={metodo} setMetodo={setMetodo} propina={propina} setPropina={setPropina} />}
      <button class="boton grande ancho" disabled={ocupado || !f.servicio || !f.miembro} onClick={crear}>
        {cobrar && serv ? `Cobrar ${dinero(serv.precio + (Number(propina) || 0))}` : 'Empezar ahora'}
      </button>
      <p class="tenue chico centro" style={{ margin: 0 }}>{negocio.nombre}</p>
    </Dialogo>
  );
}

function Bloquear({ abierto, alCerrar, alCrear, dia }: { abierto: boolean; alCerrar: () => void; alCrear: () => void; dia: string }) {
  const { negocio, miembro } = yo.value!;
  const admin = esAdmin();
  const equipo = useEquipo();
  const [f, setF] = useState({ miembro: miembro.id, dia, de: '14:00', a: '15:00', motivo: 'Comida' });
  useEffect(() => setF((x) => ({ ...x, dia })), [dia, abierto]);
  const guardar = async (e: Event) => {
    e.preventDefault();
    const base = Date.parse(inicioDelDia(f.dia, negocio.zona));
    const aMin = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
    try {
      await api('/api/p/bloqueos', { method: 'POST', json: { miembro: f.miembro || null, inicio: new Date(base + aMin(f.de) * 60000).toISOString(), fin: new Date(base + aMin(f.a) * 60000).toISOString(), motivo: f.motivo } });
      avisar('Horario bloqueado');
      alCrear();
      alCerrar();
    } catch (err) {
      avisar((err as Error).message);
    }
  };
  return (
    <Dialogo abierto={abierto} alCerrar={alCerrar} titulo="Bloquear horario">
      <form class="columna" onSubmit={guardar}>
        <p class="tenue chico" style={{ margin: 0 }}>Comida, una vuelta, vacaciones… en ese rato nadie podrá reservar.</p>
        {admin && (
          <div class="chips" role="group" aria-label="Para">
            <button type="button" class="chip" aria-pressed={!f.miembro} onClick={() => setF({ ...f, miembro: '' })}>Todo el negocio</button>
            {(equipo ?? []).filter((m) => m.atiende && m.activo).map((m) => <button type="button" class="chip" aria-pressed={f.miembro === m.id} onClick={() => setF({ ...f, miembro: m.id })}><Avatar m={m} chico /> {corto(m.nombre)}</button>)}
          </div>
        )}
        <div class="chips" role="group" aria-label="Motivo">
          {['Comida', 'Descanso', 'Junta', 'Vacaciones'].map((x) => <button type="button" class="chip" aria-pressed={f.motivo === x} onClick={() => setF({ ...f, motivo: x })}>{x}</button>)}
        </div>
        <label class="campo">Día<input type="date" value={f.dia} onInput={(e) => setF({ ...f, dia: (e.target as HTMLInputElement).value })} /></label>
        <div class="dos">
          <label class="campo">De<input type="time" step={900} value={f.de} onInput={(e) => setF({ ...f, de: (e.target as HTMLInputElement).value })} /></label>
          <label class="campo">A<input type="time" step={900} value={f.a} onInput={(e) => setF({ ...f, a: (e.target as HTMLInputElement).value })} /></label>
        </div>
        <button class="boton grande ancho">Bloquear</button>
      </form>
    </Dialogo>
  );
}

// ---------- Rejilla del día: una columna por profesional ----------

const PX = 1.6; // píxeles por minuto (una hora = 96 px)
const PASO = 15;
const aMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0); };
const etiquetaHora = (min: number) => { const h = Math.floor(min / 60); return `${h % 12 || 12} ${h < 12 ? 'a. m.' : 'p. m.'}`; };

function horarioDia(h: Horario | null | undefined, dia: string) {
  const x = h?.[String(new Date(`${dia}T12:00:00Z`).getUTCDay()) as keyof Horario];
  return x ? { abre: aMin(x.abre), cierra: aMin(x.cierra) } : null;
}

/** Reparte en carriles las citas que se enciman (casos raros, p. ej. agendadas "de todos modos"). */
function carriles<T extends { a: number; b: number }>(xs: T[]) {
  const orden = [...xs].sort((p, q) => p.a - q.a);
  const fin: number[] = [];
  const r = new Map<T, { carril: number; de: number }>();
  let grupo: T[] = [];
  let finGrupo = -1;
  const cerrar = () => { const n = Math.max(...grupo.map((g) => r.get(g)!.carril)) + 1; grupo.forEach((g) => (r.get(g)!.de = n)); grupo = []; fin.length = 0; };
  for (const x of orden) {
    if (x.a >= finGrupo && grupo.length) cerrar();
    let c = fin.findIndex((f) => f <= x.a);
    if (c < 0) { c = fin.length; fin.push(x.b); } else fin[c] = x.b;
    r.set(x, { carril: c, de: 1 });
    grupo.push(x);
    finGrupo = Math.max(finGrupo, x.b);
  }
  if (grupo.length) cerrar();
  return r;
}

type Arrastre = { cita: Cita; x0: number; y0: number; dx: number; dy: number; activo: boolean; col: number; anchoCol: number; timer?: ReturnType<typeof setTimeout> };

function Rejilla({ dia, datos, columnas, abrir, nuevaEn, mover }: {
  dia: string; datos: Datos; columnas: MiembroConServicios[];
  abrir: (c: Cita) => void; nuevaEn: (miembro: string, iso: string) => void; mover: (c: Cita, miembro: string, iso: string) => void;
}) {
  const { negocio } = yo.value!;
  const zona = negocio.zona;
  const base = Date.parse(inicioDelDia(dia, zona));
  const minDe = (iso: string) => (Date.parse(iso) - base) / 60000;
  const hoy = diaEn(new Date(), zona);
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 60000); return () => clearInterval(t); }, []);
  const citas = datos.citas.filter((c) => c.estado !== 'cancelada');

  // Rango visible: del que abre más temprano al que cierra más tarde (y lo que haya agendado fuera).
  const horarios = columnas.map((m) => horarioDia(m.horario ?? negocio.horario, dia));
  const general = horarioDia(negocio.horario, dia);
  const extremos = [...horarios, general].filter(Boolean) as { abre: number; cierra: number }[];
  let desde = Math.min(...extremos.map((h) => h.abre), ...citas.map((c) => minDe(c.inicio)), 24 * 60);
  let hasta = Math.max(...extremos.map((h) => h.cierra), ...citas.map((c) => minDe(c.fin)), 0);
  if (desde >= hasta) { desde = 9 * 60; hasta = 19 * 60; }
  desde = Math.max(0, Math.floor(desde / 60) * 60);
  hasta = Math.min(24 * 60, Math.ceil(hasta / 60) * 60);
  const alto = (hasta - desde) * PX;
  const y = (min: number) => (min - desde) * PX;

  const caja = useRef<HTMLDivElement>(null);
  const [arr, setArr] = useState<Arrastre | null>(null);
  const arrRef = useRef<Arrastre | null>(null);
  arrRef.current = arr;

  // Al abrir, se acerca a la hora actual (o a la primera cita).
  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const foco = dia === hoy ? (ahora - base) / 60000 - 60 : citas.length ? Math.min(...citas.map((c) => minDe(c.inicio))) - 30 : desde;
    el.scrollTop = Math.max(0, y(foco));
  }, [dia, columnas.length]);

  // En pantallas táctiles, una vez que empieza el arrastre (tras dejar el dedo quieto), se evita que la página se desplace.
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const evitar = (e: TouchEvent) => { if (arrRef.current?.activo) e.preventDefault(); };
    el.addEventListener('touchmove', evitar, { passive: false });
    return () => el.removeEventListener('touchmove', evitar);
  }, []);

  const destino = (a: Arrastre) => {
    const col = Math.min(Math.max(a.col + Math.round(a.dx / a.anchoCol), 0), columnas.length - 1);
    const dMin = Math.round(a.dy / PX / PASO) * PASO;
    return { col, inicio: new Date(Date.parse(a.cita.inicio) + dMin * 60000).toISOString(), dMin };
  };

  const alBajar = (e: PointerEvent, c: Cita, col: number) => {
    if (e.button !== 0) return;
    const anchoCol = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect().width;
    const a: Arrastre = { cita: c, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, activo: false, col, anchoCol };
    // Con mouse se arrastra de inmediato; con el dedo hay que dejarlo quieto un instante (así el desplazamiento sigue normal).
    if (e.pointerType !== 'mouse') a.timer = setTimeout(() => { if (arrRef.current === a) { a.activo = true; navigator.vibrate?.(15); setArr({ ...a }); } }, 380);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setArr(a);
  };
  const alMover = (e: PointerEvent) => {
    const a = arrRef.current;
    if (!a) return;
    const dx = e.clientX - a.x0, dy = e.clientY - a.y0;
    if (!a.activo) {
      if (Math.hypot(dx, dy) < 6) return;
      if (e.pointerType !== 'mouse') { clearTimeout(a.timer); setArr(null); return; } // fue un desplazamiento
      a.activo = true;
    }
    setArr({ ...a, dx, dy });
  };
  const alSoltar = () => {
    const a = arrRef.current;
    if (!a) return;
    clearTimeout(a.timer);
    setArr(null);
    if (!a.activo) return abrir(a.cita);
    const d = destino(a);
    if (d.dMin === 0 && d.col === a.col) return;
    mover(a.cita, columnas[d.col].id, d.inicio);
  };

  const tocarHueco = (e: MouseEvent, m: MiembroConServicios) => {
    if (e.target !== e.currentTarget) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const min = desde + Math.floor((e.clientY - r.top) / PX / PASO) * PASO;
    nuevaEn(m.id, new Date(base + min * 60000).toISOString());
  };

  const nAhora = (ahora - base) / 60000;
  const horas = Array.from({ length: (hasta - desde) / 60 }, (_, i) => desde + i * 60);
  return (
    <div class="rejilla-agenda" ref={caja} style={{ '--n': columnas.length } as never}>
      <div class="ra-grid" style={{ gridTemplateRows: `auto ${alto}px` }}>
        <div class="ra-esquina" />
        {columnas.map((m) => {
          const n = citas.filter((c) => c.miembro_id === m.id).length;
          return (
            <div class="ra-cabeza">
              <Avatar m={m} chico />
              <span class="crece"><b>{corto(m.nombre)}</b><small class="tenue">{n ? `${n} ${n === 1 ? 'cita' : 'citas'}` : 'Libre'}</small></span>
            </div>
          );
        })}
        <div class="ra-horas">
          {horas.map((h) => <span style={{ top: y(h) }}>{etiquetaHora(h)}</span>)}
        </div>
        {columnas.map((m, i) => {
          const h = horarios[i];
          const mias = citas.filter((c) => c.miembro_id === m.id).map((c) => ({ c, a: minDe(c.inicio), b: minDe(c.fin) }));
          const lanes = carriles(mias);
          const bloqueos = datos.bloqueos.filter((b) => !b.miembro_id || b.miembro_id === m.id);
          return (
            <div class="ra-col" onClick={(e) => tocarHueco(e as unknown as MouseEvent, m)} title="Toca un hueco para agendar">
              {!h && <div class="ra-fuera" style={{ top: 0, height: alto }}><span>No trabaja este día</span></div>}
              {h && h.abre > desde && <div class="ra-fuera" style={{ top: 0, height: y(h.abre) }} />}
              {h && h.cierra < hasta && <div class="ra-fuera" style={{ top: y(h.cierra), height: alto - y(h.cierra) }} />}
              {bloqueos.map((b) => (
                <div class="ra-bloqueo" style={{ top: y(Math.max(minDe(b.inicio), desde)), height: Math.max((Math.min(minDe(b.fin), hasta) - Math.max(minDe(b.inicio), desde)) * PX, 18) }}>
                  <Icono n="block" /> {b.motivo ?? 'Bloqueado'}
                </div>
              ))}
              {mias.map((x) => {
                const l = lanes.get(x)!;
                const arrastrando = arr?.activo && arr.cita.id === x.c.id;
                const alt = (x.b - x.a) * PX;
                return (
                  <button
                    type="button"
                    class={`ra-cita ${x.c.estado}${arrastrando ? ' arrastrando' : ''}${alt < 60 ? ' compacta' : ''}`}
                    style={{ top: y(x.a), height: Math.max(alt - 2, 20), left: `calc(${(l.carril / l.de) * 100}% + 2px)`, width: `calc(${100 / l.de}% - 4px)`, '--c': m.color, ...(arrastrando ? { transform: `translate(${arr!.dx}px, ${Math.round(arr!.dy / PX / PASO) * PASO * PX}px)` } : {}) } as never}
                    onPointerDown={(e) => alBajar(e as unknown as PointerEvent, x.c, i)}
                    onPointerMove={(e) => alMover(e as unknown as PointerEvent)}
                    onPointerUp={alSoltar}
                    onPointerCancel={() => { clearTimeout(arrRef.current?.timer); setArr(null); }}
                    onKeyDown={(e) => e.key === 'Enter' && abrir(x.c)}
                    aria-label={`${hora(x.c.inicio, zona)} ${x.c.cliente}, ${x.c.servicio}, ${ETIQUETA_ESTADO[x.c.estado]}`}
                  >
                    <span class="ra-hora">{hora(x.c.inicio, zona)}{x.c.estado === 'pendiente' && <i class="ra-pend" title="Por confirmar" />}{x.c.estado === 'atendida' && <Icono n="check" />}</span>
                    <b>{x.c.cliente}</b>
                    <small>{x.c.servicio}</small>
                  </button>
                );
              })}
              {arr?.activo && destino(arr).col === i && arr.cita.miembro_id !== m.id && <div class="ra-destino" />}
            </div>
          );
        })}
        {dia === hoy && nAhora > desde && nAhora < hasta && <div class="ra-ahora" style={{ top: `calc(var(--cabeza, 52px) + ${y(nAhora)}px)` }}><span>{hora(new Date(ahora).toISOString(), zona)}</span></div>}
      </div>
      {arr?.activo && <div class="ra-pista">{hora(destino(arr).inicio, zona)} · {corto(columnas[destino(arr).col].nombre)}</div>}
    </div>
  );
}

export function Agenda() {
  const { negocio, miembro } = yo.value!;
  const admin = esAdmin();
  const zona = negocio.zona;
  const hoy = diaEn(new Date(), zona);
  const [dia, setDia] = useState(hoy);
  const [filtro, setFiltro] = useState<string | null>(null);
  const [vista, setVista] = useState<'rejilla' | 'lista'>(() => (localStorage.getItem('vista-agenda') as 'lista') ?? 'rejilla');
  const lunes = sumarDias(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7));
  const [semana, setSemana] = useState<{ lunes: string; datos: Datos } | null>(null);
  const [abierta, setAbierta] = useState<Cita | null>(null);
  const [nueva, setNueva] = useState<Inicial | null>(null);
  const [atender, setAtender] = useState(false);
  const [bloquear, setBloquear] = useState(false);
  const [mov, setMov] = useState<{ c: Cita; miembro: string; inicio: string; choque?: string } | null>(null);
  const equipo = useEquipo();
  const cargar = () => api<Datos>(`/api/p/citas?desde=${lunes}&dias=7`).then((d) => setSemana({ lunes, datos: d }));
  useEffect(() => { if (semana?.lunes !== lunes) { setSemana(null); cargar(); } }, [lunes]);
  useEffect(() => { localStorage.setItem('vista-agenda', vista); }, [vista]);

  const delDia = useMemo<Datos | null>(() => {
    if (!semana) return null;
    const ini = Date.parse(inicioDelDia(dia, zona)), fin = Date.parse(inicioDelDia(sumarDias(dia, 1), zona));
    return {
      citas: semana.datos.citas.filter((c) => { const t = Date.parse(c.inicio); return t >= ini && t < fin; }),
      bloqueos: semana.datos.bloqueos.filter((b) => Date.parse(b.inicio) < fin && Date.parse(b.fin) > ini),
    };
  }, [semana, dia]);
  const conCitas = useMemo(() => new Set((semana?.datos.citas ?? []).filter((c) => c.estado !== 'cancelada').map((c) => diaEn(new Date(c.inicio), zona))), [semana]);

  const profesionales = (equipo ?? []).filter((m) => m.atiende && m.activo && (admin || m.id === miembro.id));
  const columnas = filtro ? profesionales.filter((m) => m.id === filtro) : profesionales;
  const citas = (delDia?.citas ?? []).filter((c) => !filtro || c.miembro_id === filtro);
  const activas = citas.filter((c) => c.estado !== 'cancelada');
  const total = activas.reduce((a, c) => a + c.precio, 0);
  const ahoraMs = Date.now();
  const ocupadosAhora = new Set((delDia?.citas ?? []).filter((c) => (c.estado === 'pendiente' || c.estado === 'confirmada') && Date.parse(c.inicio) <= ahoraMs && Date.parse(c.fin) > ahoraMs).map((c) => c.miembro_id));

  const moverCita = async (forzar = false) => {
    if (!mov) return;
    try {
      await guardarCita(mov.c.id, { inicio: mov.inicio, miembro: mov.miembro, forzar });
      avisar('Cita movida');
      setMov(null);
      cargar();
    } catch (e) {
      const m = (e as Error).message;
      if (/cruza/.test(m)) setMov({ ...mov, choque: m }); else { avisar(m); setMov(null); }
    }
  };
  const quitarBloqueo = async (id: string) => { await api(`/api/p/bloqueos/${id}`, { method: 'DELETE' }); cargar(); };
  const semanaDias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const destinoMov = mov && equipo?.find((m) => m.id === mov.miembro);

  return (
    <div class="columna agenda">
      <div class="fila entre">
        <div>
          <h1 tabIndex={-1} style={{ margin: 0 }}>{admin ? 'Agenda' : 'Mi agenda'}</h1>
          <p class="tenue chico" style={{ margin: 0 }}>{fechaLarga(dia)} · {activas.length} {activas.length === 1 ? 'cita' : 'citas'} · {dinero(total)}</p>
        </div>
        <div class="fila">
          <div class="segmentado chico-seg" role="group" aria-label="Vista" data-tour="vista">
            <button aria-pressed={vista === 'rejilla'} onClick={() => setVista('rejilla')} aria-label="Por horas"><Icono n="calendar_view_day" /></button>
            <button aria-pressed={vista === 'lista'} onClick={() => setVista('lista')} aria-label="Lista"><Icono n="view_agenda" /></button>
          </div>
        </div>
      </div>
      <div class="fila semana-nav" style={{ flexWrap: 'nowrap' }} data-tour="semana">
        <button class="boton-icono" aria-label="Semana anterior" onClick={() => setDia(sumarDias(dia, -7))}><Icono n="chevron_left" /></button>
        <div class="dias semana-dias" role="group" aria-label="Días de la semana">
          {semanaDias.map((d) => {
            const f = new Date(`${d}T12:00:00Z`);
            return (
              <button class="dia" aria-pressed={d === dia} onClick={() => setDia(d)} aria-label={fechaLarga(d)}>
                <small>{d === hoy ? 'hoy' : new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' }).format(f).replace('.', '')}</small>
                <b>{f.getUTCDate()}</b>
                <i class={conCitas.has(d) ? 'punto' : 'punto sin'} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <button class="boton-icono" aria-label="Semana siguiente" onClick={() => setDia(sumarDias(dia, 7))}><Icono n="chevron_right" /></button>
        {dia !== hoy && <button class="boton contorno" onClick={() => setDia(hoy)}>Hoy</button>}
      </div>
      <div class="fila entre barra-agenda">
        {admin && profesionales.length > 1 ? (
          <div class="chips" role="group" aria-label="Filtrar por profesional" data-tour="filtro">
            <button class="chip" aria-pressed={!filtro} onClick={() => setFiltro(null)}>Todos</button>
            {profesionales.map((m) => <button class="chip" aria-pressed={filtro === m.id} onClick={() => setFiltro(filtro === m.id ? null : m.id)}><Avatar m={m} chico /> {corto(m.nombre)}</button>)}
          </div>
        ) : <span />}
        <div class="fila">
          {dia === hoy && <button class="boton tonal" data-tour="atender" onClick={() => setAtender(true)}><Icono n="directions_walk" /> Atender ahora</button>}
          <button class="boton contorno" onClick={() => setBloquear(true)}><Icono n="block" /> Bloquear</button>
        </div>
      </div>

      {!delDia || !equipo ? <div class="esqueleto-agenda" aria-label="Cargando agenda" /> : vista === 'rejilla' && columnas.length ? (
        <>
          <Rejilla dia={dia} datos={delDia} columnas={columnas} abrir={setAbierta} nuevaEn={(m, iso) => setNueva({ dia, miembro: m, inicio: iso })} mover={(c, m, iso) => setMov({ c, miembro: m, inicio: iso })} />
          <p class="tenue chico centro" style={{ margin: 0 }}>Toca un hueco para agendar. Arrastra una cita para moverla{matchMedia('(pointer: coarse)').matches ? ' (déjala presionada un momento)' : ''}.</p>
        </>
      ) : (
        <div class="columna">
          {!citas.length && !delDia.bloqueos.length && <div class="vacio">Día libre. Toca “Nueva cita” para agendar a alguien.</div>}
          {[...citas.map((c) => ({ t: c.inicio, c })), ...delDia.bloqueos.map((b) => ({ t: b.inicio, b }))]
            .sort((a, z) => a.t.localeCompare(z.t))
            .map((x) => 'c' in x ? <TarjetaCita c={x.c} equipo={equipo} zona={zona} abrir={() => setAbierta(x.c)} /> : (
              <div class="bloqueo fila entre">
                <span><Icono n="block" /> {hora(x.b.inicio, zona)}–{hora(x.b.fin, zona)} · {x.b.motivo ?? 'Bloqueado'} · {x.b.miembro_id ? corto(equipo?.find((m) => m.id === x.b.miembro_id)?.nombre ?? '') : 'Todo el negocio'}</span>
                <button class="boton texto" onClick={() => quitarBloqueo(x.b.id)}>Quitar</button>
              </div>
            ))}
        </div>
      )}
      {vista === 'rejilla' && delDia && delDia.bloqueos.length > 0 && (
        <details class="tenue chico"><summary>Bloqueos del día ({delDia.bloqueos.length})</summary>
          {delDia.bloqueos.map((b) => (
            <div class="fila entre"><span>{hora(b.inicio, zona)}–{hora(b.fin, zona)} · {b.motivo ?? 'Bloqueado'} · {b.miembro_id ? corto(equipo?.find((m) => m.id === b.miembro_id)?.nombre ?? '') : 'Todo el negocio'}</span><button class="boton texto" onClick={() => quitarBloqueo(b.id)}>Quitar</button></div>
          ))}
        </details>
      )}
      <button class="boton fab tocable" onClick={() => setNueva({ dia, miembro: filtro ?? undefined })}><Icono n="add" /> Nueva cita</button>
      <DetalleCita cita={abierta} equipo={equipo} alCerrar={() => setAbierta(null)} alCambiar={cargar} />
      <NuevaCita abierta={!!nueva} alCerrar={() => setNueva(null)} alCrear={cargar} inicial={nueva ?? { dia }} />
      <AtenderAhora abierto={atender} alCerrar={() => setAtender(false)} alCrear={cargar} ocupados={ocupadosAhora} />
      <Bloquear abierto={bloquear} alCerrar={() => setBloquear(false)} alCrear={cargar} dia={dia} />
      <Dialogo abierto={!!mov} alCerrar={() => setMov(null)} titulo="¿Mover la cita?">
        {mov && (
          <>
            <p style={{ margin: 0 }}><b>{mov.c.cliente}</b> · {mov.c.servicio}<br />
              <span class="tenue">{hora(mov.c.inicio, zona)}</span> <Icono n="arrow_forward" /> <b>{hora(mov.inicio, zona)}</b>{destinoMov && mov.miembro !== mov.c.miembro_id ? <> con <b>{corto(destinoMov.nombre)}</b></> : null}</p>
            {mov.choque && <p class="aviso chico" style={{ margin: 0 }}>{mov.choque}.</p>}
            <p class="tenue chico" style={{ margin: 0 }}>Al cliente no se le avisa en automático; si quieres, mándale un WhatsApp desde la cita.</p>
            <div class="dos">
              <button class="boton contorno" onClick={() => setMov(null)}>No mover</button>
              <button class="boton" onClick={() => moverCita(!!mov.choque)}>{mov.choque ? 'Mover de todos modos' : 'Mover'}</button>
            </div>
          </>
        )}
      </Dialogo>
    </div>
  );
}
