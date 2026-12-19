import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api';
import { Icono } from '../components/Icono';
import { Banda } from '../components/Marca';
import { dinero } from '../formato';
import type { Servicio } from '../../shared/tipos';
import { duracionTxt } from './util';

// Portada de RenewStyle (paso 1 de la reserva): quién es, dónde está, si está abierto,
// lo más pedido, servicios, trabajos y lo que dicen los clientes.
interface Foto { id: string; imagen: string; servicio_id: string | null; descripcion: string }
interface Resumen {
  barbero: string | null; direccion: string; hoy: number;
  horario: { dia: number; abre: string; cierra: string }[];
  populares: { servicio_id: string; reservas: number; iniciales: string[] }[];
  calificacion: { promedio: number; total: number } | null;
  resenas: { calificacion: number; comentario: string; fecha: string; cliente: string; servicio: string | null }[];
}
const ZONA = 'America/Mexico_City';
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ORDEN = [1, 2, 3, 4, 5, 6, 0];
const h12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'a.m.' : 'p.m.'}`;
};
const SECCIONES = [['servicios', 'Servicios'], ['trabajos', 'Trabajos'], ['resenas', 'Reseñas'], ['visitanos', 'Visítanos']] as const;

function estadoAhora(r: Resumen) {
  const ahora = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA }).format(new Date());
  const hoy = r.horario.find((x) => x.dia === r.hoy);
  if (hoy && ahora < hoy.cierra) return ahora >= hoy.abre
    ? { abierto: true, texto: `Abierto ahora · cierra a las ${h12(hoy.cierra)}` }
    : { abierto: false, texto: `Abre hoy a las ${h12(hoy.abre)}` };
  for (let i = 1; i <= 7; i++) {
    const d = r.horario.find((x) => x.dia === (r.hoy + i) % 7);
    if (d) return { abierto: false, texto: `Cerrado · abre ${i === 1 ? 'mañana' : `el ${DIAS[(r.hoy + i) % 7].toLowerCase()}`} a las ${h12(d.abre)}` };
  }
  return { abierto: false, texto: 'Cerrado por ahora' };
}

const Estrellas = ({ n }: { n: number }) => (
  <span class="estrellas" aria-label={`${n} de 5`} style={`--n:${n}`}><span aria-hidden="true">★★★★★</span></span>
);

export function PortadaBarberia({ servicios, fotos, elegido, onElegir, onFoto }: {
  servicios: Servicio[] | null; fotos: Foto[]; elegido?: string; onElegir: (s: Servicio) => void; onFoto: (f: Foto) => void;
}) {
  const [r, setR] = useState<Resumen | null>(null);
  const [activa, setActiva] = useState('servicios');
  useEffect(() => { api<Resumen>('/api/barberia/resumen').then(setR).catch(() => {}); }, []);

  // La pestaña activa sigue a la sección que está en pantalla.
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActiva(e.target.id)), { rootMargin: '-40% 0px -55% 0px' });
    const lateral = matchMedia('(min-width: 1024px)').matches; // en escritorio "Visítanos" es la columna de al lado
    SECCIONES.forEach(([id]) => { const el = document.getElementById(id); if (el && !(lateral && id === 'visitanos')) io.observe(el); });
    return () => io.disconnect();
  }, [r, servicios]);

  const estado = r ? estadoAhora(r) : null;
  const top = useMemo(() => {
    const p = r?.populares[0];
    const s = p && servicios?.find((x) => x.id === p.servicio_id);
    return s && p ? { s, p } : null;
  }, [r, servicios]);
  const mapa = r ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.direccion)}` : '';

  return (
    <div class="portada-barberia">
      <Banda v="renew">
        <p class="ficha-chips">
          {r?.calificacion && <span><b class="estrella">★</b> {r.calificacion.promedio.toFixed(1)} <small>({r.calificacion.total} opiniones)</small></span>}
          {estado && <span class={estado.abierto ? 'abierto' : 'cerrado'}><i />{estado.texto}</span>}
        </p>
      </Banda>

      <nav class="pestanas" aria-label="Secciones">
        {SECCIONES.filter(([id]) => id !== 'resenas' || r?.resenas.length).filter(([id]) => id !== 'trabajos' || fotos.length).map(([id, t]) => (
          <a key={id} href={`#${id}`} aria-current={activa === id ? 'true' : undefined}
            onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }}>{t}</a>
        ))}
      </nav>

      <div class="portada-cols">
        <div class="portada-main">
          {top && (
            <article class="lo-mas-pedido revela">
              <div class="lmp-icono"><Icono n="tijeras" /><small>{top.s.nombre}</small></div>
              <div class="lmp-txt">
                <span class="lmp-rango"><i />N.º 1 en reservas</span>
                <h3>{top.s.nombre}</h3>
                <small>{duracionTxt(top.s.duracion_min)}{top.s.descripcion ? ` · ${top.s.descripcion}` : ''}</small>
                <b class="lmp-precio">{dinero(Number(top.s.precio))}</b>
              </div>
              <button type="button" class="btn filled tocable lmp-btn" onClick={() => onElegir(top.s)}>Reservar</button>
              {top.p.reservas > 1 && (
                <footer>
                  <span class="avatares">{top.p.iniciales.slice(0, 3).map((x, i) => <i key={i}>{x}</i>)}</span>
                  {top.p.reservas} clientes lo reservaron este mes
                </footer>
              )}
            </article>
          )}

          <section id="servicios" class="seccion-portada">
            <h2 class="title-m">Servicios</h2>
            <div class="servicios" role="radiogroup" aria-label="Servicio">
              {!servicios && [1, 2, 3].map((n) => <div key={n} class="esqueleto" style="min-height:72px" />)}
              {servicios?.map((s) => {
                const pos = r?.populares.findIndex((p) => p.servicio_id === s.id) ?? -1;
                return (
                  <label key={s.id} class="servicio opcion tocable">
                    <input type="radio" name="servicio" value={s.id} checked={elegido === s.id} onClick={() => onElegir(s)} />
                    <span class="txt">
                      <b>{s.nombre}{s.es_paquete && <span class="marca-paquete">Incluye perfume</span>}{pos === 0 && !s.es_paquete && <span class="marca-top">Más pedido</span>}</b>
                      <small>{duracionTxt(s.duracion_min)}{s.descripcion ? ` · ${s.descripcion}` : ''}</small>
                    </span>
                    <span class="precio">{dinero(Number(s.precio))}</span>
                    <Icono n="siguiente" class="flecha" />
                  </label>
                );
              })}
            </div>
          </section>

          {fotos.length > 0 && (
            <section id="trabajos" class="seccion-portada revela">
              <h2 class="title-m">{r?.barbero ? `Trabajos de ${r.barbero}` : 'Nuestros trabajos'}</h2>
              <div class="trabajos">
                {fotos.map((f) => (
                  <button key={f.id} type="button" class="tocable" onClick={() => onFoto(f)} aria-label={f.descripcion || 'Ver foto'}>
                    <img src={f.imagen} alt="" loading="lazy" decoding="async" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {!!r?.resenas.length && (
            <section id="resenas" class="seccion-portada revela">
              <h2 class="title-m">Lo que dicen los clientes</h2>
              {r.calificacion && (
                <p class="resumen-estrellas"><b>{r.calificacion.promedio.toFixed(1)}</b><Estrellas n={r.calificacion.promedio} /><small>{r.calificacion.total} opiniones después de su cita</small></p>
              )}
              <div class="resenas">
                {r.resenas.map((x, i) => (
                  <blockquote key={i} class="resena">
                    <Estrellas n={x.calificacion} />
                    <p>“{x.comentario}”</p>
                    <footer><b>{x.cliente}</b>{x.servicio && <small> · {x.servicio}</small>}</footer>
                  </blockquote>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside id="visitanos" class="portada-lado revela" aria-label="Visítanos">
          <div class="lado-fila">
            <Icono n="lugar" />
            <span><b>Dirección</b><span>{r?.direccion ?? 'Marina Mazatlán 892, Zapopan, Jalisco'}</span>
              {r && <a href={mapa} target="_blank" rel="noopener">Cómo llegar</a>}</span>
          </div>
          {fotos.length > 0 && (
            <div class="lado-fila">
              <Icono n="camara" />
              <span><b>Portafolio</b>
                <span class="mini-galeria">{fotos.slice(0, 3).map((f) => <button key={f.id} type="button" class="tocable" onClick={() => onFoto(f)} aria-label="Ver foto"><img src={f.imagen} alt="" loading="lazy" /></button>)}</span>
              </span>
            </div>
          )}
          {r && r.horario.length > 0 && (
            <div class="lado-fila">
              <Icono n="reloj" />
              <span><b>Horario</b>
                <ul class="horario-semana">
                  {ORDEN.map((d) => {
                    const x = r.horario.find((y) => y.dia === d);
                    return <li key={d} class={d === r.hoy ? 'hoy' : ''}><span>{DIAS[d]}</span><span>{x ? `${h12(x.abre)} – ${h12(x.cierra)}` : 'Cerrado'}</span></li>;
                  })}
                </ul>
              </span>
            </div>
          )}
          <p class="muted lado-nota">No necesitas cuenta. Te llega la confirmación por correo.</p>
        </aside>
      </div>
    </div>
  );
}
