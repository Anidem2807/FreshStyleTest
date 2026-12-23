import { useEffect, useState } from 'preact/hooks';
import { api, sesion } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Confirmar, Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { GraficaMeses } from '../components/Grafica';
import { toast } from '../components/toast';
import { dinero } from '../formato';
import { diaEn } from '../../shared/fechas';
import { mesSiguiente } from '../../shared/csv';

// Finanzas del dueño: ingresos de perfumería y barbería, gastos, balance del mes y exportación a Sheets.
interface Resumen {
  perfumeria: number; barberia: number; ingresos: number; gastos: number; balance: number; ventas: number; cortes: number; canceladas: number;
  porMetodo: Record<string, number>; gastosPorNegocio: Record<string, number>;
  barberiaPorMetodo?: Record<string, number>; propinas?: number;
  porBarbero?: { nombre: string; cortes: number; cobrado: number; propinas: number }[];
}
interface Gasto { id: string; fecha: string; concepto: string; monto: number; metodo: string; negocio: string; categoria: string | null; registro: string | null }
interface Datos { mes: string; desde: string; hasta: string; resumen: Resumen; tendencia: { mes: string; perfumeria: number; barberia: number; gastos: number; balance: number }[]; gastos: Gasto[]; categorias: string[] }

const ZONA = 'America/Mexico_City';
const NEGOCIO: Record<string, string> = { perfumeria: 'Perfumería', barberia: 'Barbería', general: 'General' };
const nombreMes = (m: string) => {
  const t = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`));
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const mesAnterior = (m: string) => { const [a, n] = m.split('-').map(Number); return n === 1 ? `${a - 1}-12` : `${a}-${String(n - 1).padStart(2, '0')}`; };
const ultimoDia = (m: string) => new Date(Date.parse(`${mesSiguiente(m)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
const sumarDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fechaCorta = (d: string) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

export function Finanzas() {
  const hoyMes = diaEn(new Date(), ZONA).slice(0, 7);
  const hoy = diaEn(new Date(), ZONA);
  const [mes, setMes] = useState(hoyMes);
  // Desde el inicio se llega con ?dia=hoy para ver solo lo de hoy.
  const [soloHoy] = useState(() => new URLSearchParams(location.search).get('dia') === 'hoy');
  const [modo, setModo] = useState<'mes' | 'rango'>(soloHoy ? 'rango' : 'mes');
  const [desde, setDesde] = useState(soloHoy ? hoy : sumarDias(hoy, -29));
  const [hasta, setHasta] = useState(hoy);
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const [borrar, setBorrar] = useState<Gasto | null>(null);

  const rangoValido = !!desde && !!hasta && desde <= hasta;
  const consulta = modo === 'mes' ? `mes=${mes}` : `desde=${desde}&hasta=${hasta}`;
  const cargar = () => {
    if (modo === 'rango' && !rangoValido) return;
    setD(null);
    api<Datos>(`/api/finanzas?${consulta}`).then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message));
  };
  useEffect(cargar, [consulta]);
  const atajo = (dias: number) => { setDesde(sumarDias(hoy, -(dias - 1))); setHasta(hoy); };
  const periodo = modo === 'mes' ? 'del mes' : 'del rango';

  async function quitar(g: Gasto) {
    try {
      await api(`/api/finanzas/gastos/${g.id}`, { method: 'DELETE' });
      toast('Gasto borrado');
      cargar();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  const r = d?.resumen;
  return (
    <main class="pantalla">
      <Barra titulo="Finanzas" atras="/equipo" />
      <div class="contenido entra" style="display:grid;grid-template-columns:minmax(0,1fr);gap:16px">
        <div class="segmentado compacto" role="group" aria-label="Periodo">
          <button type="button" class="tocable" aria-pressed={modo === 'mes'} onClick={() => setModo('mes')}><Icono n="check" class="check" />Por mes</button>
          <button type="button" class="tocable" aria-pressed={modo === 'rango'} onClick={() => setModo('rango')}><Icono n="check" class="check" />Rango de fechas</button>
        </div>
        {modo === 'rango' ? (
          <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px">
            <div class="fila-2">
              <label class="campo"><span>Desde</span><input type="date" value={desde} max={hasta || hoy} onChange={(e) => setDesde(e.currentTarget.value)} /></label>
              <label class="campo"><span>Hasta</span><input type="date" value={hasta} min={desde} max={hoy} onChange={(e) => setHasta(e.currentTarget.value)} /></label>
            </div>
            <div class="chips envolver">
              {([[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [90, '90 días']] as const).map(([n, t]) => (
                <button key={n} type="button" class="chip tocable" aria-pressed={desde === sumarDias(hoy, -(n - 1)) && hasta === hoy} onClick={() => atajo(n)}>{t}</button>
              ))}
              <button type="button" class="chip tocable" aria-pressed={desde === `${hoy.slice(0, 4)}-01-01` && hasta === hoy} onClick={() => { setDesde(`${hoy.slice(0, 4)}-01-01`); setHasta(hoy); }}>Este año</button>
            </div>
            {!rangoValido && <p class="aviso error">La fecha “desde” debe ser antes de “hasta”.</p>}
          </div>
        ) : (
        <div style="display:flex;align-items:center;justify-content:space-between">
          <button type="button" class="icon-btn tocable" aria-label="Mes anterior" onClick={() => setMes(mesAnterior(mes))}><Icono n="atras" /></button>
          <h1 class="title-m" style="margin:0" aria-live="polite">{nombreMes(mes)}</h1>
          <button type="button" class="icon-btn tocable" aria-label="Mes siguiente" disabled={mes >= hoyMes} onClick={() => setMes(mesSiguiente(mes))} style="transform:scaleX(-1)"><Icono n="atras" /></button>
        </div>
        )}
        {error && <p class="aviso error">{error}</p>}
        {!d && !error && <Cargando />}
        {r && (
          <>
            <div class="kpis">
              <div class="kpi ancho"><small>{modo === 'mes' ? 'Balance del mes' : d!.desde === d!.hasta ? `Balance · ${fechaCorta(d!.desde)}` : `Balance · ${fechaCorta(d!.desde)} al ${fechaCorta(d!.hasta)}`}</small><b class={r.balance < 0 ? 'neg' : ''}>{dinero(r.balance)}</b><small>{dinero(r.ingresos)} de ingresos − {dinero(r.gastos)} de gastos</small></div>
              <div class="kpi"><small>Perfumería · {r.ventas} ventas</small><b>{dinero(r.perfumeria)}</b></div>
              <div class="kpi"><small>Barbería · {r.cortes} cortes</small><b>{dinero(r.barberia)}</b></div>
              <div class="kpi"><small>Gastos</small><b>{dinero(r.gastos)}</b></div>
              <div class="kpi"><small>Efectivo en perfumería</small><b>{dinero(r.porMetodo.Efectivo ?? 0)}</b></div>
            </div>
            {r.barberia > 0 && r.barberiaPorMetodo && (
              <p class="muted" style="margin:0;font-size:.875rem">
                Barbería por método: {Object.entries(r.barberiaPorMetodo).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${dinero(v)}`).join(' · ')}
                {r.propinas ? ` · incluye ${dinero(r.propinas)} de propinas` : ''}
              </p>
            )}
            {(r.porBarbero?.length ?? 0) > 0 && (
              <section style="display:grid;gap:8px" aria-labelledby="por-barbero-t">
                <h2 id="por-barbero-t" class="title-s" style="margin:0">Barbería por barbero</h2>
                <div class="lista">
                  {r.porBarbero!.map((b) => (
                    <div key={b.nombre} class="item">
                      <span class="txt"><b>{b.nombre}</b><small>{b.cortes} {b.cortes === 1 ? 'corte' : 'cortes'}{b.propinas ? ` · ${dinero(b.propinas)} de propinas` : ''}</small></span>
                      <b class="num">{dinero(b.cobrado + b.propinas)}</b>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {r.canceladas > 0 && <p class="muted" style="margin:0;font-size:.875rem">{r.canceladas} {r.canceladas === 1 ? 'venta cancelada' : 'ventas canceladas'} (no cuentan). Revísalas en Supervisión.</p>}

            <section style="display:grid;gap:8px">
              <h2 class="title-s" style="margin:0">Últimos 6 meses</h2>
              <div class="card"><GraficaMeses datos={d!.tendencia.map((t) => ({ mes: t.mes, ingresos: t.perfumeria + t.barberia, gastos: t.gastos }))} /></div>
              <div class="lista tendencia">
                {[...d!.tendencia].reverse().map((t) => (
                  <div key={t.mes} class="item">
                    <span class="txt"><b>{nombreMes(t.mes)}</b><small>Perfumería {dinero(t.perfumeria)} · Barbería {dinero(t.barberia)} · Gastos {dinero(t.gastos)}</small></span>
                    <b class="num" style={t.balance < 0 ? 'color:var(--error)' : ''}>{dinero(t.balance)}</b>
                  </div>
                ))}
              </div>
            </section>

            <section style="display:grid;gap:8px">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <h2 class="title-s" style="margin:0">Gastos {periodo}</h2>
                <button type="button" class="btn tonal tocable" onClick={() => setNuevo(true)}><Icono n="mas" /> Gasto</button>
              </div>
              {!d!.gastos.length && <p class="vacio">Sin gastos registrados {modo === 'mes' ? 'este mes' : 'en estas fechas'}.</p>}
              <div class="lista">
                {d!.gastos.map((g) => (
                  <div key={g.id} class="item">
                    <span class="txt"><b>{g.concepto}</b><small>{fechaCorta(g.fecha)} · {NEGOCIO[g.negocio]}{g.categoria ? ` · ${g.categoria}` : ''} · {g.metodo}</small></span>
                    <b class="num">{dinero(g.monto)}</b>
                    <button type="button" class="icon-btn tocable" aria-label={`Borrar ${g.concepto}`} onClick={() => setBorrar(g)}><Icono n="basura" /></button>
                  </div>
                ))}
              </div>
            </section>

            <Exportar inicio={d!.desde} fin={d!.hasta} />
          </>
        )}
      </div>

      <Hoja abierta={nuevo} onCerrar={() => setNuevo(false)} titulo="Nuevo gasto">
        {nuevo && d && <NuevoGasto categorias={d.categorias} mes={d.hasta.slice(0, 7)} onListo={() => { setNuevo(false); toast('Gasto guardado'); cargar(); }} />}
      </Hoja>
      <Confirmar abierta={!!borrar} titulo="¿Borrar este gasto?" peligro si="Borrar" no="Conservar"
        texto={borrar ? `${borrar.concepto}, ${dinero(borrar.monto)}.` : ''}
        onRespuesta={(ok) => { const g = borrar; setBorrar(null); if (ok && g) quitar(g); }} />
    </main>
  );
}

function NuevoGasto({ categorias, mes, onListo }: { categorias: string[]; mes: string; onListo: () => void }) {
  const hoy = diaEn(new Date(), ZONA);
  const [categoria, setCategoria] = useState('');
  const [negocio, setNegocio] = useState('perfumeria');
  const [metodo, setMetodo] = useState('Efectivo');
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    setGuardando(true);
    try {
      await api('/api/finanzas/gastos', { method: 'POST', json: { monto: Number(String(f.get('monto')).replace(/[^\d.]/g, '')), concepto: f.get('concepto'), fecha: f.get('fecha'), categoria, negocio, metodo } });
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <form class="form" onSubmit={guardar}>
      <div class="fila-2">
        <label class="campo"><span>Monto</span><input name="monto" required inputMode="decimal" placeholder="$0" autocomplete="off" /></label>
        <label class="campo"><span>Fecha</span><input name="fecha" type="date" required defaultValue={hoy.startsWith(mes) ? hoy : ultimoDia(mes)} max={hoy} /></label>
      </div>
      <label class="campo"><span>Concepto</span><input name="concepto" required minLength={2} maxLength={120} placeholder="Ej. 2 litros de Sauvage" autocomplete="off" /></label>
      <div class="campo">
        <span>Categoría</span>
        <div class="chips envolver">
          {categorias.map((c) => <button key={c} type="button" class="chip tocable" aria-pressed={categoria === c} onClick={() => setCategoria(categoria === c ? '' : c)}>{categoria === c && <Icono n="check" />}{c}</button>)}
        </div>
      </div>
      <div class="campo">
        <span>Negocio</span>
        <div class="segmentado compacto" role="group" aria-label="Negocio">
          {Object.entries(NEGOCIO).map(([k, t]) => <button key={k} type="button" class="tocable" aria-pressed={negocio === k} onClick={() => setNegocio(k)}><Icono n="check" class="check" />{t}</button>)}
        </div>
      </div>
      <div class="campo">
        <span>Pagado con</span>
        <div class="segmentado compacto" role="group" aria-label="Método">
          {['Efectivo', 'Tarjeta', 'Transferencia'].map((m) => <button key={m} type="button" class="tocable" aria-pressed={metodo === m} onClick={() => setMetodo(m)}><Icono n="check" class="check" />{m}</button>)}
        </div>
      </div>
      <button class="btn filled grande tocable" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar gasto'}</button>
    </form>
  );
}

const TIPOS: [string, string][] = [['resumen', 'Resumen por día'], ['ventas', 'Ventas'], ['productos', 'Productos vendidos'], ['cortes', 'Cortes'], ['gastos', 'Gastos']];

/** Descarga CSV que abre directo en Google Sheets (Archivo → Importar) o Excel. */
function Exportar({ inicio, fin }: { inicio: string; fin: string }) {
  const [desde, setDesde] = useState(inicio);
  const [hasta, setHasta] = useState(fin);
  const [bajando, setBajando] = useState('');
  useEffect(() => { setDesde(inicio); setHasta(fin); }, [inicio, fin]);

  async function bajar(tipo: string) {
    setBajando(tipo);
    try {
      const r = await fetch(`/api/finanzas/exportar?tipo=${tipo}&desde=${desde}&hasta=${hasta}`, { headers: { Authorization: `Bearer ${sesion.value?.access_token ?? ''}` } });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || 'No se pudo exportar');
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `somosstyle-${tipo}-${desde}_a_${hasta}.csv` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Archivo descargado. Ábrelo en Google Sheets con Archivo → Importar.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBajando('');
    }
  }

  return (
    <section class="card" style="display:grid;gap:12px">
      <b style="display:flex;gap:8px;align-items:center"><Icono n="descargar" /> Exportar a Sheets o Excel</b>
      <div class="fila-2">
        <label class="campo"><span>Desde</span><input type="date" value={desde} max={hasta} onInput={(e) => setDesde(e.currentTarget.value)} /></label>
        <label class="campo"><span>Hasta</span><input type="date" value={hasta} min={desde} onInput={(e) => setHasta(e.currentTarget.value)} /></label>
      </div>
      <div class="exportar">
        {TIPOS.map(([t, n]) => (
          <button key={t} type="button" class="btn tonal tocable" disabled={!!bajando || !desde || !hasta} onClick={() => bajar(t)}>
            {bajando === t ? 'Preparando…' : n}
          </button>
        ))}
      </div>
    </section>
  );
}
