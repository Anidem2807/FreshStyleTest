import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, perfil } from '../api';
import { Barra } from '../components/Barra';
import { Confirmar, Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { dinero, hora } from '../formato';
import { diaEn } from '../../shared/fechas';
import { cancelarLocal, estadoSync, sincronizar, ventasLocales, type VentaLocal } from './cola';
import { enlaceWhatsApp } from './ticket';
import { ReimprimirEtiquetas } from './Etiquetas';

interface VentaServidor {
  folio: string;
  fecha: string;
  vendedor_nombre: string;
  punto_venta: string;
  total: number;
  descuento: number;
  rellenos: number;
  productos: number;
  metodo: VentaLocal['metodo'];
  recibido: number | null;
  cambio: number | null;
  notas: string;
  estado: 'pagada' | 'cancelada';
  venta_items: VentaLocal['items'];
}

type Fila = VentaLocal & { origen: 'telefono' | 'servidor' };

export function Ventas() {
  const hoy = diaEn(new Date());
  const [servidor, setServidor] = useState<VentaServidor[] | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<Fila | null>(null);
  const [confirmar, setConfirmar] = useState<Fila | null>(null);
  const esAdmin = perfil.value?.rol === 'admin';

  const cargar = () =>
    api<VentaServidor[]>(`/api/ventas?dia=${hoy}`)
      .then((d) => { setServidor(d); setError(''); })
      .catch((e) => setError(e.message));

  useEffect(() => {
    sincronizar().finally(cargar);
  }, []);

  // Une lo del servidor con lo que está en el teléfono (incluye lo que aún no se envía).
  const filas = useMemo<Fila[]>(() => {
    const locales = ventasLocales.value.filter((v) => diaEn(new Date(v.fecha)) === hoy);
    const m = new Map<string, Fila>();
    for (const v of servidor ?? [])
      m.set(v.folio, {
        ...v, items: v.venta_items, dispositivo: '', enviada: true, origen: 'servidor',
        total: Number(v.total), descuento: Number(v.descuento), rellenos: Number(v.rellenos), productos: Number(v.productos),
        recibido: v.recibido === null ? null : Number(v.recibido), cambio: v.cambio === null ? null : Number(v.cambio),
      });
    for (const v of locales) m.set(v.folio, { ...m.get(v.folio), ...v, origen: 'telefono' } as Fila);
    return [...m.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [servidor, ventasLocales.value]);

  const pagadas = filas.filter((v) => v.estado === 'pagada');
  const total = pagadas.reduce((s, v) => s + v.total, 0);
  const porMetodo = (['Efectivo', 'Tarjeta', 'Transferencia'] as const).map((m) => [m, pagadas.filter((v) => v.metodo === m).reduce((s, v) => s + v.total, 0)] as const);

  async function cancelar(v: Fila) {
    cancelarLocal(v.folio);
    if (v.origen === 'servidor' && !ventasLocales.value.some((x) => x.folio === v.folio)) {
      try {
        await api(`/api/ventas/${encodeURIComponent(v.folio)}/cancelar`, { method: 'POST' });
      } catch (e) {
        return toast((e as Error).message);
      }
    }
    toast('Venta cancelada');
    setAbierta(null);
    cargar();
  }

  return (
    <main class="pantalla">
      <Barra titulo={esAdmin ? 'Ventas de hoy (todos)' : 'Mis ventas de hoy'}>
        <button class="icon-btn tocable" aria-label="Actualizar" onClick={() => sincronizar().finally(cargar)}>
          <Icono n="sync" />
        </button>
      </Barra>
      <div class="contenido entra" style="display:grid;gap:16px">
        <div class="kpis">
          <div class="kpi"><small>Total del día</small><b>{dinero(total)}</b></div>
          <div class="kpi"><small>Ventas</small><b>{pagadas.length}</b></div>
          {porMetodo.filter(([, n]) => n > 0).map(([m, n]) => (
            <div class="kpi" key={m}><small>{m}</small><b>{dinero(n)}</b></div>
          ))}
        </div>
        {estadoSync.value === 'sin-red' && <p class="aviso info">Sin señal: ves las ventas de este teléfono. Se enviarán solas al volver la conexión.</p>}
        {error && estadoSync.value !== 'sin-red' && <p class="aviso error">{error}</p>}
        {!filas.length && <p class="vacio">Aún no hay ventas hoy.</p>}
        <div class="lista">
          {filas.map((v) => (
            <button key={v.folio} type="button" class={`item tocable ${v.estado === 'cancelada' ? 'cancelada' : ''}`} onClick={() => setAbierta(v)}>
              <span class="lead">{v.items.reduce((s, i) => s + i.cantidad, 0)}</span>
              <span class="txt">
                <b>{v.items.map((i) => `${i.nombre}${i.ml ? ` ${i.ml} ml` : ''}`).join(', ')}</b>
                <small>
                  {hora(v.fecha)} · {v.metodo}{esAdmin ? ` · ${v.vendedor_nombre}` : ''}
                  {v.rechazo ? ' · Rechazada' : !v.enviada ? ' · Por enviar' : v.cancelarPendiente ? ' · Cancelando…' : ''}
                </small>
              </span>
              <b class="num">{dinero(v.total)}</b>
            </button>
          ))}
        </div>
      </div>

      <Hoja abierta={!!abierta} onCerrar={() => setAbierta(null)} titulo={abierta?.folio ?? ''}
        pie={abierta && abierta.estado === 'pagada' && (
          <div style="display:flex;gap:8px">
            <button type="button" class="btn outlined tocable" style="flex:1;color:var(--error);border-color:var(--error)" onClick={() => setConfirmar(abierta)}>
              Cancelar venta
            </button>
            <a class="btn filled tocable" style="flex:1" href={enlaceWhatsApp(abierta)} target="_blank" rel="noopener">
              <Icono n="wa" /> Ticket
            </a>
          </div>
        )}>
        {abierta && (
          <>
            {abierta.rechazo && <p class="aviso error">El servidor rechazó esta venta: {abierta.rechazo}</p>}
            <div class="lista">
              {abierta.items.map((i, n) => (
                <div class="item" key={n}>
                  <span class="txt">
                    <b>{i.cantidad}× {i.nombre}{i.ml ? ` ${i.ml} ml` : ''}</b>
                    {i.rellenado && <small>Relleno FreshStyle −{dinero(i.descuento_relleno)}</small>}
                  </span>
                  <span class="num">{dinero((i.precio_unitario - i.descuento_relleno) * i.cantidad)}</span>
                </div>
              ))}
            </div>
            <div class="totales">
              {abierta.descuento > 0 && <div><span>Descuento</span><span>−{dinero(abierta.descuento)}</span></div>}
              <div class="total"><span>Total</span><span>{dinero(abierta.total)}</span></div>
              <div><span>{abierta.metodo}</span><span>{abierta.cambio ? `Cambio ${dinero(abierta.cambio)}` : ''}</span></div>
              <div><span>{abierta.punto_venta}</span><span>{hora(abierta.fecha)}</span></div>
            </div>
            {abierta.notas && <p class="muted">{abierta.notas}</p>}
            {abierta.estado === 'pagada' && <ReimprimirEtiquetas folio={abierta.folio} items={abierta.items} />}
          </>
        )}
      </Hoja>

      <Confirmar
        abierta={!!confirmar}
        titulo="¿Cancelar esta venta?"
        texto={confirmar ? `${confirmar.folio} por ${dinero(confirmar.total)}. Los mililitros regresan al inventario.` : ''}
        si="Cancelar venta"
        peligro
        onRespuesta={(ok) => {
          const v = confirmar;
          setConfirmar(null);
          if (ok && v) cancelar(v);
        }}
      />
    </main>
  );
}
