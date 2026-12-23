import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { signal, computed } from '@preact/signals';
import { Barra, Cargando } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { Compartir } from '../components/Compartir';
import { Encuentranos } from '../components/Encuentranos';
import { toast } from '../components/toast';
import { vibrar } from '../components/ripple';
import { dinero } from '../formato';
import { buscarPerfumes } from '../../shared/busqueda';
import type { Perfume } from '../../shared/tipos';
import { catalogo, catalogoError, cargarCatalogo, presentaciones } from '../pos/cola';
import { precioDe } from '../pos/Vender';
import { contarVisita } from '../visitas';

// Catálogo público: el cliente arma su pedido y lo manda por WhatsApp a quien lo atiende.
const CONTACTOS = [
  { nombre: 'Eduardo', tel: '523317809484' },
  { nombre: 'Aarón', tel: '523327536019' },
];
const FILTROS = ['Todos', 'Más vendidos', 'Hombre', 'Mujer', 'Dulce', 'Fresco', 'Amaderado', 'Floral', 'Nocturno'];

interface Pedido { id: string; codigo: number; nombre: string; ml: number; precio: number; cantidad: number }
const pedido = signal<Pedido[]>([]);
const piezasPedido = computed(() => pedido.value.reduce((s, l) => s + l.cantidad, 0));
const totalPedido = computed(() => pedido.value.reduce((s, l) => s + l.precio * l.cantidad, 0));

function sumar(p: Perfume, ml: number, delta = 1) {
  const id = `${p.id}:${ml}`;
  const actual = pedido.value.find((l) => l.id === id);
  if (actual) pedido.value = pedido.value.map((l) => (l.id === id ? { ...l, cantidad: l.cantidad + delta } : l)).filter((l) => l.cantidad > 0);
  else if (delta > 0) pedido.value = [...pedido.value, { id, codigo: p.codigo, nombre: p.nombre, ml, precio: precioDe(p, ml), cantidad: 1 }];
}

function mensaje(nombre: string) {
  const lineas = pedido.value.map((l) => `• ${l.cantidad}× #${l.codigo} ${l.nombre} ${l.ml} ml — ${dinero(l.precio * l.cantidad)}`);
  return [`Hola ${nombre}, quiero pedir estos perfumes FreshStyle:`, '', ...lineas, '', `Total: ${dinero(totalPedido.value)}`].join('\n');
}

const enPedido = (id: string, ml?: number) => pedido.value.filter((l) => l.id.startsWith(`${id}:`) && (ml === undefined || l.ml === ml)).reduce((n, l) => n + l.cantidad, 0);

