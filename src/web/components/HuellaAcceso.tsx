import { useEffect, useState } from 'preact/hooks';
import { activarHuella, dispositivoConHuella, explicarFalla, huellaEncendida, listarHuellas, quitarHuella, type Huella } from '../huella';
import { Confirmar, Hoja } from './Hoja';
import { Icono } from './Icono';
import { toast } from './toast';

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });

/** Renglón del inicio del equipo que abre la hoja para activar o quitar la huella. No sale si no está disponible. */
export function HuellaAcceso() {
  const [disponible, setDisponible] = useState(false);
  const [abierta, setAbierta] = useState(false);
  useEffect(() => { huellaEncendida().then(setDisponible); }, []);
  if (!disponible) return null;
  return (
    <>
      <div class="lista" style="margin-top:24px">
        <button type="button" class="item tocable" onClick={() => setAbierta(true)}>
          <Icono n="huella" />
          <span class="txt"><b>Entrar con huella o Face ID</b><small>Actívalo o quítalo de tus dispositivos</small></span>
          <Icono n="siguiente" />
        </button>
      </div>
      <Hoja abierta={abierta} titulo="Huella o Face ID" onCerrar={() => setAbierta(false)}>
        <Dispositivos />
      </Hoja>
    </>
  );
}

function Dispositivos() {
  const [lista, setLista] = useState<Huella[] | null>(null);
  const [falla, setFalla] = useState(false);
  const [puede, setPuede] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [quitar, setQuitar] = useState<Huella | null>(null);

  const cargar = () => listarHuellas().then((l) => { setLista(l); setFalla(false); }).catch(() => setFalla(true));
  useEffect(() => { cargar(); dispositivoConHuella().then(setPuede); }, []);

  async function activar() {
    setOcupado(true);
    try {
      await activarHuella();
      toast('Listo: la próxima vez entra con tu huella o Face ID');
      await cargar();
    } catch (e) {
      toast(explicarFalla(e as Error, 'activar').mensaje);
    } finally {
      setOcupado(false);
    }
  }

  async function borrar(h: Huella) {
    setOcupado(true);
    try {
      await quitarHuella(h.id);
      toast('Huella quitada');
    } catch {
      toast('No se pudo quitar. Intenta de nuevo.');
    } finally {
      await cargar();
      setOcupado(false);
    }
  }

  return (
    <div class="form">
      <p class="muted" style="margin:0">Entra sin escribir tu contraseña. Tu huella o tu cara nunca salen de tu dispositivo, y tu contraseña sigue funcionando.</p>

      {falla ? (
        <div class="aviso error" role="alert">
          No se pudieron cargar tus dispositivos. <button type="button" class="btn tocable" onClick={cargar}>Reintentar</button>
        </div>
      ) : !lista ? (
        <div class="esqueleto" style="min-height:72px" />
      ) : lista.length > 0 ? (
        <ul class="lista" style="list-style:none;margin:0;padding:0">
          {lista.map((h) => (
            <li key={h.id} class="item">
              <Icono n="huella" />
              <span class="txt">
                <b>{h.friendly_name || 'Dispositivo'}</b>
                <small>Activado el {fecha(h.created_at)}</small>
                {h.last_used_at && <small>Último uso: {fecha(h.last_used_at)}</small>}
              </span>
              <button type="button" class="btn tocable" disabled={ocupado} aria-label={`Quitar ${h.friendly_name || 'dispositivo'}, activado el ${fecha(h.created_at)}`} onClick={() => setQuitar(h)}>Quitar</button>
            </li>
          ))}
        </ul>
      ) : (
        <p style="margin:0">Aún no la activas en ningún dispositivo.</p>
      )}

      {puede && (
        <button type="button" class="btn filled tocable" disabled={ocupado} onClick={activar}>
          <Icono n="huella" /> {ocupado ? 'Un momento…' : 'Activar en este dispositivo'}
        </button>
      )}
      {puede === false && <p class="aviso info" style="margin:0">Este dispositivo no tiene huella, Face ID ni bloqueo de pantalla que se pueda usar aquí. Actívalo desde tu celular.</p>}

      <Confirmar abierta={!!quitar} titulo={`¿Quitar ${quitar?.friendly_name || 'este dispositivo'}?`} texto="Ya no se podrá entrar con esa huella o Face ID. Tu contraseña sigue igual y puedes activarla otra vez." si="Quitar" peligro
        onRespuesta={(ok) => { const h = quitar; setQuitar(null); if (ok && h) borrar(h); }} />
    </div>
  );
}
