import { dinero } from '../formato';

// Textos de la ayuda de la reserva. Cambian con el paso y con lo que el cliente tiene en pantalla.
export type PasoAyuda = 1 | 2 | 3 | 4;
export interface ContextoAyuda {
  /** El día elegido ya no tiene horarios: se ve la lista de espera. */
  lleno?: boolean;
  /** Se puede escoger con quién. */
  variosBarberos?: boolean;
  /** Algún día trae precio especial (la marca "$"). */
  precioEspecial?: boolean;
  /** seguro: siempre se cobra. posible: depende de las visitas del cliente. */
  anticipo?: 'no' | 'posible' | 'seguro';
  /** Cuánto es, si ya se eligió el servicio. */
  montoAnticipo?: number;
}
export interface Pista { icono: string; texto: string }

const si = (cond: unknown, icono: string, texto: string): Pista[] => (cond ? [{ icono, texto }] : []);

/** Qué hacer en el paso que se está viendo. */
export function pistasDe(paso: PasoAyuda, c: ContextoAyuda = {}): Pista[] {
  if (paso === 1) return [
    { icono: 'tijeras', texto: 'Toca el servicio que quieres. Junto a cada uno ves cuánto dura y cuánto cuesta.' },
    { icono: 'calendario', texto: 'Después eliges el día, la hora y dejas tus datos. Son 4 pasos.' },
  ];
  if (paso === 2) return [
    ...si(c.variosBarberos, 'clientes', 'Elige con quién quieres tu cita, o deja “El primero con lugar” para ver más horarios.'),
    { icono: 'calendario', texto: 'Toca un día. El número de abajo es cuántos horarios quedan; los días apagados no tienen lugar.' },
    { icono: 'espera', texto: '“Lleno” quiere decir que ya no hay horarios, pero puedes tocarlo y anotarte en la lista de espera.' },
    ...si(c.precioEspecial, 'etiqueta', 'Los días con “$” tienen un precio especial.'),
  ];
  if (paso === 3 && c.lleno) return [
    { icono: 'espera', texto: 'Este día está lleno. Deja tus datos y te avisamos si se libera un lugar.' },
    { icono: 'calendario', texto: 'Si prefieres no esperar, elige otro día en la tira de arriba o toca “Ver mes”.' },
  ];
  if (paso === 3) return [
    { icono: 'reloj', texto: 'Toca la hora que te acomode. Solo aparecen las que están libres.' },
    { icono: 'calendario', texto: '¿Ninguna te queda? Cambia de día con las flechas o la tira de arriba, o toca “Ver mes”.' },
  ];
  return [
    { icono: 'editar', texto: 'Escribe tu nombre, tu WhatsApp a 10 dígitos y tu correo. Al correo te llega la confirmación.' },
    { icono: 'atras', texto: 'Para cambiar el servicio, el día o la hora, toca su botón arriba de la página.' },
    { icono: 'check', texto: c.anticipo === 'seguro' ? 'Revisa el resumen y toca “Pagar”. Tu lugar queda apartado al completar el pago.' : 'Revisa el resumen y toca “Reservar”. Hasta entonces no se aparta nada.' },
  ];
}

/** Dudas comunes, iguales en todos los pasos. */
export function preguntasDe(c: ContextoAyuda = {}): { p: string; r: string }[] {
  const monto = c.montoAnticipo ? ` de ${dinero(c.montoAnticipo)}` : '';
  const pago = c.anticipo === 'seguro' ? `Para apartar pagas un anticipo${monto} con Mercado Pago. El resto lo pagas en la barbería.`
    : c.anticipo === 'posible' ? `Pagas en la barbería. En algunos casos se pide un anticipo${monto} con Mercado Pago para apartar; si te toca, te llevamos a pagarlo al reservar.`
    : 'Pagas en la barbería, el día de tu cita. Reservar no tiene costo.';
  return [
    { p: '¿Necesito una cuenta?', r: 'No. Solo te pedimos tus datos en el último paso.' },
    { p: '¿Cuándo pago?', r: pago },
    { p: '¿Puedo cancelar o cambiar mi cita?', r: 'Sí. Abre tu cita desde el correo de confirmación y toca “Cancelar cita”. Para cambiarla, cancélala y reserva otra.' },
    { p: '¿Puedo reservar para alguien más?', r: 'Sí. Haz una reserva por persona; puedes tener hasta 3 citas próximas con tus datos.' },
  ];
}
