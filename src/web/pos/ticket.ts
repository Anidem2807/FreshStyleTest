import { dinero } from '../formato';
import type { VentaLocal } from './cola';
import { normalizarTelefono, telefonoWhatsApp } from '../../shared/telefono';

export const REDES = {
  tiktok: 'https://www.tiktok.com/@fresh.style.perfumeria',
  facebook: 'https://www.facebook.com/share/17PWYbBp4i/',
};

export function textoTicket(v: VentaLocal): string {
  const lineas = v.items.map((i) => {
    const desc = i.rellenado ? ` (Relleno FreshStyle −${dinero(i.descuento_relleno)})` : '';
    const tam = i.ml ? ` ${i.ml} ml` : '';
    return `• ${i.cantidad}× ${i.nombre}${tam}${desc}  ${dinero((i.precio_unitario - i.descuento_relleno) * i.cantidad)}`;
  });
  const fecha = new Date(v.fecha).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  return [
    '*FreshStyle Perfumería*',
    `Ticket ${v.folio}`,
    fecha,
    '',
    ...lineas,
    '',
    v.descuento ? `Descuento: −${dinero(v.descuento)}` : '',
    `*Total: ${dinero(v.total)}*`,
    `Pago: ${v.metodo}${v.cambio ? ` · Cambio ${dinero(v.cambio)}` : ''}`,
    '',
    '¡Gracias por tu compra! 🖤',
    `TikTok: ${REDES.tiktok}`,
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n');
}

/** Enlace de WhatsApp: al número del cliente si se escribió, o para elegir el chat. */
export function enlaceWhatsApp(v: VentaLocal, telefono = ''): string {
  const t = normalizarTelefono(telefono);
  const texto = encodeURIComponent(textoTicket(v));
  return t ? `https://wa.me/${telefonoWhatsApp(t)}?text=${texto}` : `https://wa.me/?text=${texto}`;
}
