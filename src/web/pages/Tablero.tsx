import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { Icono } from '../components/Icono';
import { GraficaMeses } from '../components/Grafica';
import { dinero } from '../formato';
import { horaCita } from '../agenda/util';

// Lo importante de hoy a la vista: ventas, citas, balance del mes y existencia baja,
// con acciones a un toque. En laptop se acomoda en columnas tipo tablero.
interface Venta { folio: string; fecha: string; vendedor_nombre: string; total: number; metodo: string; estado: string }
interface Cita { id: string; inicio: string; estado: string; precio: number; servicios: { nombre: string } | null; clientes: { nombre: string } | null }
interface Fin { resumen: { balance: number; ingresos: number; gastos: number }; tendencia: { mes: string; perfumeria: number; barberia: number; gastos: number }[] }

const ESTADO: Record<string, string> = { pendiente: 'Agendada', confirmada: 'Confirmada', completada: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No vino' };

export function Tablero({ permitidos, bajos }: { permitidos: string[]; bajos: number }) {
  const pos = permitidos.includes('pos');
  const agenda = permitidos.includes('agenda');
  const admin = permitidos.includes('admin');
  const [ventas, setVentas] = useState<Venta[] | null>(null);
  const [citas, setCitas] = useState<Cita[] | null>(null);
  const [fin, setFin] = useState<Fin | null>(null);

  useEffect(() => {
    if (pos) api<Venta[]>('/api/ventas').then(setVentas).catch(() => setVentas([]));
    if (agenda) api<{ citas: Cita[] }>(admin ? '/api/agenda/panel?barbero=todos' : '/api/agenda/panel').then((r) => setCitas(r.citas ?? [])).catch(() => setCitas([]));
    if (admin) api<Fin>('/api/finanzas').then(setFin).catch(() => {});
  }, []);

  const pagadas = (ventas ?? []).filter((v) => v.estado === 'pagada');
  const totalHoy = pagadas.reduce((n, v) => n + Number(v.total), 0);
  const activas = (citas ?? []).filter((c) => !['cancelada', 'no_asistio'].includes(c.estado));
  const ahora = Date.now();
  const siguiente = activas.find((c) => Date.parse(c.inicio) > ahora - 15 * 60e3 && c.estado !== 'completada');
  const hoy = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' }).format(new Date());

  return (
    <section class="tablero" aria-label="Resumen de hoy">
      <header class="tablero-cab">
        <h2 class="title-m">{hoy.charAt(0).toUpperCase() + hoy.slice(1)}</h2>
        <div class="acciones-rapidas">
          {pos && <a class="btn filled tocable" href="/equipo/vender"><Icono n="bolsa" />Vender <kbd>V</kbd></a>}
          {agenda && <a class="btn tonal tocable" href="/equipo/agenda"><Icono n="calendario" />Agenda <kbd>A</kbd></a>}
          {admin && <a class="btn tonal tocable" href="/equipo/finanzas"><Icono n="grafica" />Finanzas <kbd>F</kbd></a>}
        </div>
      </header>

      <div class="kpis tablero-kpis">
        {pos && (
          <a class="kpi tocable" href="/equipo/ventas">
            <small>Ventas de hoy</small>
            <b>{ventas ? dinero(totalHoy) : '…'}</b>
            <small>{ventas ? `${pagadas.length} ${pagadas.length === 1 ? 'venta' : 'ventas'}` : 'Cargando'}</small>
          </a>
        )}
        {agenda && (
          <a class="kpi tocable" href="/equipo/agenda">
            <small>Citas de hoy</small>
            <b>{citas ? activas.length : '…'}</b>
            <small>{siguiente ? `Sigue: ${horaCita(siguiente.inicio)} · ${siguiente.clientes?.nombre?.split(' ')[0] ?? ''}` : citas ? 'Sin más citas hoy' : 'Cargando'}</small>
          </a>
        )}
        {admin && (
          <a class="kpi tocable" href="/equipo/finanzas">
            <small>Balance del mes</small>
            <b class={fin && fin.resumen.balance < 0 ? 'neg' : ''}>{fin ? dinero(fin.resumen.balance) : '…'}</b>
            <small>{fin ? `${dinero(fin.resumen.ingresos)} entraron` : 'Cargando'}</small>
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
        {admin && fin && (
          <div class="card tablero-grafica">
            <h3 class="title-s">Ingresos contra gastos</h3>
            <GraficaMeses datos={fin.tendencia.map((t) => ({ mes: t.mes, ingresos: t.perfumeria + t.barberia, gastos: t.gastos }))} alto={180} />
          </div>
        )}
        {agenda && (
          <div class="card tablero-lista">
            <h3 class="title-s">Agenda de hoy <a href="/equipo/agenda">Ver todo</a></h3>
            {citas && !citas.length && <p class="muted">No hay citas hoy.</p>}
            <ul>
              {(citas ?? []).slice(0, 8).map((c) => (
                <li key={c.id} class={`estado-${c.estado} ${c === siguiente ? 'siguiente' : ''}`}>
                  <time>{horaCita(c.inicio)}</time>
                  <span><b>{c.clientes?.nombre ?? 'Cliente'}</b><small>{c.servicios?.nombre}</small></span>
                  <em>{c === siguiente ? 'Sigue' : ESTADO[c.estado] ?? c.estado}</em>
                </li>
              ))}
            </ul>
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
    </section>
  );
}
