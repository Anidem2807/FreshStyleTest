import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { Icono } from '../components/Icono';
import { GraficaMeses } from '../components/Grafica';
import { dinero } from '../formato';
import { ZONA, horaCita } from '../agenda/util';
import { diaEn } from '../../shared/fechas';

// Lo importante de hoy a la vista: primero la agenda del día completa (de todos los barberos para el
// administrador), luego lo que entró hoy en cada negocio (barbería y perfumes por separado), balance del mes y existencia baja, con acciones a un toque.
// Cada cita abre la agenda en esa cita para cobrarla, confirmarla o moverla ahí mismo.
interface Venta { folio: string; fecha: string; vendedor_nombre: string; total: number; metodo: string; estado: string }
interface Cita {
  id: string; inicio: string; estado: string; precio: number; origen?: string; barbero_id?: string;
  servicios: { nombre: string } | null; clientes: { nombre: string } | null; barbero?: { nombre: string } | null;
}
interface Fin { resumen: { balance: number; ingresos: number; gastos: number }; tendencia: { mes: string; perfumeria: number; barberia: number; gastos: number }[] }

/** Lo que entró hoy en la barbería (cobros con propina). */
interface Barberia { barberia: number; cortes: number; propinas: number }

interface Conteo { visitas: number; personas: number }
interface Visitas { hoy: Conteo; semana: Conteo; mes: Conteo }

