import { activarPasskey, soportaPasskey } from '../api';
import { Icono, avisar } from './ui';

/** Registra una llave de acceso (huella, Face ID o PIN del dispositivo) para entrar sin contraseña. */
export function BotonPasskey() {
  if (!soportaPasskey()) return null;
  return (
    <button type="button" class="boton tonal" onClick={() => activarPasskey().then(() => avisar('Listo: la próxima vez entra con tu huella o Face ID')).catch((e) => (e as Error).message !== 'Cancelado' && avisar((e as Error).message))}>
      <Icono n="fingerprint" /> Activar huella o Face ID en este dispositivo
    </button>
  );
}
