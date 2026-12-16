import { useEffect, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import type { Colores, Estado } from '../../shared/tipos';
import { ETIQUETA_ESTADO } from '../../shared/tipos';
import { api } from '../api';
import { aplicarColores } from '../tema';
import { dinero, hora } from '../formato';
import { Cargando, Icono, Logo } from '../components/ui';
import { descargarIcs, enlaceGoogle, esApple } from '../calendario';

interface CitaPublica {
  servicio: string; precio: number; inicio: string; fin: string; cliente: string; estado: Estado; token: string;
  negocio: { slug: string; nombre: string; colores: Colores; logo: string | null; direccion: string | null; whatsapp: string | null; zona: string };
  miembro: { nombre: string } | null;
}

export function CitaCliente() {
  const { params } = useRoute();
  const [c, setC] = useState<CitaPublica | null>(null);
  const [error, setError] = useState('');
  const [seguro, setSeguro] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api<CitaPublica>(`/api/c/${params.token}`).then((d) => { setC(d); aplicarColores(d.negocio.colores); }).catch((e) => setError(e.message));
    return () => aplicarColores(null);
  }, [params.token]);

  const accion = async (a: 'confirmar' | 'cancelar') => {
    if (a === 'cancelar' && !confirm('¿Seguro que quieres cancelar tu cita?')) return;
    setOcupado(true);
    try {
      const r = await api<{ estado: Estado }>(`/api/c/${params.token}/${a}`, { method: 'POST' });
      setC((x) => x && { ...x, estado: r.estado });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  if (error && !c) return <main class="pagina angosta"><p class="vacio">{error}</p></main>;
  if (!c) return <Cargando />;
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: c.negocio.zona, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(c.inicio));
  const ev = { titulo: `${c.servicio} · ${c.negocio.nombre}`, inicio: c.inicio, fin: c.fin, lugar: c.negocio.direccion, detalle: location.href };
  const activa = c.estado === 'pendiente' || c.estado === 'confirmada';
  return (
    <main class="pagina angosta cita-cliente">
      <div class="portada-negocio">
        <Logo src={c.negocio.logo} nombre={c.negocio.nombre} clase="logo" />
        <p class="tenue" style={{ margin: 0 }}>{c.negocio.nombre}</p>
        <h1 tabIndex={-1}>Hola, {c.cliente.split(' ')[0]}</h1>
        <span class={`etiqueta e-${c.estado}`}>{ETIQUETA_ESTADO[c.estado]}</span>
      </div>
      <div class="tarjeta columna mt">
        <p style={{ margin: 0, fontSize: '1.3rem', fontWeight: 700 }}>{f.charAt(0).toUpperCase() + f.slice(1)}, {hora(c.inicio, c.negocio.zona)}</p>
        <p style={{ margin: 0 }}>{c.servicio}{c.miembro ? ` con ${c.miembro.nombre}` : ''} · {dinero(Number(c.precio))}</p>
        {c.negocio.direccion && <a href={`https://maps.google.com/?q=${encodeURIComponent(c.negocio.direccion)}`} target="_blank" rel="noopener"><Icono n="location_on" /> {c.negocio.direccion}</a>}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      {activa && (
        <div class="columna mt">
          {c.estado === 'pendiente' && <button class="boton grande tocable" disabled={ocupado} onClick={() => accion('confirmar')}><Icono n="check" /> Confirmar que voy</button>}
          {esApple() ? <button class="boton tonal" onClick={() => descargarIcs(ev)}><Icono n="calendar_add_on" /> Agregar a mi calendario</button> : <a class="boton tonal" href={enlaceGoogle(ev)} target="_blank" rel="noopener"><Icono n="calendar_add_on" /> Agregar a Google Calendar</a>}
          {c.negocio.whatsapp && <a class="boton contorno" href={`https://wa.me/52${c.negocio.whatsapp}`} target="_blank" rel="noopener"><Icono n="chat" /> Escribir al negocio</a>}
          {!seguro ? <button class="boton peligro" disabled={ocupado} onClick={() => setSeguro(true)}>Cancelar mi cita</button> : (
            <div class="columna confirmar">
              <b>¿Seguro que quieres cancelar?</b>
              <div class="dos">
                <button class="boton contorno" onClick={() => setSeguro(false)}>No, mantener</button>
                <button class="boton peligro-lleno" disabled={ocupado} onClick={() => accion('cancelar')}>Sí, cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
      {!activa && <a class="boton mt ancho" href={`/n/${c.negocio.slug}`}>Agendar otra cita</a>}
    </main>
  );
}
