// Controles de etiquetas Niimbot. Donde el navegador no tiene Bluetooth (iPhone, Firefox) no se muestran.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icono } from '../components/Icono';
import type { ItemVenta } from './cola';
import {
  conectarImpresora, desconectarImpresora, dibujarEtiqueta, etiquetasDeVenta, imprimirAlVender, imprimirEtiquetas,
  impresora, LARGOS, largoMm, resolucion, rolloDetectado, soportaEtiquetas, ultimoTrabajo, type Etiqueta,
} from './etiquetas';

/** Va en la hoja de Cobrar: casilla "Imprimir etiquetas" + botón para conectar la impresora. */
export function ControlEtiquetas() {
  if (!soportaEtiquetas) return null;
  const imp = impresora.value;
  const on = imprimirAlVender.value;
  return (
    <section class="etq-control" aria-label="Etiquetas">
      <label class="relleno">
        <span class="switch">
          <input type="checkbox" role="switch" checked={on} onChange={(e) => (imprimirAlVender.value = e.currentTarget.checked)} />
          <span class="pista" />
        </span>
        <span>
          Imprimir etiquetas
          <small class={`etq-estado ${imp.estado}`}>
            {imp.estado === 'conectada' ? `${imp.nombre} conectada` : imp.estado === 'conectando' ? 'Conectando…' : imp.error ?? 'Impresora sin conectar'}
          </small>
        </span>
      </label>
      {on && <BotonImpresora />}
    </section>
  );
}

export function BotonImpresora() {
  const imp = impresora.value;
  if (imp.estado === 'conectada')
    return (
      <button type="button" class="chip tocable" aria-pressed="true" onClick={desconectarImpresora} title="Desconectar">
        <Icono n="etiqueta" />
        Lista
      </button>
    );
  return (
    <button type="button" class="chip tocable" disabled={imp.estado === 'conectando'} onClick={() => conectarImpresora()}>
      <Icono n="etiqueta" />
      {imp.estado === 'conectando' ? 'Conectando' : 'Conectar'}
    </button>
  );
}

/** En "Venta registrada": muestra cómo va la impresión y deja reintentar. La venta ya está guardada. */
export function EstadoEtiquetas({ folio }: { folio: string }) {
  const t = ultimoTrabajo.value;
  if (!soportaEtiquetas || !t || t.folio !== folio) return null;
  const n = t.etiquetas.length;
  const cuantas = `${n} etiqueta${n === 1 ? '' : 's'}`;
  if (t.estado === 'imprimiendo') return <p class="aviso info etq-aviso" role="status"><Icono n="etiqueta" /> Imprimiendo {cuantas}…</p>;
  if (t.estado === 'ok') return <p class="aviso ok etq-aviso" role="status"><Icono n="check" /> {cuantas} impresa{n === 1 ? '' : 's'}</p>;
  return (
    <div class="aviso error etq-aviso" role="alert">
      <span>No se imprimieron las etiquetas: {t.mensaje}. La venta sí quedó registrada.</span>
      <button type="button" class="btn tocable" onClick={() => imprimirEtiquetas(t.etiquetas, { folio, elegir: true })}>
        Reintentar
      </button>
    </div>
  );
}

/** Reimprimir desde el detalle de una venta (historial). */
export function ReimprimirEtiquetas({ folio, items }: { folio: string; items: ItemVenta[] }) {
  const etiquetas = etiquetasDeVenta(items);
  if (!etiquetas.length) return null;
  if (!soportaEtiquetas) return <p class="muted etq-nota">Las etiquetas se imprimen desde Chrome en Android o computadora.</p>;
  const t = ultimoTrabajo.value?.folio === folio ? ultimoTrabajo.value : null;
  return (
    <section class="etq-reimprimir" aria-label="Etiquetas">
      <div class="etq-fila">
        <button type="button" class="btn tonal tocable" disabled={t?.estado === 'imprimiendo'} onClick={() => imprimirEtiquetas(etiquetas, { folio, elegir: true })}>
          <Icono n="etiqueta" />
          {t?.estado === 'imprimiendo' ? 'Imprimiendo…' : `Imprimir ${etiquetas.length} etiqueta${etiquetas.length === 1 ? '' : 's'}`}
        </button>
        <BotonImpresora />
      </div>
      {t?.estado === 'ok' && <small class="etq-estado conectada">Listo</small>}
      {t?.estado === 'error' && <small class="etq-estado error">{t.mensaje}</small>}
      <Tamanos />
      <Vista etiqueta={etiquetas[0]} />
    </section>
  );
}

