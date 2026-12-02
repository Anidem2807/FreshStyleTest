import { useState } from 'preact/hooks';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { vibrar } from '../components/ripple';
import { dinero, numero } from '../formato';
import { cambio as calcCambio, descuentoRelleno } from '../../shared/precios';
import { carrito, cambiarLinea, catalogo, presentaciones, puntoVenta, registrarLocal, type VentaLocal } from './cola';
import { itemsDeCarrito, totalCarrito } from './calculo';
import { precioDe } from './Vender';
import { enlaceWhatsApp } from './ticket';
import { perfil } from '../api';
import { ControlEtiquetas, EstadoEtiquetas, imprimirTrasVenta } from './Etiquetas';

const METODOS = ['Efectivo', 'Tarjeta', 'Transferencia'] as const;
const PUNTOS = ['Sucursal', 'Tianguis', 'Evento'];

export function Cobro({ abierta, onCerrar }: { abierta: boolean; onCerrar: () => void }) {
  const [descTxt, setDescTxt] = useState('');
  const [metodo, setMetodo] = useState<(typeof METODOS)[number]>('Efectivo');
  const [recibidoTxt, setRecibidoTxt] = useState('');
  const [notas, setNotas] = useState('');
  const [hecha, setHecha] = useState<VentaLocal | null>(null);

  const pres = presentaciones.value;
  const lineas = carrito.value;
  const t = totalCarrito(lineas, pres, numero(descTxt));
  const recibido = numero(recibidoTxt);
  const cambio = metodo === 'Efectivo' && recibidoTxt ? calcCambio(t.total, recibido) : null;
  const falta = metodo === 'Efectivo' && recibidoTxt !== '' && recibido < t.total;
  const punto = puntoVenta.value || perfil.value?.punto_venta || 'Sucursal';

  function cambiarTamano(key: string, ml: number) {
    const l = lineas.find((x) => x.key === key)!;
    const p = catalogo.value?.perfumes.find((x) => x.id === l.perfume_id);
    cambiarLinea(key, { ml, precio_unitario: p ? precioDe(p, ml) : l.precio_unitario });
  }

  function cobrar() {
    if (!lineas.length) return;
    if (falta) return toast('El efectivo recibido no alcanza');
    const venta = registrarLocal({
      items: itemsDeCarrito(lineas, pres),
      productos: t.productos,
      rellenos: t.rellenos,
      descuento: t.descuento,
      total: t.total,
      metodo,
      recibido: metodo === 'Efectivo' && recibidoTxt ? recibido : null,
      cambio: metodo === 'Efectivo' && recibidoTxt ? cambio : null,
      notas: notas.trim(),
      punto_venta: punto,
    });
    vibrar(30);
    carrito.value = [];
    setHecha(venta);
    // La venta ya quedó guardada; la etiqueta va aparte y si falla solo se avisa.
    imprimirTrasVenta(venta.folio, venta.items);
    setDescTxt('');
    setRecibidoTxt('');
    setNotas('');
    setMetodo('Efectivo');
  }

  function cerrar() {
    setHecha(null);
    onCerrar();
  }

  if (hecha) return <Exito venta={hecha} abierta={abierta} onCerrar={cerrar} />;

  const rapidos = [...new Set([t.total, Math.ceil(t.total / 50) * 50, Math.ceil(t.total / 100) * 100, 500, 1000])]
    .filter((n) => n >= t.total && n > 0)
    .slice(0, 4);

  return (
    <Hoja
      abierta={abierta}
      onCerrar={cerrar}
      titulo="Cobrar"
      pie={
        <button type="button" class="btn filled grande ancho tocable" onClick={cobrar} disabled={!lineas.length || falta}>
          <Icono n="check" />
          Cobrar {dinero(t.total)}
        </button>
      }
    >
      {!lineas.length && <p class="vacio">El carrito está vacío.</p>}
      {lineas.map((l) => (
        <section class="linea" key={l.key} aria-label={l.nombre}>
          <div class="fila1">
            <div class="txt">
              <b>{l.codigo ? `#${l.codigo} ` : ''}{l.nombre}</b>
              <small>
                {dinero(l.precio_unitario)} c/u{l.ml ? ` · ${l.ml} ml` : ''}
              </small>
            </div>
            <span class="importe">{dinero((l.precio_unitario - (l.rellenado && l.ml ? descuentoRelleno(l.ml, pres) : 0)) * l.cantidad)}</span>
          </div>
          {l.ml && (
            <div class="segmentado compacto" role="group" aria-label="Presentación">
              {pres.map((pr) => (
                <button key={pr.ml} type="button" class="tocable" aria-pressed={l.ml === pr.ml} onClick={() => cambiarTamano(l.key, pr.ml)}>
                  {pr.ml}
                </button>
              ))}
            </div>
          )}
          <div class="fila2">
            {l.ml ? (
              <label class="relleno">
                <span class="switch">
                  <input type="checkbox" role="switch" checked={l.rellenado} onChange={(e) => cambiarLinea(l.key, { rellenado: e.currentTarget.checked })} />
                  <span class="pista" />
                </span>
                <span>
                  Relleno FreshStyle
                  <small>−{dinero(descuentoRelleno(l.ml, pres))} por pieza</small>
                </span>
              </label>
            ) : (
              <span class="muted">Artículo libre</span>
            )}
            <div class="stepper" role="group" aria-label="Cantidad">
              <button type="button" class="tocable" aria-label={l.cantidad === 1 ? 'Quitar' : 'Uno menos'} onClick={() => cambiarLinea(l.key, { cantidad: l.cantidad - 1 })}>
                <Icono n={l.cantidad === 1 ? 'basura' : 'menos'} />
              </button>
              <b aria-live="polite">{l.cantidad}</b>
              <button type="button" class="tocable" aria-label="Uno más" onClick={() => cambiarLinea(l.key, { cantidad: l.cantidad + 1 })}>
                <Icono n="mas" />
              </button>
            </div>
          </div>
        </section>
      ))}

      {lineas.length > 0 && (
        <>
          <fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px">
            <legend class="label-l muted" style="margin-bottom:8px">Método de pago</legend>
            <div class="segmentado" role="group">
              {METODOS.map((m) => (
                <button key={m} type="button" class="tocable" aria-pressed={metodo === m} onClick={() => setMetodo(m)}>
                  <Icono n="check" class="check" />
                  {m}
                </button>
              ))}
            </div>
          </fieldset>

          {metodo === 'Efectivo' && (
            <div class="campo">
              <label class="label-l muted" for="recibido">Recibido</label>
              <input id="recibido" inputMode="decimal" placeholder="Opcional" value={recibidoTxt} onInput={(e) => setRecibidoTxt(e.currentTarget.value)} enterKeyHint="done" autocomplete="off" />
              <div class="chips" style="padding-bottom:0">
                {rapidos.map((n) => (
                  <button key={n} type="button" class="chip tocable" aria-pressed={recibido === n && recibidoTxt !== ''} onClick={() => setRecibidoTxt(String(n))}>
                    {n === t.total ? 'Exacto' : dinero(n)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div class="campo">
            <label class="label-l muted" for="desc">Descuento ($)</label>
            <input id="desc" inputMode="decimal" placeholder="$0" value={descTxt} onInput={(e) => setDescTxt(e.currentTarget.value)} autocomplete="off" />
          </div>

          <fieldset style="border:0;padding:0;margin:0">
            <legend class="label-l muted" style="margin-bottom:8px">Punto de venta</legend>
            <div class="chips" style="padding-bottom:0">
              {[...new Set([punto, ...PUNTOS])].map((p) => (
                <button key={p} type="button" class="chip tocable" aria-pressed={punto === p} onClick={() => (puntoVenta.value = p)}>
                  {punto === p && <Icono n="check" />}
                  {p}
                </button>
              ))}
            </div>
          </fieldset>

          <div class="campo">
            <label class="label-l muted" for="notas">Notas</label>
            <input id="notas" value={notas} onInput={(e) => setNotas(e.currentTarget.value)} placeholder="Opcional" autocomplete="off" />
          </div>

          <ControlEtiquetas />

          <div class="totales" aria-live="polite">
            <div><span>Productos</span><span>{dinero(t.productos)}</span></div>
            {t.rellenos > 0 && <div><span>Relleno FreshStyle</span><span>−{dinero(t.rellenos)}</span></div>}
            {t.descuento > 0 && <div><span>Descuento</span><span>−{dinero(t.descuento)}</span></div>}
            <div class="total"><span>Total</span><span>{dinero(t.total)}</span></div>
            {cambio !== null && <div class="cambio"><span>Cambio</span><span>{dinero(cambio)}</span></div>}
            {falta && <div style="color:var(--error)"><span>Faltan</span><span>{dinero(t.total - recibido)}</span></div>}
          </div>
        </>
      )}
    </Hoja>
  );
}

function Exito({ venta, abierta, onCerrar }: { venta: VentaLocal; abierta: boolean; onCerrar: () => void }) {
  const [tel, setTel] = useState('');
  return (
    <Hoja
      abierta={abierta}
      onCerrar={onCerrar}
      titulo="Venta registrada"
      pie={
        <button type="button" class="btn tonal grande ancho tocable" onClick={(e) => (e.currentTarget.closest('dialog') as HTMLDialogElement).close()}>
          Nueva venta
        </button>
      }
    >
      <div class="exito">
        <span class="sello"><Icono n="check" /></span>
        <b class="headline-s num">{dinero(venta.total)}</b>
        <span class="muted">{venta.folio} · {venta.metodo}</span>
        {venta.cambio ? <span class="title-m" style="color:var(--ok)">Cambio: {dinero(venta.cambio)}</span> : null}
      </div>
      <EstadoEtiquetas folio={venta.folio} />
      <div class="campo">
        <label class="label-l muted" for="tel">WhatsApp del cliente (opcional)</label>
        <input id="tel" type="tel" inputMode="tel" autocomplete="off" placeholder="33 1234 5678" value={tel} onInput={(e) => setTel(e.currentTarget.value)} />
      </div>
      <a class="btn filled grande ancho tocable" href={enlaceWhatsApp(venta, tel)} target="_blank" rel="noopener">
        <Icono n="wa" />
        Enviar ticket por WhatsApp
      </a>
    </Hoja>
  );
}