const ESTADO: Record<string, string> = { pendiente: 'Agendada', confirmada: 'Confirmada', completada: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No vino' };

/** Debajo del monto: cuántos cortes, y la propina si hubo. Sin cortes puede haber anticipos o citas de otro día. */
function textoBarberia({ barberia, cortes, propinas }: Barberia) {
  if (!cortes) return barberia ? 'De anticipos o citas de otro día' : 'Aún sin cobros';
  return `${cortes} ${cortes === 1 ? 'corte' : 'cortes'}${propinas ? ` · ${dinero(propinas)} de propina` : ''}`;
}

export function Tablero({ permitidos, bajos, rol }: { permitidos: string[]; bajos: number; rol?: string }) {
  const pos = permitidos.includes('pos');
  const agenda = permitidos.includes('agenda');
  const admin = permitidos.includes('admin');
  const [ventas, setVentas] = useState<Venta[] | null>(null);
  const [citas, setCitas] = useState<Cita[] | null>(null);
  const [barberos, setBarberos] = useState<{ id: string; nombre: string }[]>([]);
  const [fin, setFin] = useState<Fin | null>(null);
  const [barberia, setBarberia] = useState<Barberia | null>(null);
  const [visitas, setVisitas] = useState<Visitas | null>(null);

  useEffect(() => {
    if (pos) api<Venta[]>('/api/ventas').then(setVentas).catch(() => setVentas([]));
    if (admin) api<Fin>('/api/finanzas').then(setFin).catch(() => {});
    if (admin) api<Visitas>('/api/visitas').then(setVisitas).catch(() => {});
  }, []);
  // Lo cobrado hoy en la barbería se refresca al mismo ritmo que la agenda. Si falla, se queda el último dato.
  useEffect(() => {
    if (!admin) return;
    const cargar = () => api<Barberia>('/api/finanzas/hoy').then(setBarberia).catch(() => {});
    cargar();
    const alVolver = () => { if (document.visibilityState === 'visible') cargar(); };
    const cada = setInterval(alVolver, 60_000);
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(cada); document.removeEventListener('visibilitychange', alVolver); };
  }, []);
  // La agenda del día se refresca sola (cada minuto y al volver a la pestaña), igual que en la Agenda.
  useEffect(() => {
    if (!agenda) return;
    const cargar = () =>
      api<{ citas: Cita[]; barberos?: { id: string; nombre: string }[] }>(admin ? '/api/agenda/panel?barbero=todos' : '/api/agenda/panel')
        .then((r) => { setCitas(r.citas ?? []); setBarberos(r.barberos ?? []); })
        .catch(() => setCitas((c) => c ?? []));
    cargar();
    const alVolver = () => { if (document.visibilityState === 'visible') cargar(); };
    const cada = setInterval(alVolver, 60_000);
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(cada); document.removeEventListener('visibilitychange', alVolver); };
  }, []);

  const pagadas = (ventas ?? []).filter((v) => v.estado === 'pagada');
  const totalHoy = pagadas.reduce((n, v) => n + Number(v.total), 0);
  const activas = (citas ?? []).filter((c) => !['cancelada', 'no_asistio'].includes(c.estado));
  const ahora = Date.now();
  const siguiente = activas.find((c) => Date.parse(c.inicio) > ahora - 15 * 60e3 && c.estado !== 'completada');
  const porConfirmar = activas.filter((c) => c.estado === 'pendiente').length;
  // Con varios barberos, cada cita dice de quién es (con un punto de color fijo por barbero).
  const varios = barberos.length > 1;
  const tono = (id?: string) => Math.max(0, barberos.findIndex((b) => b.id === id)) % 4;
  const diaHoy = diaEn(new Date(), ZONA);
  const abrirCita = (c: Cita) => `/equipo/agenda?dia=${diaHoy}${c.barbero_id ? `&barbero=${c.barbero_id}` : ''}&cita=${c.id}`;
  const hoy = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' }).format(new Date());

  return (
    <section class="tablero" aria-label="Resumen de hoy">
      <header class="tablero-cab">
        <h2 class="title-m">{hoy.charAt(0).toUpperCase() + hoy.slice(1)}{rol && <small class="tablero-rol"> · {rol}</small>}</h2>
        <div class="acciones-rapidas">
          {pos && <a class="btn filled tocable" href="/equipo/vender"><Icono n="bolsa" />Vender <kbd>V</kbd></a>}
          {agenda && <a class="btn tonal tocable" href="/equipo/agenda"><Icono n="calendario" />Agenda <kbd>A</kbd></a>}
          {admin && <a class="btn tonal tocable" href="/equipo/finanzas"><Icono n="grafica" />Finanzas <kbd>F</kbd></a>}
        </div>
      </header>

      <div class="kpis tablero-kpis">
        {admin && (
          <a class="kpi tocable" href="/equipo/finanzas?dia=hoy">
            <small>Barbería hoy</small>
            <b>{barberia ? dinero(barberia.barberia) : '…'}</b>
            <small>{barberia ? textoBarberia(barberia) : 'Cargando'}</small>
          </a>
        )}
        {pos && (
          <a class="kpi tocable" href="/equipo/ventas">
            <small>Perfumes hoy</small>
            <b>{ventas ? dinero(totalHoy) : '…'}</b>
            <small>{ventas ? `${pagadas.length} ${pagadas.length === 1 ? 'venta' : 'ventas'}` : 'Cargando'}</small>
          </a>
        )}
        {agenda && (
          <a class="kpi tocable" href="/equipo/agenda">
            <small>Citas de hoy</small>
            <b>{citas ? activas.length : '…'}</b>
            <small>{siguiente ? `Sigue: ${horaCita(siguiente.inicio)} · ${siguiente.clientes?.nombre?.split(' ')[0] ?? ''}` : citas ? (activas.length ? 'Todas atendidas' : 'Sin citas hoy') : 'Cargando'}</small>
          </a>
        )}
        {agenda && (
          <a class={`kpi tocable ${porConfirmar ? 'pendiente' : ''}`} href="/equipo/agenda">
            <small>Por confirmar</small>
            <b>{citas ? porConfirmar : '…'}</b>
            <small>{citas ? (porConfirmar ? 'Agendadas sin confirmar' : 'Todo confirmado') : 'Cargando'}</small>
          </a>
        )}
        {admin && (
          <a class="kpi tocable" href="/equipo/finanzas">
            <small>Balance del mes</small>
            <b class={fin && fin.resumen.balance < 0 ? 'neg' : ''}>{fin ? dinero(fin.resumen.balance) : '…'}</b>
            <small>{fin ? `${dinero(fin.resumen.ingresos)} entraron` : 'Cargando'}</small>
          </a>
        )}
        {admin && visitas && (
          <a class="kpi tocable" href="/catalogo">
            <small>Visitas al catálogo hoy</small>
            <b>{visitas.hoy.visitas.toLocaleString('es-MX')}</b>
            <small>{visitas.hoy.personas.toLocaleString('es-MX')} {visitas.hoy.personas === 1 ? 'persona' : 'personas'}</small>
            <small>7 días {visitas.semana.visitas.toLocaleString('es-MX')} · Mes {visitas.mes.visitas.toLocaleString('es-MX')}</small>
          </a>
        )}
        {permitidos.includes('inventario') && (
          <a class={`kpi tocable ${bajos ? 'alerta' : ''}`} href="/equipo/inventario">
            <small>Por agotarse</small>
            <b>{bajos}</b>
            <small>{bajos ? 'Revisa existencia' : 'Todo en orden'}</small>
          </a>
        )}
      </div>

      <div class="tablero-cols">
        {agenda && (
          <section class="card tablero-lista tablero-agenda" aria-labelledby="t-agenda">
            <h3 class="title-s" id="t-agenda">{admin ? 'Agenda de hoy' : 'Tus citas de hoy'} <a href="/equipo/agenda">Ver agenda</a></h3>
            {!citas && [0, 1, 2].map((i) => <div key={i} class="esqueleto-renglon" aria-hidden="true" />)}
            {citas && !citas.length && <p class="muted">No hay citas hoy. Comparte el QR de reservas para que lleguen más.</p>}
            <ul>
              {(citas ?? []).map((c) => (
                <li key={c.id} class={`estado-${c.estado} ${c === siguiente ? 'siguiente' : ''}`}>
                  <a class="tocable" href={abrirCita(c)}>
                    <time>{horaCita(c.inicio)}</time>
                    <span>
                      <b>{c.clientes?.nombre ?? 'Cliente'}</b>
                      <small>
                        {varios && c.barbero?.nombre && <span class={`quien t${tono(c.barbero_id)}`}><i aria-hidden="true" />{c.barbero.nombre.split(' ')[0]}</span>}
                        {c.servicios?.nombre}{c.origen === 'en_linea' ? ' · en línea' : ''}
                      </small>
                    </span>
                    <em>{c === siguiente ? 'Sigue' : ESTADO[c.estado] ?? c.estado}</em>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div class="tablero-lado">
        {admin && fin && (
          <div class="card tablero-grafica">
            <h3 class="title-s">Ingresos contra gastos</h3>
            <GraficaMeses datos={fin.tendencia.map((t) => ({ mes: t.mes, ingresos: t.perfumeria + t.barberia, gastos: t.gastos }))} alto={180} />
          </div>
        )}
        {pos && (
          <div class="card tablero-lista">
            <h3 class="title-s">Últimas ventas <a href="/equipo/ventas">Ver todo</a></h3>
            {ventas && !ventas.length && <p class="muted">Aún no hay ventas hoy.</p>}
            <ul>
              {(ventas ?? []).slice(0, 6).map((v) => (
                <li key={v.folio} class={v.estado !== 'pagada' ? 'estado-cancelada' : ''}>
                  <time>{horaCita(v.fecha)}</time>
                  <span><b>{dinero(Number(v.total))}</b><small>{v.vendedor_nombre} · {v.metodo}</small></span>
                  <em>{v.estado === 'pagada' ? v.folio.split('-').pop() : 'Cancelada'}</em>
                </li>
              ))}
            </ul>
          </div>
        )}
        </div>
      </div>
    </section>
  );
}
