import { useEffect } from 'preact/hooks';
import { activarPasskey, cargarMetodos, metodos, soportaPasskey, yo } from '../api';
import { Icono, avisar } from './ui';

/** Registra una llave de acceso (huella, Face ID o PIN del dispositivo) para entrar sin contraseña. */
export function BotonPasskey() {
  useEffect(cargarMetodos, []);
  // En la demo la cuenta se borra en una hora: la huella quedaría apuntando a una cuenta que ya no existe.
  if (yo.value?.negocio.demo) return <p class="tenue chico" style={{ margin: 0 }}><Icono n="fingerprint" /> En tu negocio real podrás entrar con huella o Face ID. En la demo no se activa porque la cuenta se borra en una hora.</p>;
  if (!soportaPasskey() || !metodos.value.passkey) return null;
  return (
    <button type="button" class="boton tonal" onClick={() => activarPasskey().then(() => avisar('Listo: la próxima vez entra con tu huella o Face ID')).catch((e) => (e as Error).message !== 'Cancelado' && avisar((e as Error).message))}>
      <Icono n="fingerprint" /> Activar huella o Face ID en este dispositivo
    </button>
  );
}
