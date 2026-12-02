import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Icono } from '../components/Icono';
import { ML_BASE, precioEn, type Presentacion, type TablaPrecios } from '../../shared/precios';
import { buscarPerfumes } from '../../shared/busqueda';
import type { Perfume } from '../../shared/tipos';

interface Catalogo {
  perfumes: Perfume[];
  presentaciones: Presentacion[];
  tabla: TablaPrecios;
}

const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

// Vista previa del catálogo público. La versión completa (pedido por WhatsApp) llega en la Fase 1.
export function CatalogoPublico() {
  const [datos, setDatos] = useState<Catalogo | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    api<Catalogo>('/api/catalogo').then(setDatos).catch((e) => setError(e.message));
  }, []);

  const lista = useMemo(() => (datos ? buscarPerfumes(datos.perfumes, q) : []), [datos, q]);

  return (
    <main class="pagina">
      <Barra titulo="Perfumes FreshStyle" atras="/" />
      <div class="buscador">
        <label>
          <Icono n="buscar" />
          <input
            type="search"
            placeholder="Busca por número, nombre o aroma"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            enterKeyHint="search"
            aria-label="Buscar perfume"
          />
        </label>
      </div>
      {error && <p class="aviso error">{error}</p>}
      {!datos && !error && <Cargando />}
      {datos && (
        <div class="rejilla">
          {lista.map((p) => (
            <article class="perfume" key={p.id}>
              <div class="foto">
                <img src={p.imagen || '/icon-192.png'} alt="" loading="lazy" decoding="async" />
                <span class="codigo">{p.codigo}</span>
              </div>
              <div class="meta">
                <small>{p.genero} · {p.familias.join(', ')}</small>
                <b>{p.nombre}</b>
                <span class="precio">
                  desde {dinero.format(Math.min(...datos.presentaciones.map((pr) => precioEn({ precioBase: p.precio_base, precios: p.precios }, pr.ml, datos.tabla))))}
                </span>
                <small>{ML_BASE} ml {dinero.format(p.precio_base)}</small>
              </div>
            </article>
          ))}
          {!lista.length && <p class="vacio">Ningún perfume coincide con “{q}”.</p>}
        </div>
      )}
    </main>
  );
}
