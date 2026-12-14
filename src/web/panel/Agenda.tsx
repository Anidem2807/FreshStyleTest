import { useEffect, useState } from 'preact/hooks';
import type { Cita, Estado, Miembro, Servicio } from '../../shared/tipos';
import { ETIQUETA_ESTADO } from '../../shared/tipos';
import { sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { formatoTelefono } from '../../shared/telefono';
import { api, esAdmin, yo } from '../api';
import { dinero, duracion, fechaLarga, hora } from '../formato';
import { Cargando, Dialogo, Icono, Interruptor, avisar } from '../components/ui';

export type MiembroConServicios = Miembro & { servicios: string[] };

let cacheEquipo: MiembroConServicios[] | null = null;
export function useEquipo(recargar = 0) {
  const [e, setE] = useState<MiembroConServicios[] | null>(cacheEquipo);
  useEffect(() => {
    api<MiembroConServicios[]>('/api/p/equipo').then((r) => { cacheEquipo = r; setE(r); });
  }, [recargar]);
  return e;
}
export const olvidarEquipo = () => (cacheEquipo = null);

const iniciales = (n: string) => n.replace(/\(.*?\)/g, '').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const Avatar = ({ m, chico }: { m: Pick<Miembro, 'nombre' | 'color'>; chico?: boolean }) => (
  <span class="avatar" style={{ background: m.color, ...(chico ? { width: 28, height: 28, fontSize: '.75rem' } : {}) }} aria-hidden="true">{iniciales(m.nombre)}</span>
);

export function TarjetaCita({ c, equipo, zona, abrir }: { c: Cita; equipo: MiembroConServicios[] | null; zona: string; abrir: () => void }) {
  const m = equipo?.find((x) => x.id === c.miembro_id);
  return (
    <button class={`cita tocable ${c.estado}`} onClick={abrir}>
      <span class="barra" style={{ background: m?.color ?? 'var(--acento)' }} />
      <span class="h">{hora(c.inicio, zona)}</span>
      <span class="crece">
        <b>{c.cliente}</b>
        <br />
        <small class="tenue">{c.servicio}{m ? ` · ${m.nombre}` : ''}{c.origen === 'en_linea' ? ' · en línea' : ''}</small>
      </span>
      <span class={`etiqueta e-${c.estado}`}>{ETIQUETA_ESTADO[c.estado]}</span>
    </button>
  );
}

export function DetalleCita({ cita, equipo, alCerrar, alCambiar }: { cita: Cita | null; equipo: MiembroConServicios[] | null; alCerrar: () => void; alCambiar: () => void }) {
  const [cobrar, setCobrar] = useState(false);
  const [metodo, setMetodo] = useState('efectivo');
  const [propina, setPropina] = useState('');
  const [mover, setMover] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setCobrar(false); setMover(false); setPropina(''); }, [cita?.id]);
  if (!cita) return <Dialogo abierto={false} alCerrar={alCerrar} titulo="">{null}</Dialogo>;
  const zona = yo.value!.negocio.zona;
  const m = equipo?.find((x) => x.id === cita.miembro_id);
  const cambiar = async (cambios: { estado?: Estado; metodo?: string; propina?: number; inicio?: string }) => {
    setOcupado(true);
    try {
      await api(`/api/p/citas/${cita.id}`, { method: 'PUT', json: cambios });
      avisar(cambios.estado === 'atendida' ? 'Listo: cobro registrado en finanzas' : cambios.inicio ? 'Cita movida' : 'Cita actualizada');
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
  return (
    <Dialogo abierto={!!cita} alCerrar={alCerrar} titulo={cita.cliente}>
      <div class="fila"><span class={`etiqueta e-${cita.estado}`}>{ETIQUETA_ESTADO[cita.estado]}</span>{cita.origen === 'en_linea' && <span class="etiqueta">Reservó en línea</span>}</div>
      <p style={{ margin: 0 }}>
        <b>{cita.servicio}</b> · {dinero(cita.precio)}<br />
        {fechaLarga(diaEn(new Date(cita.inicio), zona))}, {hora(cita.inicio, zona)} a {hora(cita.fin, zona)}<br />
        {m && <>con {m.nombre}</>}
      </p>
      {cita.notas && <p class="aviso chico">{cita.notas}</p>}
      {(tel || cita.correo) && (
        <div class="fila">
          {tel && <a class="boton tonal" href={`https://wa.me/52${tel}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
          {tel && <a class="boton contorno" href={`tel:${tel}`}><Icono n="call" /> {formatoTelefono(tel)}</a>}
          {cita.correo && <a class="boton texto" href={`mailto:${cita.correo}`}><Icono n="mail" /> Correo</a>}
        </div>
      )}
      {activa && !cobrar && !mover && (
        <div class="dialogo-acciones">
          {cita.estado === 'pendiente' && <button class="boton tonal" disabled={ocupado} onClick={() => cambiar({ estado: 'confirmada' })}>Confirmada</button>}
          <button class="boton tocable" disabled={ocupado} onClick={() => setCobrar(true)}><Icono n="payments" /> Atendida y cobrar</button>
          <button class="boton contorno" disabled={ocupado} onClick={() => setMover(true)}>Mover</button>
          <button class="boton contorno" disabled={ocupado} onClick={() => cambiar({ estado: 'falta' })}>No vino</button>
          <button class="boton peligro" disabled={ocupado} onClick={() => cambiar({ estado: 'cancelada' })}>Cancelar</button>
        </div>
      )}
      {cobrar && (
        <div class="columna">
          <div class="chips" role="group" aria-label="Método de pago">
            {['efectivo', 'tarjeta', 'transferencia'].map((x) => <button class="chip" aria-pressed={metodo === x} onClick={() => setMetodo(x)}>{x[0].toUpperCase() + x.slice(1)}</button>)}
          </div>
          <label class="campo">Propina <small>(opcional)</small><input type="number" inputMode="decimal" min="0" value={propina} onInput={(e) => setPropina((e.target as HTMLInputElement).value)} /></label>
          <div class="dialogo-acciones">
            <button class="boton texto" onClick={() => setCobrar(false)}>Atrás</button>
            <button class="boton" disabled={ocupado} onClick={() => cambiar({ estado: 'atendida', metodo, propina: Number(propina) || 0 })}>Registrar {dinero(cita.precio + (Number(propina) || 0))}</button>
          </div>
        </div>
      )}
      {mover && <Mover cita={cita} alElegir={(inicio) => cambiar({ inicio })} alCancelar={() => setMover(false)} />}
    </Dialogo>
  );
}

function Mover({ cita, alElegir, alCancelar }: { cita: Cita; alElegir: (iso: string) => void; alCancelar: () => void }) {
  const zona = yo.value!.negocio.zona;
  const [dia, setDia] = useState(diaEn(new Date(cita.inicio), zona));
  const [libres, setLibres] = useState<string[] | null>(null);
  useEffect(() => {
    setLibres(null);
    if (cita.servicio_id) api<{ libres: string[] }>(`/api/p/libres?servicio=${cita.servicio_id}&miembro=${cita.miembro_id}&dia=${dia}&ignorar=${cita.id}`).then((r) => setLibres(r.libres));
    else setLibres([]);
  }, [dia]);
  return (
    <div class="columna">
      <label class="campo">Nuevo día<input type="date" value={dia} onInput={(e) => setDia((e.target as HTMLInputElement).value)} /></label>
      {!libres ? <Cargando /> : libres.length ? <div class="horas">{libres.map((iso) => <button class="hora" onClick={() => alElegir(iso)}>{hora(iso, zona)}</button>)}</div> : <p class="tenue">Sin horarios libres ese día.</p>}
      <button class="boton texto" onClick={alCancelar}>Atrás</button>
    </div>
  );
}

export function NuevaCita({ abierta, alCerrar, alCrear, diaInicial }: { abierta: boolean; alCerrar: () => void; alCrear: () => void; diaInicial: string }) {
  const { negocio, miembro } = yo.value!;
  const admin = esAdmin();
  const equipo = useEquipo();
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [f, setF] = useState({ servicio: '', miembro: admin ? '' : miembro.id, dia: diaInicial, inicio: '', cliente: '', telefono: '', correo: '', notas: '', avisar: true });
  const [libres, setLibres] = useState<string[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (abierta) { api<Servicio[]>('/api/p/servicios').then((s) => setServicios(s.filter((x) => x.activo))); setF((x) => ({ ...x, dia: diaInicial, inicio: '' })); } }, [abierta]);
  useEffect(() => {
    setLibres(null);
    if (f.servicio && f.miembro) api<{ libres: string[] }>(`/api/p/libres?servicio=${f.servicio}&miembro=${f.miembro}&dia=${f.dia}`).then((r) => setLibres(r.libres));
  }, [f.servicio, f.miembro, f.dia]);
  const quienes = (equipo ?? []).filter((m) => m.activo && m.atiende && (!f.servicio || m.servicios.includes(f.servicio)) && (admin || m.id === miembro.id));
  const guardar = async (e: Event) => {
    e.preventDefault();
    setOcupado(true);
    try {
      await api('/api/p/citas', { method: 'POST', json: { ...f } });
      avisar('Cita agendada');
      setF({ ...f, inicio: '', cliente: '', telefono: '', correo: '', notas: '' });
      alCrear();
      alCerrar();
    } catch (err) {
      avisar((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  return (
    <Dialogo abierto={abierta} alCerrar={alCerrar} titulo="Nueva cita">
      <form class="columna" onSubmit={guardar}>
        <label class="campo">Servicio
          <select value={f.servicio} onChange={(e) => setF({ ...f, servicio: (e.target as HTMLSelectElement).value, inicio: '' })} required>
            <option value="">Elige…</option>
            {servicios.map((s) => <option value={s.id}>{s.nombre} · {duracion(s.duracion)} · {dinero(s.precio)}</option>)}
          </select>
        </label>
        {admin && (
          <label class="campo">Con quién
            <select value={f.miembro} onChange={(e) => setF({ ...f, miembro: (e.target as HTMLSelectElement).value, inicio: '' })} required>
              <option value="">Elige…</option>
              {quienes.map((m) => <option value={m.id}>{m.nombre}</option>)}
            </select>
          </label>
        )}
        <label class="campo">Día<input type="date" value={f.dia} onInput={set('dia')} required /></label>
        {f.servicio && f.miembro && (libres === null ? <Cargando /> : libres.length ? (
          <div class="horas" role="group" aria-label="Hora">{libres.map((iso) => <button type="button" class="hora" aria-pressed={f.inicio === iso} onClick={() => setF({ ...f, inicio: iso })}>{hora(iso, negocio.zona)}</button>)}</div>
        ) : <p class="tenue">Sin horarios libres ese día.</p>)}
        <label class="campo">Cliente<input value={f.cliente} onInput={set('cliente')} autocomplete="off" required /></label>
        <div class="fila" style={{ flexWrap: 'nowrap' }}>
          <label class="campo crece">Teléfono<input type="tel" inputMode="tel" value={f.telefono} onInput={set('telefono')} /></label>
          <label class="campo crece">Correo<input type="email" value={f.correo} onInput={set('correo')} /></label>
        </div>
        <label class="fila"><Interruptor checked={f.avisar} onChange={(v) => setF({ ...f, avisar: v })} etiqueta="Avisar al cliente" /> Avisar al cliente</label>
        <button class="boton grande" disabled={ocupado || !f.inicio}>Agendar</button>
      </form>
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
          <label class="campo">Para
            <select value={f.miembro} onChange={(e) => setF({ ...f, miembro: (e.target as HTMLSelectElement).value })}>
              <option value="">Todo el negocio</option>
              {(equipo ?? []).filter((m) => m.atiende && m.activo).map((m) => <option value={m.id}>{m.nombre}</option>)}
            </select>
          </label>
        )}
        <label class="campo">Día<input type="date" value={f.dia} onInput={(e) => setF({ ...f, dia: (e.target as HTMLInputElement).value })} /></label>
        <div class="fila" style={{ flexWrap: 'nowrap' }}>
          <label class="campo crece">De<input type="time" value={f.de} onInput={(e) => setF({ ...f, de: (e.target as HTMLInputElement).value })} /></label>
          <label class="campo crece">A<input type="time" value={f.a} onInput={(e) => setF({ ...f, a: (e.target as HTMLInputElement).value })} /></label>
        </div>
        <label class="campo">Motivo<input value={f.motivo} onInput={(e) => setF({ ...f, motivo: (e.target as HTMLInputElement).value })} /></label>
        <button class="boton">Bloquear</button>
      </form>
    </Dialogo>
  );
}

export function Agenda() {
  const { negocio } = yo.value!;
  const admin = esAdmin();
  const hoy = diaEn(new Date(), negocio.zona);
  const [dia, setDia] = useState(hoy);
  const [filtro, setFiltro] = useState<string | null>(null);
  const [datos, setDatos] = useState<{ citas: Cita[]; bloqueos: { id: string; miembro_id: string | null; inicio: string; fin: string; motivo: string | null }[] } | null>(null);
  const [abierta, setAbierta] = useState<Cita | null>(null);
  const [nueva, setNueva] = useState(false);
  const [bloquear, setBloquear] = useState(false);
  const equipo = useEquipo();
  const cargar = () => api<typeof datos>(`/api/p/citas?desde=${dia}&dias=1${filtro ? `&miembro=${filtro}` : ''}`).then(setDatos);
  useEffect(() => { setDatos(null); cargar(); }, [dia, filtro]);
  const semana = Array.from({ length: 7 }, (_, i) => sumarDias(dia, i - ((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7)));
  const quitarBloqueo = async (id: string) => { await api(`/api/p/bloqueos/${id}`, { method: 'DELETE' }); cargar(); };
  const profesionales = (equipo ?? []).filter((m) => m.atiende && m.activo);
  const citas = (datos?.citas ?? []);
  const total = citas.filter((c) => c.estado !== 'cancelada').reduce((a, c) => a + c.precio, 0);

  return (
    <div class="columna">
      <div class="fila entre">
        <h1 tabIndex={-1} style={{ margin: 0 }}>{admin ? 'Agenda' : 'Mi agenda'}</h1>
        <div class="fila">
          <button class="boton-icono" aria-label="Semana anterior" onClick={() => setDia(sumarDias(dia, -7))}><Icono n="chevron_left" /></button>
          <button class="boton tonal" onClick={() => setDia(hoy)}>Hoy</button>
          <button class="boton-icono" aria-label="Semana siguiente" onClick={() => setDia(sumarDias(dia, 7))}><Icono n="chevron_right" /></button>
        </div>
      </div>
      <div class="dias" role="group" aria-label="Días de la semana">
        {semana.map((d) => {
          const f = new Date(`${d}T12:00:00Z`);
          return (
            <button class="dia" aria-pressed={d === dia} onClick={() => setDia(d)} aria-label={fechaLarga(d)}>
              <small>{new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' }).format(f)}</small>
              <b>{f.getUTCDate()}</b>
              <small>{d === hoy ? 'hoy' : ''}</small>
            </button>
          );
        })}
      </div>
      {admin && profesionales.length > 1 && (
        <div class="chips" role="group" aria-label="Filtrar por profesional">
          <button class="chip" aria-pressed={!filtro} onClick={() => setFiltro(null)}>Todos</button>
          {profesionales.map((m) => <button class="chip" aria-pressed={filtro === m.id} onClick={() => setFiltro(m.id)}><Avatar m={m} chico /> {m.nombre}</button>)}
        </div>
      )}
      <div class="fila entre">
        <p class="tenue" style={{ margin: 0 }}>{fechaLarga(dia)} · {citas.filter((c) => c.estado !== 'cancelada').length} citas · {dinero(total)}</p>
        <button class="boton texto" onClick={() => setBloquear(true)}><Icono n="block" /> Bloquear horario</button>
      </div>
      {!datos && <Cargando />}
      {datos && !citas.length && !datos.bloqueos.length && <div class="vacio">Día libre. Toca “Nueva cita” para agendar a alguien.</div>}
      {datos && [...citas.map((c) => ({ t: c.inicio, c })), ...datos.bloqueos.map((b) => ({ t: b.inicio, b }))]
        .sort((a, z) => a.t.localeCompare(z.t))
        .map((x) => 'c' in x ? <TarjetaCita c={x.c} equipo={equipo} zona={negocio.zona} abrir={() => setAbierta(x.c)} /> : (
          <div class="bloqueo fila entre">
            <span><Icono n="block" /> {hora(x.b.inicio, negocio.zona)}–{hora(x.b.fin, negocio.zona)} · {x.b.motivo ?? 'Bloqueado'} · {x.b.miembro_id ? equipo?.find((m) => m.id === x.b.miembro_id)?.nombre : 'Todo el negocio'}</span>
            <button class="boton texto" onClick={() => quitarBloqueo(x.b.id)}>Quitar</button>
          </div>
        ))}
      <button class="boton fab tocable" onClick={() => setNueva(true)}><Icono n="add" /> Nueva cita</button>
      <DetalleCita cita={abierta} equipo={equipo} alCerrar={() => setAbierta(null)} alCambiar={cargar} />
      <NuevaCita abierta={nueva} alCerrar={() => setNueva(false)} alCrear={cargar} diaInicial={dia} />
      <Bloquear abierto={bloquear} alCerrar={() => setBloquear(false)} alCrear={cargar} dia={dia} />
    </div>
  );
}
