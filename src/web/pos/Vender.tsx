import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSignal } from '@preact/signals';
import { Icono } from '../components/Icono';
import { Cargando, useDesplazado } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { toast } from '../components/toast';
import { vibrar } from '../components/ripple';
import { dinero, numero } from '../formato';
import { buscarPerfumes } from '../../shared/busqueda';
import { precioEn } from '../../shared/precios';
import type { Perfume } from '../../shared/tipos';
import {
  agregarLinea, carrito, catalogo, catalogoError, cargarCatalogo, estadoSync, mlActivo, pendientes, piezas, presentaciones, tabla,
} from './cola';
import { Cobro } from './Cobro';
import { totalCarrito } from './calculo';

const FILTROS = ['Todos', 'Más vendidos', 'Hombre', 'Mujer', 'Dulce', 'Fresco', 'Amaderado', 'Floral', 'Nocturno'];

export const precioDe = (p: Perfume, ml: number) => precioEn({ precioBase: p.precio_base, precios: p.precios }, ml, tabla.value);
const agotado = (p: Perfume) => p.existencia_ml !== null && p.existencia_ml <= 0;

export function Vender() {
  const [q, setQ] = useState('');
  // Con el teclado abierto (o buscando) la rejilla pasa a lista compacta para ver varios perfumes a la vez.
  const [escribiendo, setEscribiendo] = useState(false);
  const [filtro, setFiltro] = useState('Todos');
  const [numerico, setNumerico] = useState(true);
  const detalle = useSignal<Perfume | null>(null);
  const libre = useSignal(false);
  const cobro = useSignal(false);
  const [late, setLate] = useState(0);
  const busqueda = useRef<HTMLInputElement>(null);
  const elevada = useDesplazado();

  useEffect(() => void cargarCatalogo(), []);

  const c = catalogo.value;
  const lista = useMemo(() => {
    if (!c) return [];
    const activos = c.perfumes.filter((p) => {
      if (filtro === 'Todos') return true;
      if (filtro === 'Más vendidos') return p.mas_vendido;
      if (filtro === 'Hombre' || filtro === 'Mujer') return p.genero === filtro;
      return p.familias.includes(filtro);
    });
    return buscarPerfumes(activos, q);
  }, [c, q, filtro]);

  const enCarrito = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of carrito.value) if (l.perfume_id) m[l.perfume_id] = (m[l.perfume_id] ?? 0) + l.cantidad;
    return m;
  }, [carrito.value]);

  function agregar(p: Perfume, ml = mlActivo.value) {
    if (agotado(p)) return toast(`${p.nombre} está agotado`);
    agregarLinea({ perfume_id: p.id, codigo: p.codigo, nombre: p.nombre, imagen: p.imagen, ml, rellenado: false, cantidad: 1, precio_unitario: precioDe(p, ml) });
    vibrar();
    setLate((n) => n + 1);
  }

  // Enter con un número exacto (o un solo resultado) agrega directo: venta por código en dos toques.
  function alEnviar(e: Event) {
    e.preventDefault();
    const exacto = c?.perfumes.find((p) => String(p.codigo) === q.trim().replace(/^#/, ''));
    const elegido = exacto ?? (lista.length === 1 ? lista[0] : null);
    if (!elegido) return toast(lista.length ? 'Toca el perfume que quieres agregar' : 'Ningún perfume coincide');
    agregar(elegido);
    toast(`#${elegido.codigo} ${elegido.nombre} · ${mlActivo.value} ml`);
    setQ('');
    busqueda.current?.focus();
  }

  const total = totalCarrito(carrito.value, presentaciones.value).total;
  const sync = estadoSync.value;
  const n = pendientes.value;

  return (
    <main class={`pantalla vender ${escribiendo || q.trim() ? 'compacta' : ''}`}>
      <h1 class="sr" tabIndex={-1}>Vender perfumes</h1>
      <div class="contenido">
        <div class={`cabecera-pos ${elevada ? 'elevada' : ''}`}>
          <search>
            <form class="busqueda" onSubmit={alEnviar} role="search">
              <Icono n="buscar" />
              <label class="sr" for="q">Buscar perfume por número o nombre</label>
              <input
                id="q"
                ref={busqueda}
                type="search"
                name="q"
                value={q}
                onInput={(e) => setQ(e.currentTarget.value)}
                onFocus={() => setEscribiendo(true)}
                onBlur={() => setEscribiendo(false)}
                placeholder={numerico ? 'Número del perfume' : 'Nombre o aroma'}
                inputMode={numerico ? 'numeric' : 'search'}
                enterKeyHint="go"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck={false}
              />
              {q && (
                <button type="button" class="icon-btn tocable" aria-label="Borrar búsqueda" onClick={() => { setQ(''); busqueda.current?.focus(); }}>
                  <Icono n="x" />
                </button>
              )}
              <button
                type="button"
                class="icon-btn tocable"
                aria-label={numerico ? 'Usar teclado de letras' : 'Usar teclado de números'}
                onClick={() => { setNumerico(!numerico); setTimeout(() => busqueda.current?.focus()); }}
              >
                <Icono n={numerico ? 'teclado' : 'numeros'} />
              </button>
            </form>
          </search>
          <div class="segmentado compacto" role="group" aria-label="Presentación">
            {presentaciones.value.map((pr) => (
              <button key={pr.ml} type="button" class="tocable" aria-pressed={mlActivo.value === pr.ml} onClick={() => (mlActivo.value = pr.ml)}>
                <Icono n="check" class="check" />
                {pr.ml} ml
              </button>
            ))}
          </div>
          <div class="chips" role="group" aria-label="Filtros">
            {(sync !== 'listo' || n > 0) && (
              <span class={`sync ${sync === 'error' ? 'err' : n ? 'pend' : ''} ${sync === 'enviando' ? 'girando' : ''}`} role="status">
                <Icono n={sync === 'sin-red' ? 'sinred' : 'sync'} />
                {sync === 'sin-red' ? `Sin señal${n ? ` · ${n} por enviar` : ''}` : sync === 'enviando' ? 'Enviando…' : sync === 'error' ? 'Error al enviar' : `${n} por enviar`}
              </span>
            )}
            {FILTROS.map((f) => (
              <button key={f} type="button" class="chip tocable" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
                {filtro === f && <Icono n="check" />}
                {f}
              </button>
            ))}
            <button type="button" class="chip tocable" onClick={() => (libre.value = true)}>
              <Icono n="mas" />
              Artículo libre
            </button>
          </div>
        </div>

        {!c && !catalogoError.value && <Cargando />}
        {!c && catalogoError.value && (
          <div class="aviso error" style="margin-top:16px">
            {catalogoError.value}
            <button class="btn" onClick={() => cargarCatalogo()}>Reintentar</button>
          </div>
        )}
        {c && (
          <div class="rejilla">
            {lista.map((p) => (
              <div key={p.id} class={`perfume ${agotado(p) ? 'sin-stock' : ''}`}>
                <button type="button" class="tocable" style="display:contents" onClick={() => agregar(p)} aria-label={`Agregar ${p.nombre} ${mlActivo.value} ml, ${dinero(precioDe(p, mlActivo.value))}`}>
                  <span class="foto tocable">
                    <img src={p.imagen || '/icon-192.png'} alt="" loading="lazy" decoding="async" />
                    <span class="codigo">{p.codigo}</span>
                    {!!enCarrito[p.id] && <span class="cuenta" key={enCarrito[p.id]}>{enCarrito[p.id]}</span>}
                    {agotado(p) && <span class="agotado">Agotado</span>}
                  </span>
                  <span class="meta">
                    <small>{p.genero}{p.mas_vendido ? ' · Top' : ''}</small>
                    <b>{p.nombre}</b>
                    <span class="precio">{dinero(precioDe(p, mlActivo.value))}</span>
                  </span>
                </button>
                <button type="button" class="info tocable" aria-label={`Ver ${p.nombre}`} onClick={() => (detalle.value = p)}>
                  <Icono n="info" />
                </button>
              </div>
            ))}
            {!lista.length && <p class="vacio">Ningún perfume coincide con “{q}”.</p>}
          </div>
        )}
      </div>

      {piezas.value > 0 && (
        <div class={`barra-carrito ${late ? 'late' : ''}`} key={late}>
          <div class="resumen">
            <b>{dinero(total)}</b>
            <small>{piezas.value} {piezas.value === 1 ? 'pieza' : 'piezas'}</small>
          </div>
          <button type="button" class="btn grande tocable" onClick={() => (cobro.value = true)}>
            Cobrar
          </button>
        </div>
      )}

      <Hoja abierta={!!detalle.value} onCerrar={() => (detalle.value = null)} titulo={detalle.value ? `#${detalle.value.codigo} ${detalle.value.nombre}` : ''}>
        {detalle.value && <Detalle p={detalle.value} onAgregar={(ml) => { agregar(detalle.value!, ml); toast(`Agregado: ${ml} ml`); }} />}
      </Hoja>

      <Hoja abierta={libre.value} onCerrar={() => (libre.value = false)} titulo="Artículo libre">
        <ArticuloLibre onListo={() => (libre.value = false)} />
      </Hoja>

      <Cobro abierta={cobro.value} onCerrar={() => (cobro.value = false)} />
    </main>
  );
}

function Detalle({ p, onAgregar }: { p: Perfume; onAgregar: (ml: number) => void }) {
  return (
    <>
      <img class="detalle-foto" src={p.imagen || '/icon-192.png'} alt="" />
      <p class="muted" style="margin:0">{p.genero} · {p.familias.join(', ')}</p>
      <p style="margin:0">{p.descripcion}</p>
      {p.existencia_ml !== null && <p class="aviso info">Quedan {p.existencia_ml} ml en existencia</p>}
      <div class="tamanos">
        {presentaciones.value.map((pr) => (
          <button key={pr.ml} type="button" class="tamano tocable" onClick={() => onAgregar(pr.ml)}>
            <small>{pr.ml} ml</small>
            <b>{dinero(precioDe(p, pr.ml))}</b>
          </button>
        ))}
      </div>
    </>
  );
}

function ArticuloLibre({ onListo }: { onListo: () => void }) {
  function enviar(e: Event) {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const nombre = String(f.get('nombre')).trim();
    const precio = numero(String(f.get('precio')));
    if (!nombre || precio <= 0) return toast('Escribe nombre y precio');
    agregarLinea({ perfume_id: null, codigo: null, nombre, imagen: null, ml: null, rellenado: false, cantidad: 1, precio_unitario: precio });
    toast('Agregado al carrito');
    onListo();
  }
  return (
    <form class="form" onSubmit={enviar}>
      <label class="campo">
        <span>Descripción</span>
        <input name="nombre" required placeholder="Decant 10 ml, estuche, regalo…" enterKeyHint="next" autoFocus />
      </label>
      <label class="campo">
        <span>Precio</span>
        <input name="precio" required inputMode="decimal" placeholder="$0" enterKeyHint="done" />
      </label>
      <button class="btn filled grande ancho tocable">Agregar al carrito</button>
    </form>
  );
}