function Tamanos() {
  return (
    <div class="etq-tamano" role="group" aria-label="Tamaño de etiqueta">
      <small class="muted">Largo de la etiqueta</small>
      {LARGOS.map((l) => (
        <button key={l} type="button" class="chip tocable" aria-pressed={largoMm.value === l} onClick={() => (largoMm.value = l)}>
          {l} mm
        </button>
      ))}
      {impresora.value.estado === 'conectada' && (
        <small class="muted etq-nota" style="flex-basis:100%">
          {impresora.value.nombre} · {resolucion.value.dpi} dpi{rolloDetectado.value ? ` · rollo detectado ${rolloDetectado.value}` : ''}
        </small>
      )}
    </div>
  );
}

/** En el catálogo: etiqueta con el número del perfume para pegarla en el frasco. No toca el guardado. */
export function EtiquetaCatalogo({ codigo, nombre }: { codigo: number; nombre: string }) {
  const [copias, setCopias] = useState(1);
  if (!soportaEtiquetas) return <p class="muted etq-nota">La etiqueta con el número se imprime desde Chrome en Android o computadora.</p>;
  const etiqueta: Etiqueta = { codigo, nombre, ml: null, estilo: 'codigo' };
  const clave = `cat-${codigo}`;
  const t = ultimoTrabajo.value?.folio === clave ? ultimoTrabajo.value : null;
  return (
    <section class="etq-reimprimir" aria-label="Etiqueta del perfume">
      <span class="label-l muted">Etiqueta con el número</span>
      <Vista etiqueta={etiqueta} />
      <Tamanos />
      <div class="etq-fila">
        <div class="stepper compacto" role="group" aria-label="Copias">
          <button type="button" class="tocable" aria-label="Una copia menos" disabled={copias <= 1} onClick={() => setCopias((c) => Math.max(1, c - 1))}><Icono n="menos" /></button>
          <b aria-live="polite">{copias}</b>
          <button type="button" class="tocable" aria-label="Una copia más" onClick={() => setCopias((c) => Math.min(50, c + 1))}><Icono n="mas" /></button>
        </div>
        <button type="button" class="btn tonal tocable" disabled={t?.estado === 'imprimiendo'}
          onClick={() => imprimirEtiquetas(Array.from({ length: copias }, () => etiqueta), { folio: clave, elegir: true })}>
          <Icono n="etiqueta" />
          {t?.estado === 'imprimiendo' ? 'Imprimiendo…' : 'Imprimir'}
        </button>
        <BotonImpresora />
      </div>
      {t?.estado === 'ok' && <small class="etq-estado conectada">Listo</small>}
      {t?.estado === 'error' && <small class="etq-estado error">{t.mensaje}</small>}
    </section>
  );
}

/** Vista previa en pantalla de cómo sale la etiqueta. */
export function Vista({ etiqueta }: { etiqueta: Etiqueta }) {
  const ref = useRef<HTMLDivElement>(null);
  const largo = largoMm.value;
  useEffect(() => {
    try {
      const cv = dibujarEtiqueta(etiqueta, largo);
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', `Vista previa: ${etiqueta.nombre}`);
      ref.current?.replaceChildren(cv);
    } catch {
      /* sin canvas: no hay vista previa */
    }
  }, [etiqueta.nombre, etiqueta.ml, etiqueta.codigo, etiqueta.estilo, largo]);
  return <div class="etq-vista" ref={ref} />;
}

/** Para Cobro: lanza la impresión sin esperar y sin dejar que nada se propague a la venta. */
export function imprimirTrasVenta(folio: string, items: ItemVenta[]) {
  try {
    if (!soportaEtiquetas || !imprimirAlVender.value) return;
    const etiquetas = etiquetasDeVenta(items);
    if (etiquetas.length) void imprimirEtiquetas(etiquetas, { folio });
  } catch {
    /* nunca afecta la venta */
  }
}
