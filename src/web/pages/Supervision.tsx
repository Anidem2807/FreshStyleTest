import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Icono } from '../components/Icono';
import { dinero } from '../formato';
import { diaEn } from '../../shared/fechas';
import { sumarDias } from '../../shared/agenda';

// Supervisión para el dueño: lo que pasó mientras delega (ventas por vendedor, cancelaciones, ajustes y bitácora).
interface Vendedor { nombre: string; ventas: number; total: number; canceladas: number; totalCancelado: number; efectivo: number }
interface Datos {
  vendedores: Vendedor[];
  canceladas: { folio: string; fecha: string; vendedor: string; total: number; cancelada_en: string | null }[];
  conteos: { esperado_ml: number | null; contado_ml: number; diferencia_ml: number; motivo: string; usuario_nombre: string; creado: string; perfumes: { codigo: number; nombre: string } }[];
  bitacora: { id: number; usuario_nombre: string; accion: string; detalle: Record<string, unknown>; creado: string }[];
}
type Rango = 'hoy' | 'semana' | 'mes';

const ZONA = 'America/Mexico_City';
const cuando = (iso: string) => new Intl.DateTimeFormat('es-MX', { timeZone: ZONA, weekday: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const ml = (n: number) => `${Math.round(Number(n))} ml`;

/** Frase corta para cada acción de la bitácora. */
function describir(a: string, d: Record<string, unknown>) {
  const s = (k: string) => String(d[k] ?? '');
  switch (a) {
    case 'venta.revisar': return `Revisar venta ${s('folio')}: ${Array.isArray(d.motivos) ? (d.motivos as string[]).join('; ') : ''}`;
    case 'venta.cancelar': return `Canceló la venta ${s('folio')} de ${s('vendedor')} (${dinero(Number(d.total))})`;
    case 'inventario.conteo': return `Contó ${s('perfume_id')}: ${ml(Number(d.contado_ml))}${Number(d.diferencia_ml) ? ` (${Number(d.diferencia_ml) > 0 ? '+' : ''}${ml(Number(d.diferencia_ml))}${d.motivo ? `, ${s('motivo')}` : ''})` : ', cuadró'}`;
    case 'inventario.entrada': return `Entrada de ${ml(Number(d.ml))} de ${s('perfume_id')}${d.nota ? ` · ${s('nota')}` : ''}`;
    case 'inventario.minimo': return `Cambió la alerta de existencia a ${ml(Number(d.ml))}`;
    case 'catalogo.agregar': return `Agregó el perfume ${s('nombre')}`;
    case 'catalogo.editar': return `Editó ${s('perfume_id')}${'activo' in d ? (d.activo ? ' (a la venta)' : ' (fuera de venta)') : ''}${d.precios ? ' · precios' : ''}`;
    case 'gasto.agregar': return `Registró gasto: ${s('concepto')} ${dinero(Number(d.monto))}`;
    case 'gasto.borrar': return `Borró el gasto ${s('concepto')} ${dinero(Number(d.monto))}`;
    case 'finanzas.exportar': return `Exportó ${s('tipo')} (${s('desde')} a ${s('hasta')})`;
    case 'equipo.crear': return `Creó la cuenta de ${s('nombre')} (${s('rol')})`;
    case 'equipo.editar': return `Cambió una cuenta del equipo${'activo' in d ? (d.activo ? ': activó' : ': pausó') : ''}${d.permisos ? ': permisos' : ''}${d.rol ? `: rol ${s('rol')}` : ''}`;
    case 'lealtad.canjear': return `Canjeó un premio de lealtad: ${s('premio')}`;
    case 'lealtad.ajustar': return `Ajustó la tarjeta de lealtad: ${s('sellos')} cortes, ${s('premio')}`;
    default: return a;
  }
}

export function Supervision() {
  const hoy = diaEn(new Date(), ZONA);
  const [rango, setRango] = useState<Rango>('hoy');
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const desde = rango === 'hoy' ? hoy : rango === 'semana' ? sumarDias(hoy, -6) : `${hoy.slice(0, 7)}-01`;

  useEffect(() => {
    setD(null);
    api<Datos>(`/api/supervision?desde=${desde}&hasta=${hoy}`).then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message));
  }, [rango]);

  return (
    <main class="pantalla">
      <Barra titulo="Supervisión" atras="/equipo" />
      <div class="contenido entra" style="display:grid;gap:16px">
        <div class="segmentado" role="group" aria-label="Periodo">
          {([['hoy', 'Hoy'], ['semana', '7 días'], ['mes', 'Este mes']] as const).map(([k, t]) => (
            <button key={k} type="button" class="tocable" aria-pressed={rango === k} onClick={() => setRango(k)}><Icono n="check" class="check" />{t}</button>
          ))}
        </div>
        {error && <p class="aviso error">{error}</p>}
        {!d && !error && <Cargando />}
        {d && (
          <>
            <section style="display:grid;gap:8px">
              <h2 class="title-s" style="margin:0">Ventas por vendedor</h2>
              {!d.vendedores.length && <p class="vacio">Sin ventas en este periodo.</p>}
              <div class="lista">
                {d.vendedores.map((v) => (
                  <div key={v.nombre} class="item">
                    <span class="txt">
                      <b>{v.nombre}</b>
                      <small>{v.ventas} {v.ventas === 1 ? 'venta' : 'ventas'} · efectivo {dinero(v.efectivo)}{v.canceladas ? ` · ` : ''}{v.canceladas ? <span style="color:var(--error)">{v.canceladas} canceladas ({dinero(v.totalCancelado)})</span> : ''}</small>
                    </span>
                    <b class="num">{dinero(v.total)}</b>
                  </div>
                ))}
              </div>
            </section>

            <section style="display:grid;gap:8px">
              <h2 class="title-s" style="margin:0">Cancelaciones</h2>
              {!d.canceladas.length && <p class="vacio">Ninguna. 👌</p>}
              <div class="lista">
                {d.canceladas.map((v) => (
                  <div key={v.folio} class="item">
                    <span class="txt"><b>{v.folio} · {v.vendedor}</b><small>Vendida {cuando(v.fecha)}{v.cancelada_en ? ` · cancelada ${cuando(v.cancelada_en)}` : ''}</small></span>
                    <b class="num" style="color:var(--error)">{dinero(v.total)}</b>
                  </div>
                ))}
              </div>
            </section>

            <section style="display:grid;gap:8px">
              <h2 class="title-s" style="margin:0">Ajustes de inventario</h2>
              {!d.conteos.length && <p class="vacio">Sin conteos en este periodo.</p>}
              <div class="lista">
                {d.conteos.map((k, i) => (
                  <div key={i} class="item">
                    <span class="txt"><b>#{k.perfumes.codigo} {k.perfumes.nombre}</b><small>{cuando(k.creado)} · {k.usuario_nombre}{k.motivo ? ` · ${k.motivo}` : ''}</small></span>
                    <b class="num" style={Number(k.diferencia_ml) < 0 ? 'color:var(--error)' : ''}>{k.esperado_ml === null ? `Inicio ${ml(k.contado_ml)}` : Number(k.diferencia_ml) ? `${Number(k.diferencia_ml) > 0 ? '+' : ''}${ml(k.diferencia_ml)}` : 'Cuadró'}</b>
                  </div>
                ))}
              </div>
            </section>

            <section style="display:grid;gap:8px">
              <h2 class="title-s" style="margin:0">Bitácora</h2>
              {!d.bitacora.length && <p class="vacio">Sin movimientos del equipo.</p>}
              <div class="lista">
                {d.bitacora.map((b) => (
                  <div key={b.id} class="item">
                    <span class="txt"><b>{describir(b.accion, b.detalle)}</b><small>{b.usuario_nombre} · {cuando(b.creado)}</small></span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
