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
  return Boolean(await avisarRecordatorioCanal(env, d, conCorreo));
}

/** Igual que avisarRecordatorio, pero dice por dónde salió: 'whatsapp', 'correo' o null. */
export async function avisarRecordatorioCanal(env: Env, d: DatosCita, conCorreo = true): Promise<'whatsapp' | 'correo' | null> {
  if (await seguro(waRecordatorio(env, d))) return 'whatsapp';
  if (conCorreo && (await seguro(correoRecordatorio(env, d)))) return 'correo';
  return null;
}

export async function avisarCancelacion(env: Env, d: DatosCita) {
  const [correo, whatsapp] = await Promise.all([seguro(correoCancelacion(env, d)), seguro(waCancelacion(env, d))]);
  return correo || whatsapp;
}