export function CatalogoPublico() {
  const [q, setQ] = useState('');
  const [qr, setQr] = useState(false);
  const [filtro, setFiltro] = useState('Todos');
  const [detalle, setDetalle] = useState<Perfume | null>(null);
  const [verPedido, setVerPedido] = useState(false);
  const [late, setLate] = useState(0);
  const [lugares, setLugares] = useState<'' | 'bienvenida' | 'ubicaciones'>('');
  const cerrarLugares = useCallback(() => setLugares(''), []);

  useEffect(() => void cargarCatalogo(), []);
  useEffect(() => setLugares('bienvenida'), []); // cada vez que alguien entra
  useEffect(contarVisita, []);
  const c = catalogo.value;
  const lista = useMemo(() => {
    if (!c) return [];
    const activos = c.perfumes.filter((p) =>
      filtro === 'Todos' ? true : filtro === 'Más vendidos' ? p.mas_vendido : filtro === 'Hombre' || filtro === 'Mujer' ? p.genero === filtro : p.familias.includes(filtro),
    );
    return buscarPerfumes(activos, q);
  }, [c, q, filtro]);

  const minimo = (p: Perfume) => Math.min(...presentaciones.value.map((pr) => precioDe(p, pr.ml)));

  return (
    <main class="pantalla sin-nav">
      <Barra titulo="Perfumes FreshStyle" marca="fresh" atras="/">
        <button type="button" class="icon-btn tocable" aria-label="Compartir catálogo" onClick={() => setQr(true)}><Icono n="compartir" /></button>
      </Barra>
      <Compartir abierta={qr} onCerrar={() => setQr(false)} inicial="catalogo" />
      <div class="contenido">
        <div class="cabecera-pos" style="top:calc(64px + var(--safe-t));padding-top:8px">
          <search>
            <form class="busqueda" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); }}>
              <Icono n="buscar" />
              <label class="sr" for="qc">Buscar perfume</label>
              <input id="qc" type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Número, nombre o aroma"
                enterKeyHint="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} />
              {q && <button type="button" class="icon-btn tocable" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icono n="x" /></button>}
            </form>
          </search>
          <div class="chips" role="group" aria-label="Filtros">
            {FILTROS.map((f) => (
              <button key={f} type="button" class="chip tocable" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
                {filtro === f && <Icono n="check" />}{f}
              </button>
            ))}
          </div>
        </div>

        {!c && !catalogoError.value && <Cargando />}
        {!c && catalogoError.value && <p class="aviso error">{catalogoError.value}</p>}
        {c && (
          <div class="rejilla">
            {lista.map((p) => (
              <button key={p.id} type="button" class="perfume tocable" onClick={() => setDetalle(p)} aria-label={`${p.nombre}, desde ${dinero(minimo(p))}`}>
                <span class="foto">
                  <img src={p.imagen || '/icon-192.png'} alt="" loading="lazy" decoding="async" />
                  <span class="codigo">{p.codigo}</span>
                  {enPedido(p.id) > 0 && <span class="cuenta" key={enPedido(p.id)} aria-label={`${enPedido(p.id)} en tu pedido`}>{enPedido(p.id)}</span>}
                </span>
                <span class="meta">
                  <small>{p.genero}{p.mas_vendido ? ' · Top' : ''}</small>
                  <b>{p.nombre}</b>
                  <span class="precio">desde {dinero(minimo(p))}</span>
                </span>
              </button>
            ))}
            {!lista.length && <p class="vacio">Ningún perfume coincide con “{q}”.</p>}
          </div>
        )}
      </div>

      <button type="button" class="fab fab-lugares tocable" onClick={() => setLugares('ubicaciones')}><Icono n="lugar" /> Ubicaciones</button>
      <Encuentranos abierta={!!lugares} onCerrar={cerrarLugares} bienvenida={lugares === 'bienvenida'} />

      {piezasPedido.value > 0 && (
        <div class={`barra-carrito sin-nav ${late ? 'late' : ''}`} key={late}>
          <div class="resumen">
            <b>{dinero(totalPedido.value)}</b>
            <small>{piezasPedido.value} {piezasPedido.value === 1 ? 'pieza' : 'piezas'}</small>
          </div>
          <button type="button" class="btn grande tocable" onClick={() => setVerPedido(true)}>Ver pedido</button>
        </div>
      )}

      <Hoja abierta={!!detalle} onCerrar={() => setDetalle(null)} titulo={detalle ? `#${detalle.codigo} ${detalle.nombre}` : ''}
        pie={piezasPedido.value > 0 && (
          <button type="button" class="btn filled grande ancho tocable" onClick={() => { setDetalle(null); setVerPedido(true); }}>
            Ver pedido · {piezasPedido.value} {piezasPedido.value === 1 ? 'pieza' : 'piezas'} · {dinero(totalPedido.value)}
          </button>
        )}>
        {detalle && (
          <>
            <img class="detalle-foto compacta" src={detalle.imagen || '/icon-192.png'} alt="" />
            <p class="muted" style="margin:0">{detalle.genero} · {detalle.familias.join(', ')}</p>
            <div class="tamanos">
              {presentaciones.value.map((pr) => {
                const n = enPedido(detalle.id, pr.ml);
                return (
                  <div key={pr.ml} class={`tamano ${n ? 'elegido' : ''}`}>
                    <button type="button" class="tocable agregar" onClick={() => { sumar(detalle, pr.ml); vibrar(); setLate((x) => x + 1); toast(`Agregaste ${detalle.nombre} ${pr.ml} ml (${n + 1} en tu pedido)`); }}
                      aria-label={`Agregar ${pr.ml} ml, ${dinero(precioDe(detalle, pr.ml))}`}>
                      <small>{pr.ml} ml</small>
                      <b>{dinero(precioDe(detalle, pr.ml))}</b>
                    </button>
                    {n > 0 && (
                      <div class="stepper compacto" role="group" aria-label={`${pr.ml} ml en tu pedido`}>
                        <button type="button" class="tocable" aria-label="Uno menos" onClick={() => sumar(detalle, pr.ml, -1)}><Icono n={n === 1 ? 'basura' : 'menos'} /></button>
                        <b aria-live="polite" key={n}>{n}</b>
                        <button type="button" class="tocable" aria-label="Uno más" onClick={() => { sumar(detalle, pr.ml); setLate((x) => x + 1); }}><Icono n="mas" /></button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p class="muted" style="margin:0;font-size:.875rem">Toca un tamaño para agregarlo. Ajusta la cantidad con − y +.</p>
            {detalle.descripcion && <p style="margin:0">{detalle.descripcion}</p>}
            <p class="muted" style="margin:0;font-size:.875rem">¿Traes tu frasco FreshStyle? Al rellenarlo te hacemos descuento.</p>
          </>
        )}
      </Hoja>

      <Hoja abierta={verPedido} onCerrar={() => setVerPedido(false)} titulo="Tu pedido"
        pie={pedido.value.length > 0 && (
          <div style="display:grid;gap:8px">
            {CONTACTOS.map((k, i) => (
              <a key={k.tel} class={`btn ${i ? 'tonal' : 'filled'} grande ancho tocable`} target="_blank" rel="noopener"
                href={`https://wa.me/${k.tel}?text=${encodeURIComponent(mensaje(k.nombre))}`}>
                <Icono n="wa" /> Pedir a {k.nombre}
              </a>
            ))}
          </div>
        )}>
        {!pedido.value.length && <p class="vacio">Tu pedido está vacío.</p>}
        {pedido.value.map((l) => (
          <section class="linea" key={l.id}>
            <div class="fila1">
              <div class="txt"><b>#{l.codigo} {l.nombre}</b><small>{l.ml} ml · {dinero(l.precio)} c/u</small></div>
              <span class="importe">{dinero(l.precio * l.cantidad)}</span>
            </div>
            <div class="fila2" style="justify-content:flex-end">
              <div class="stepper" role="group" aria-label="Cantidad">
                <button type="button" class="tocable" aria-label={l.cantidad === 1 ? 'Quitar' : 'Uno menos'}
                  onClick={() => { const p = c?.perfumes.find((x) => x.codigo === l.codigo); if (p) sumar(p, l.ml, -1); }}>
                  <Icono n={l.cantidad === 1 ? 'basura' : 'menos'} />
                </button>
                <b aria-live="polite">{l.cantidad}</b>
                <button type="button" class="tocable" aria-label="Uno más"
                  onClick={() => { const p = c?.perfumes.find((x) => x.codigo === l.codigo); if (p) sumar(p, l.ml); }}>
                  <Icono n="mas" />
                </button>
              </div>
            </div>
          </section>
        ))}
        {pedido.value.length > 0 && (
          <div class="totales"><div class="total"><span>Total</span><span>{dinero(totalPedido.value)}</span></div>
            <div><span>Pago y entrega se acuerdan por WhatsApp</span><span /></div></div>
        )}
      </Hoja>
    </main>
  );
}
