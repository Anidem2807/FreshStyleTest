// Planes (propuesta, precios en MXN al mes). El código solo usa `limites` para habilitar funciones.

export type PlanId = 'basico' | 'pro' | 'premium';

export interface Plan {
  id: PlanId;
  nombre: string;
  precio: number;
  lema: string;
  incluye: string[];
  costoExtra?: string;
  limites: { profesionales: number; whatsapp: boolean; mensajesWa: number; ia: boolean; anticipos: boolean };
}

export const PLANES: Plan[] = [
  {
    id: 'basico',
    nombre: 'Esencial',
    precio: 249,
    lema: 'Para empezar a recibir citas en línea',
    incluye: [
      'Hasta 2 profesionales',
      'Página de reservas con tu logo y colores',
      'Enlace y QR para compartir',
      'Confirmación y recordatorio por correo',
      'Agenda del día y de la semana',
      'Ingresos, gastos y balance del mes',
    ],
    limites: { profesionales: 2, whatsapp: false, mensajesWa: 0, ia: false, anticipos: false },
  },
  {
    id: 'pro',
    nombre: 'Profesional',
    precio: 499,
    lema: 'Para equipos que viven en WhatsApp',
    incluye: [
      'Todo lo de Esencial',
      'Hasta 10 profesionales, cada uno con su cuenta y su enlace',
      'Avisos y recordatorios por WhatsApp (300 al mes incluidos)',
      'El cliente confirma o cancela con un toque',
      'Anticipos con Mercado Pago',
      'Reportes por profesional y exportar a Excel',
    ],
    costoExtra: 'WhatsApp adicional: $0.60 por mensaje después de 300.',
    limites: { profesionales: 10, whatsapp: true, mensajesWa: 300, ia: false, anticipos: true },
  },
  {
    id: 'premium',
    nombre: 'Premium con IA',
    precio: 899,
    lema: 'Para que el sistema trabaje por ti',
    incluye: [
      'Todo lo de Profesional',
      'Profesionales ilimitados',
      'Asistente con IA: responde dudas y agenda por WhatsApp',
      'Resumen diario y sugerencias para llenar huecos',
      'Tu propio dominio (tunegocio.com)',
      '1,000 mensajes de WhatsApp al mes',
    ],
    costoExtra: 'Dominio propio: lo pagas tú (~$300 al año) y nosotros lo configuramos.',
    limites: { profesionales: 999, whatsapp: true, mensajesWa: 1000, ia: true, anticipos: true },
  },
];

export const planPorId = (id: string) => PLANES.find((p) => p.id === id) ?? PLANES[0];
export const DIAS_PRUEBA = 14;
