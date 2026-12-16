import { useEffect, useState } from 'preact/hooks';
import type { Movimiento } from '../../shared/tipos';
import { mesSiguiente } from '../../shared/csv';
import { diaEn } from '../../shared/fechas';
import { api, sesion, yo } from '../api';
import { dinero, fechaCorta } from '../formato';
import { Cargando, Dialogo, Icono, avisar } from '../components/ui';
import { useEquipo } from './Agenda';

const mesAnterior = (m: string) => { const [a, b] = m.split('-').map(Number); return b === 1 ? `${a - 1}-12` : `${a}-${String(b - 1).padStart(2, '0')}`; };
const nombreMes = (m: string) => { const t = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`)); return t[0].toUpperCase() + t.slice(1); };

export function Finanzas() {
  const neg = yo.value!.negocio;
  const [mes, setMes] = useState(diaEn(new Date(), neg.zona).slice(0, 7));
  const [movs, setMovs] = useState<Movimiento[] | null>(null);
  const [nuevo, setNuevo] = useState<'ingreso' | 'gasto' | null>(null);
  const equipo = useEquipo();
  const cargar = () => api<{ movimientos: Movimiento[] }>(`/api/p/finanzas?mes=${mes}`).then((r) => setMovs(r.movimientos));
  useEffect(() => { setMovs(null); cargar(); }, [mes]);

  const ingresos = (movs ?? []).filter((m) => m.tipo === 'ingreso');
  const gastos = (movs ?? []).filter((m) => m.tipo === 'gasto');
  const suma = (l: Movimiento[]) => l.reduce((a, m) => a + m.monto, 0);
  const porMiembro = new Map<string, number>();
  for (const m of ingresos) if (m.miembro_id) porMiembro.set(m.miembro_id, (porMiembro.get(m.miembro_id) ?? 0) + m.monto);
  const porMetodo = new Map<string, number>();
  for (const m of ingresos) porMetodo.set(m.metodo, (porMetodo.get(m.metodo) ?? 0) + m.monto);
  const max = Math.max(1, ...porMiembro.values());

  const exportar = async () => {
    const r = await fetch(`/api/p/finanzas?mes=${mes}&formato=csv`, { headers: { Authorization: `Bearer ${sesion.value?.access_token}`, 'X-Negocio': localStorage.getItem('negocio') ?? '' } });
    if (!r.ok) return avisar('No se pudo exportar');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = `${neg.slug}-${mes}.csv`;
    a.click();
  };
  const [porBorrar, setPorBorrar] = useState<Movimiento | null>(null);
  const borrar = async () => {
    if (!porBorrar) return;
    await api(`/api/p/movimientos/${porBorrar.id}`, { method: 'DELETE' });
    setPorBorrar(null);
    avisar('Movimiento borrado');
    cargar();
  };
  // Movimientos agrupados por día, del más reciente al más antiguo.
  const porDia = new Map<string, Movimiento[]>();
  for (const m of [...(movs ?? [])].sort((a, b) => b.fecha.localeCompare(a.fecha))) porDia.set(m.fecha, [...(porDia.get(m.fecha) ?? []), m]);

  return (
    <div class="columna">
      <div class="fila entre">
        <h1 tabIndex={-1} style={{ margin: 0 }}>Finanzas</h1>
        <div class="fila" data-tour="mes">
          <button class="boton-icono" aria-label="Mes anterior" onClick={() => setMes(mesAnterior(mes))}><Icono n="chevron_left" /></button>
          <b>{nombreMes(mes)}</b>
          <button class="boton-icono" aria-label="Mes siguiente" onClick={() => setMes(mesSiguiente(mes))}><Icono n="chevron_right" /></button>
        </div>
      </div>
      {!movs ? <Cargando /> : (
        <>
          <div class="kpis">
            <div class="kpi"><span class="tenue chico">Ingresos</span><b>{dinero(suma(ingresos))}</b></div>
            <div class="kpi"><span class="tenue chico">Gastos</span><b>{dinero(suma(gastos))}</b></div>
            <div class="kpi"><span class="tenue chico">Balance</span><b style={{ color: suma(ingresos) - suma(gastos) < 0 ? 'var(--error)' : undefined }}>{dinero(suma(ingresos) - suma(gastos))}</b></div>
            <div class="kpi"><span class="tenue chico">Servicios cobrados</span><b>{ingresos.filter((m) => m.cita_id).length}</b></div>
          </div>
          <div class="fila">
            <div class="dos" style={{ flex: 1, minWidth: 260 }} data-tour="registrar">
              <button class="boton contorno tocable" onClick={() => setNuevo('ingreso')}><Icono n="add" /> Registrar ingreso</button>
              <button class="boton contorno tocable" onClick={() => setNuevo('gasto')}><Icono n="remove" /> Registrar gasto</button>
            </div>
            <button class="boton texto" data-tour="exportar" onClick={exportar}><Icono n="download" /> Excel / Sheets</button>
          </div>
          <div class="fin-rejilla">
          {porMiembro.size > 0 && (
            <section class="tarjeta columna fin-lado">
              <h3>Ingresos por profesional</h3>
              {[...porMiembro.entries()].sort((a, b) => b[1] - a[1]).map(([id, t]) => (
                <div class="columna" style={{ gap: 4 }}>
                  <div class="fila entre"><span>{equipo?.find((m) => m.id === id)?.nombre ?? '—'}</span><b>{dinero(t)}</b></div>
                  <div class="barra-grafica"><div style={{ width: `${(t / max) * 100}%` }} /></div>
                </div>
              ))}
              <p class="chico tenue" style={{ margin: 0 }}>Por método: {[...porMetodo.entries()].map(([k, v]) => `${k} ${dinero(v)}`).join(' · ')}</p>
            </section>
          )}
          <section class="columna fin-movs">
            <h3 data-tour="movs">Movimientos</h3>
            {!movs.length && <div class="vacio">Sin movimientos este mes. Cada cita que marques como atendida entra aquí sola.</div>}
            {[...porDia.entries()].map(([fecha, lista], i) => {
              const neto = lista.reduce((a, m) => a + (m.tipo === 'ingreso' ? m.monto : -m.monto), 0);
              return (
                <details class="dia-movs" open={i < 3}>
                  <summary><span class="crece">{fechaCorta(fecha)}</span><span class="tenue chico">{lista.length} mov.</span><b class="num">{neto < 0 ? '−' : '+'}{dinero(Math.abs(neto))}</b></summary>
                  <div class="lista">
                    {lista.map((m) => (
                      <div class="item">
                        <Icono n={m.tipo === 'ingreso' ? 'south_west' : 'north_east'} />
                        <span class="crece"><b>{m.concepto}</b><br /><small class="tenue">{m.categoria} · {m.metodo}</small></span>
                        <b class="num" style={{ color: m.tipo === 'gasto' ? 'var(--error)' : 'var(--exito)' }}>{m.tipo === 'gasto' ? '−' : '+'}{dinero(m.monto)}</b>
                        {!m.cita_id && <button class="boton-icono" aria-label="Borrar" onClick={() => setPorBorrar(m)}><Icono n="delete" /></button>}
                      </div>
                    ))}
                  </div>
                </details>
              );
            })}
          </section>
          </div>
        </>
      )}
      <Dialogo abierto={!!porBorrar} alCerrar={() => setPorBorrar(null)} titulo="¿Borrar movimiento?">
        {porBorrar && <p style={{ margin: 0 }}>{porBorrar.concepto} · {dinero(porBorrar.monto)}</p>}
        <div class="dos">
          <button class="boton contorno" onClick={() => setPorBorrar(null)}>No</button>
          <button class="boton peligro-lleno" onClick={borrar}>Sí, borrar</button>
        </div>
      </Dialogo>
      <NuevoMovimiento tipo={nuevo} alCerrar={() => setNuevo(null)} alGuardar={cargar} />
    </div>
  );
}

const CATEGORIAS_GASTO = ['Renta', 'Insumos', 'Sueldos y comisiones', 'Luz, agua, internet', 'Publicidad', 'Mantenimiento', 'Otros'];

function NuevoMovimiento({ tipo, alCerrar, alGuardar }: { tipo: 'ingreso' | 'gasto' | null; alCerrar: () => void; alGuardar: () => void }) {
  const [f, setF] = useState({ concepto: '', monto: '', categoria: '', metodo: 'efectivo', fecha: new Date().toISOString().slice(0, 10) });
  const guardar = async (e: Event) => {
    e.preventDefault();
    try {
      await api('/api/p/movimientos', { method: 'POST', json: { ...f, tipo, monto: Number(f.monto) } });
      avisar('Guardado');
      setF({ ...f, concepto: '', monto: '' });
      alGuardar();
      alCerrar();
    } catch (err) {
      avisar((err as Error).message);
    }
  };
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  return (
    <Dialogo abierto={!!tipo} alCerrar={alCerrar} titulo={tipo === 'gasto' ? 'Nuevo gasto' : 'Nuevo ingreso'}>
      <form class="columna" onSubmit={guardar}>
        <label class="campo">Concepto<input value={f.concepto} onInput={set('concepto')} required placeholder={tipo === 'gasto' ? 'Renta de diciembre' : 'Venta de producto'} /></label>
        <label class="campo">Monto<input type="number" inputMode="decimal" min="1" step="0.01" value={f.monto} onInput={set('monto')} required /></label>
        <label class="campo">Categoría<input value={f.categoria} onInput={set('categoria')} list="cats-mov" /></label>
        <datalist id="cats-mov">{(tipo === 'gasto' ? CATEGORIAS_GASTO : ['Productos', 'Servicios', 'Otros']).map((c) => <option value={c} />)}</datalist>
        <div class="fila" style={{ flexWrap: 'nowrap' }}>
          <label class="campo crece">Método<select value={f.metodo} onChange={set('metodo')}><option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option><option value="otro">Otro</option></select></label>
          <label class="campo crece">Fecha<input type="date" value={f.fecha} onInput={set('fecha')} /></label>
        </div>
        <button class="boton grande">Guardar</button>
      </form>
    </Dialogo>
  );
}
