import { useEffect, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { api } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Confirmar } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { dinero } from '../formato';
import { TarjetaLealtad, type Lealtad } from './Lealtad';
import { MAPA, diaLargoDe, enlaceCalendario, horaCita } from './util';

// Página del enlace del correo: ver, confirmar o cancelar la cita.
// Los enlaces del correo no cambian nada solos (los antivirus de correo abren enlaces): siempre hay un botón.
interface CitaPublica {
  inicio: string; fin: string; estado: string; precio: number; servicio: string; servicio_id: string; nombre: string; direccion: string; barbero?: string | null;
  encuesta: { calificacion: number; comentario: string } | null; puedeCalificar: boolean; lealtad?: Lealtad | null;
  anticipo?: { monto: number; estado: string; vence: string | null; metodo: string | null } | null;
}
const RESENA_MAPS = 'https://maps.app.goo.gl/KdVeVfN5AcJ297EF8';

const ESTADO: Record<string, string> = {
  pendiente: 'Agendada', confirmada: 'Confirmada', cancelada: 'Cancelada', completada: 'Atendida', no_asistio: 'No asistió',
};

export function Cita() {
  const { params, query } = useRoute();
  // Tolera basura antes del token (p. ej. "{{1}}" literal que dejó una plantilla de WhatsApp mal configurada).
  const token = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(params.token ?? '')?.[0] ?? params.token;
  const [cita, setCita] = useState<CitaPublica | null>(null);
  const [error, setError] = useState('');
  const [preguntar, setPreguntar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const nueva = query.nueva === '1';
  const [baja, setBaja] = useState(false);

  const [pagando, setPagando] = useState(false);
  const leer = () => api<CitaPublica>(`/api/citas/token/${token}`).then((c) => { setCita(c); return c; });
  useEffect(() => { leer().catch((e) => setError(e.message)); }, [token]);

  // Al volver de Mercado Pago, el aviso del pago puede tardar unos segundos: revisamos un rato.
  useEffect(() => {
    if (query.pago !== 'ok' && query.pago !== 'pendiente') return;
    let n = 0;
    const t = setInterval(async () => {
      const c = await leer().catch(() => null);
      if (++n >= 12 || (c && c.anticipo?.estado !== 'pendiente')) clearInterval(t);
    }, 3000);
    return () => clearInterval(t);
  }, [token, query.pago]);

  async function pagar() {
    setPagando(true);
    try {
      const r = await api<{ url: string }>(`/api/citas/token/${token}/pagar`, { method: 'POST' });
      location.assign(r.url);
    } catch (e) {
      toast((e as Error).message);
      setPagando(false);
      leer().catch(() => {});
    }
  }

  useEffect(() => {
    if (query.accion === 'cancelar' && cita && ['pendiente', 'confirmada'].includes(cita.estado)) setPreguntar(true);
  }, [cita?.estado]);

  async function cambiar(accion: 'confirmar' | 'cancelar') {
    setOcupado(true);
    try {
      const r = await api<{ estado: string }>(`/api/citas/token/${token}/${accion}`, { method: 'POST' });
      setCita((c) => c && { ...c, estado: r.estado });
      toast(accion === 'confirmar' ? '¡Gracias! Te esperamos.' : 'Cita cancelada');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function darDeBaja() {
    try {
      await api(`/api/citas/token/${token}/baja`, { method: 'POST' });
      setBaja(true);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  const activa = cita && ['pendiente', 'confirmada'].includes(cita.estado) && Date.parse(cita.inicio) > Date.now();
  const ant = cita?.anticipo;
  const porPagar = !!activa && ant?.estado === 'pendiente';

  return (
    <main class="pantalla sin-nav">
      <Barra titulo={nueva ? '¡Cita agendada!' : 'Tu cita'} atras="/" />
      <div class="contenido entra" style="display:grid;gap:16px">
        {error && <p class="aviso error">{error}</p>}
        {!cita && !error && <Cargando />}
        {cita && (
          <>
            {porPagar && (
              <section class="pago-anticipo" aria-live="polite">
                {query.pago === 'ok' || query.pago === 'pendiente' ? (
                  <>
                    <b><span class="girando-suave"><Icono n="reloj" /></span> Estamos confirmando tu pago…</b>
                    <span>En cuanto Mercado Pago nos avise, tu cita queda confirmada y te llega el correo.</span>
                  </>
                ) : (
                  <>
                    <b>Aparta tu lugar con un anticipo de {dinero(ant!.monto)}</b>
                    <span>{ant!.vence ? `Págalo antes de las ${horaCita(ant!.vence)} o el horario se libera para alguien más. ` : ''}El resto lo pagas en la barbería.</span>
                    {query.pago === 'error' && <span class="aviso error">El pago no pasó. Puedes intentar de nuevo con otra tarjeta.</span>}
                  </>
                )}
                <button type="button" class="btn filled grande ancho tocable" disabled={pagando} onClick={pagar}>
                  {pagando ? 'Abriendo Mercado Pago…' : `Pagar ${dinero(ant!.monto)} con Mercado Pago`}
                </button>
              </section>
            )}
            {ant?.estado === 'aprobado' && (
              <p class="aviso info pago-listo"><Icono n="check" /> Anticipo de {dinero(ant.monto)} pagado. El resto ({dinero(Math.max(0, cita.precio - ant.monto))}) lo pagas en la barbería.</p>
            )}
            {ant?.estado === 'vencido' && cita.estado === 'cancelada' && (
              <p class="aviso error">No recibimos el anticipo a tiempo y el horario se liberó. Puedes reservar otro.</p>
            )}
            {nueva && !porPagar && (
              <div class="exito">
                <span class="sello"><Icono n="check" /></span>
                <p style="margin:0">
                  Listo, {cita.nombre}, tu cita quedó agendada.
                  {cita.estado === 'confirmada' || Date.parse(cita.inicio) - Date.now() < 3 * 3600e3 ? ' Te mandamos los detalles a tu correo.' : ' Te mandamos los detalles a tu correo y, unas horas antes, un recordatorio para que nos confirmes que vienes.'}
                </p>
              </div>
            )}
            <section class="boleto" aria-label="Detalle de la cita">
              <span class={`estado ${cita.estado}`}>{ESTADO[cita.estado] ?? cita.estado}</span>
              <span class="cuando">{diaLargoDe(cita.inicio)}</span>
              <span class="title-m">{horaCita(cita.inicio)} – {horaCita(cita.fin)}</span>
              <span>{cita.servicio}{cita.barbero ? ` con ${cita.barbero.trim().split(/\s+/)[0]}` : ''} · {dinero(cita.precio)}</span>
              <span class="muted">{cita.direccion}</span>
            </section>
            {activa && (
              <div class="acciones">
                {cita.estado === 'pendiente' && !nueva && !porPagar && (
                  <button type="button" class="btn filled grande ancho tocable" disabled={ocupado} onClick={() => cambiar('confirmar')}>
                    <Icono n="check" /> Confirmar asistencia
                  </button>
                )}
                <a class={`btn ${nueva ? 'filled' : 'tonal'} grande ancho tocable`} href={enlaceCalendario({ ...cita, servicio: cita.servicio })} target="_blank" rel="noopener">
                  <Icono n="calendario" /> Agregar a mi calendario
                </a>
                <a class="btn tonal grande ancho tocable" href={MAPA} target="_blank" rel="noopener">
                  <Icono n="mapa" /> Cómo llegar
                </a>
                <button type="button" class="btn grande ancho tocable" style="color:var(--error)" disabled={ocupado} onClick={() => setPreguntar(true)}>
                  Cancelar cita
                </button>
              </div>
            )}
            {cita.lealtad && <TarjetaLealtad l={cita.lealtad} />}
            {cita.puedeCalificar && <Encuesta token={token} inicial={cita.encuesta} sugerida={Number(query.encuesta) || 0} />}
            {!activa && (
              <a class={`btn ${cita.puedeCalificar ? 'tonal' : 'filled'} grande ancho tocable`} href={`/reservar?servicio=${cita.servicio_id}`}>
                <Icono n="calendario" /> Reservar de nuevo
              </a>
            )}
            {query.baja === '1' && (
              <div class="card">
                {baja ? <p style="margin:0">Listo. Ya no te mandaremos recordatorios ni encuestas.</p> : (
                  <>
                    <p style="margin:0 0 12px">¿Ya no quieres recibir recordatorios, encuestas ni avisos de Renew Style?</p>
                    <button type="button" class="btn tonal tocable" onClick={darDeBaja}>Sí, darme de baja</button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <Confirmar
        abierta={preguntar}
        titulo="¿Cancelar tu cita?"
        texto="El horario queda libre para alguien más. Puedes reservar otro cuando quieras."
        si="Cancelar cita"
        no="Conservarla"
        peligro
        onRespuesta={(ok) => { setPreguntar(false); if (ok) cambiar('cancelar'); }}
      />
    </main>
  );
}

/** Calificación de 1 a 5 (radios nativos) + comentario. El enlace a Google se muestra siempre, sin importar la calificación. */
function Encuesta({ token, inicial, sugerida }: { token: string; inicial: CitaPublica['encuesta']; sugerida: number }) {
  const [estrellas, setEstrellas] = useState(inicial?.calificacion ?? (sugerida >= 1 && sugerida <= 5 ? sugerida : 0));
  const [enviada, setEnviada] = useState(!!inicial);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: Event) {
    e.preventDefault();
    if (!estrellas) return toast('Elige de 1 a 5 estrellas');
    const f = new FormData(e.currentTarget as HTMLFormElement);
    setEnviando(true);
    try {
      await api(`/api/citas/token/${token}/encuesta`, { method: 'POST', json: { calificacion: estrellas, comentario: String(f.get('comentario') ?? '') } });
      setEnviada(true);
      toast('¡Gracias por tu opinión!');
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section class="card alta" aria-labelledby="t-encuesta" style="display:grid;gap:12px">
      <h2 id="t-encuesta" class="title-m" style="margin:0">{enviada ? '¡Gracias por calificarnos!' : '¿Cómo te fue?'}</h2>
      {!enviada && (
        <form class="form" onSubmit={enviar}>
          <fieldset class="estrellas" style="border:0;padding:0;margin:0">
            <legend class="sr">Calificación</legend>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} class="estrella opcion tocable">
                <input type="radio" name="estrellas" value={n} checked={estrellas === n} onChange={() => setEstrellas(n)} aria-label={`${n} de 5`} />
                <span aria-hidden="true">{n <= estrellas ? '★' : '☆'}</span>
              </label>
            ))}
          </fieldset>
          <label class="campo">
            <span>¿Algo que podamos mejorar? (opcional)</span>
            <textarea name="comentario" maxLength={600} defaultValue={inicial?.comentario} />
          </label>
          <button class="btn filled grande ancho tocable" disabled={enviando || !estrellas}>{enviando ? 'Enviando…' : 'Enviar calificación'}</button>
        </form>
      )}
      <p class="muted" style="margin:0">Una reseña en Google le ayuda mucho a Renew Style.</p>
      <a class={`btn ${enviada ? 'filled' : 'tonal'} grande ancho tocable`} href={RESENA_MAPS} target="_blank" rel="noopener">
        <Icono n="mapa" /> Dejar reseña en Google
      </a>
    </section>
  );
}
