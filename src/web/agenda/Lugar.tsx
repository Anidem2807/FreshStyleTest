import { useEffect, useState } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';
import { api } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { vibrar } from '../components/ripple';
import { diaLargoDe, horaCita } from './util';

// Turno de la lista de espera (enlace del correo): el horario está apartado unos minutos para esta persona.
interface Turno {
  nombre: string; servicio: string; servicio_id: string; barbero: string | null; inicio: string; fin: string; vence: string; direccion: string;
  estado: 'abierta' | 'aceptada' | 'rechazada' | 'vencida' | 'ocupada' | 'sin_aviso' | 'cerrada'; cita: string | null;
}

export function Lugar() {
  const { params } = useRoute();
  const { route } = useLocation();
  const [t, setT] = useState<Turno | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [ahora, setAhora] = useState(Date.now());
  const url = `/api/lista-espera/oferta/${params.token}`;
  const leer = () => api<Turno>(url).then(setT);

  useEffect(() => { leer().catch((e) => setError(e.message)); }, [params.token]);
  useEffect(() => {
    const i = setInterval(() => setAhora(Date.now()), 5000);
    return () => clearInterval(i);
  }, []);

  async function tomar() {
    setOcupado(true);
    try {
      const r = await api<{ token: string; pago_url?: string }>(`${url}/tomar`, { method: 'POST' });
      vibrar(30);
      // Con anticipo: directo a Mercado Pago; al terminar regresa a la página de la cita.
      if (r.pago_url) { history.replaceState(null, '', `/cita/${r.token}?nueva=1`); location.assign(r.pago_url); return; }
      route(`/cita/${r.token}?nueva=1`, true);
    } catch (e) {
      toast((e as Error).message);
      await leer().catch(() => {});
      setOcupado(false);
    }
  }

  async function pasar() {
    setOcupado(true);
    try {
      await api(`${url}/pasar`, { method: 'POST' });
      await leer();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const estado = t && t.estado === 'abierta' && Date.parse(t.vence) <= ahora ? 'vencida' : t?.estado;
  const minutos = t ? Math.min(15, Math.max(1, Math.ceil((Date.parse(t.vence) - ahora) / 60000))) : 0;
  const yaPaso = !!t && Date.parse(t.inicio) <= ahora;

  return (
    <main class="pantalla sin-nav">
      <Barra titulo="Tu lugar" marca="renew" atras="/" />
      <div class="contenido entra" style="display:grid;gap:16px">
        {error && <p class="aviso error">{error}</p>}
        {!t && !error && <Cargando />}
        {t && (
          <>
            <h1 class="title-l" style="margin:0">
              {estado === 'abierta' ? `${t.nombre}, se liberó un lugar para ti`
                : estado === 'aceptada' ? 'Este lugar ya es tuyo'
                : estado === 'vencida' ? 'Se acabó el tiempo para confirmar'
                : estado === 'rechazada' ? 'Gracias por avisarnos'
                : 'Este lugar ya no está disponible'}
            </h1>
            <div class="boleto">
              <span class="cuando">{horaCita(t.inicio)}</span>
              <span class="title-m">{diaLargoDe(t.inicio)}</span>
              <span>{t.servicio}{t.barbero ? ` con ${t.barbero.split(' ')[0]}` : ''}</span>
              <span class="muted">{t.direccion}</span>
            </div>
            <p style="margin:0" role="status">
              {estado === 'abierta' ? <>Te lo guardamos hasta las <b>{horaCita(t.vence)} de hoy</b> ({minutos} min). Después le toca a la siguiente persona de la lista.</>
                : estado === 'vencida' ? (yaPaso ? 'Este horario ya pasó.' : 'Si nadie más lo ha tomado, todavía puedes apartarlo.')
                : estado === 'rechazada' ? 'Le damos este horario a la siguiente persona. Si se libera otra hora ese día, te avisamos.'
                : estado === 'ocupada' ? 'Alguien más lo tomó. Sigues en la lista por si se libera otro.'
                : estado === 'aceptada' ? 'Tu cita quedó agendada.' : 'Puedes elegir otro horario cuando quieras.'}
            </p>
            {(estado === 'abierta' || (estado === 'vencida' && !yaPaso)) && (
              <div style="display:grid;gap:8px">
                <button type="button" class="btn filled grande ancho tocable" disabled={ocupado} onClick={tomar}>
                  <Icono n="check" /> {ocupado ? 'Un momento…' : estado === 'abierta' ? 'Confirmar cita' : 'Apartarlo si sigue libre'}
                </button>
                {estado === 'abierta' && <button type="button" class="btn tonal grande ancho tocable" disabled={ocupado} onClick={pasar}>No puedo a esa hora</button>}
              </div>
            )}
            {estado === 'aceptada' && t.cita && <a class="btn filled grande ancho tocable" href={`/cita/${t.cita}`}>Ver mi cita</a>}
            {estado !== 'abierta' && estado !== 'aceptada' && (
              <a class="btn tonal grande ancho tocable" href={`/reservar?servicio=${t.servicio_id}`}><Icono n="calendario" /> Ver otros horarios</a>
            )}
          </>
        )}
      </div>
    </main>
  );
}
