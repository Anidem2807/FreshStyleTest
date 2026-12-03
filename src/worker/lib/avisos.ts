import type { Env } from '../env';
import { correoCancelacion, correoConfirmacion, correoRecordatorio, type DatosCita } from './correos';
import { waCancelacion, waConfirmacion, waRecordatorio } from './whatsapp';

// Avisos al cliente por los dos canales. Ninguno lanza: si uno falla o no está configurado, sigue el otro.
const seguro = (p: Promise<boolean>) => p.catch((e) => (console.error('aviso', e), false));

/** Confirmación: correo (trae el botón de calendario) y WhatsApp a la vez. */
export async function avisarConfirmacion(env: Env, d: DatosCita) {
  const [correo, whatsapp] = await Promise.all([seguro(correoConfirmacion(env, d)), seguro(waConfirmacion(env, d))]);
  return { correo, whatsapp, alguno: correo || whatsapp };
}

/** Recordatorio: primero WhatsApp (con botones Confirmar / Cancelar); el correo solo si WhatsApp no salió. */
export async function avisarRecordatorio(env: Env, d: DatosCita, conCorreo = true) {
  if (await seguro(waRecordatorio(env, d))) return true;
  return conCorreo ? seguro(correoRecordatorio(env, d)) : false;
}

export async function avisarCancelacion(env: Env, d: DatosCita) {
  const [correo, whatsapp] = await Promise.all([seguro(correoCancelacion(env, d)), seguro(waCancelacion(env, d))]);
  return correo || whatsapp;
}
