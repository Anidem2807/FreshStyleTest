import type { HorarioDia } from './agenda';

export type Rol = 'dueno' | 'admin' | 'profesional';
export type Estado = 'pendiente' | 'confirmada' | 'atendida' | 'cancelada' | 'falta';
export type Canal = 'correo' | 'whatsapp';
export type Evento = 'nueva' | 'confirmada' | 'cancelada' | 'resumen';
export type Horario = Partial<Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', HorarioDia>>;
export interface Colores { primario: string; fondo: string; acento: string }

export interface Negocio {
  id: string;
  slug: string;
  nombre: string;
  giro: string;
  plan: 'basico' | 'pro' | 'premium';
  prueba_hasta: string | null;
  colores: Colores;
  logo: string | null;
  telefono: string | null;
  whatsapp: string | null;
  correo: string | null;
  direccion: string | null;
  descripcion: string | null;
  zona: string;
  horario: Horario;
  avisos_cliente: { correo: boolean; whatsapp: boolean; recordatorio_horas: number };
  demo: boolean;
  expira_en: string | null;
  cortesia?: boolean;
  paso_reserva?: number;
  pagado_hasta?: string | null;
}

/** ¿Puede usar el panel? Demo, prueba/cortesía vigente o pagado. */
export function accesoVigente(n: Pick<Negocio, 'demo' | 'prueba_hasta' | 'pagado_hasta'>, ahora = Date.now()) {
  if (n.demo) return true;
  const hasta = Math.max(n.prueba_hasta ? Date.parse(n.prueba_hasta) : 0, n.pagado_hasta ? Date.parse(n.pagado_hasta) : 0);
  return hasta > ahora;
}

export interface Miembro {
  id: string;
  negocio_id: string;
  user_id: string | null;
  nombre: string;
  rol: Rol;
  atiende: boolean;
  correo: string | null;
  telefono: string | null;
  color: string;
  horario: Horario | null;
  avisos: Record<Evento, Record<Canal, boolean>>;
  activo: boolean;
  orden: number;
  slug: string | null;
  bio: string | null;
}

export interface Servicio {
  id: string;
  negocio_id: string;
  categoria: string;
  nombre: string;
  descripcion: string | null;
  duracion: number;
  precio: number;
  activo: boolean;
  orden: number;
}

export interface Cita {
  id: string;
  negocio_id: string;
  miembro_id: string;
  servicio_id: string | null;
  servicio: string;
  precio: number;
  inicio: string;
  fin: string;
  cliente: string;
  telefono: string | null;
  correo: string | null;
  notas: string | null;
  estado: Estado;
  origen: 'en_linea' | 'negocio';
  token: string;
}

export interface Movimiento {
  id: string;
  tipo: 'ingreso' | 'gasto';
  concepto: string;
  categoria: string;
  monto: number;
  metodo: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
  fecha: string;
  cita_id: string | null;
  miembro_id: string | null;
}

export interface Aviso {
  id: string;
  cita_id: string | null;
  para: string;
  canal: Canal;
  evento: string;
  destino: string | null;
  asunto: string | null;
  cuerpo: string | null;
  estado: 'enviado' | 'simulado' | 'fallido' | 'sin_plan';
  creado_en: string;
}

/** Lo que ve el público de un negocio. */
export interface NegocioPublico {
  negocio: Pick<Negocio, 'slug' | 'nombre' | 'giro' | 'colores' | 'logo' | 'telefono' | 'whatsapp' | 'direccion' | 'descripcion' | 'horario' | 'demo' | 'zona'>;
  servicios: Pick<Servicio, 'id' | 'categoria' | 'nombre' | 'descripcion' | 'duracion' | 'precio'>[];
  equipo: { id: string; nombre: string; slug: string | null; bio: string | null; color: string; servicios: string[] }[];
}

export const ETIQUETA_ESTADO: Record<Estado, string> = {
  pendiente: 'Por confirmar',
  confirmada: 'Confirmada',
  atendida: 'Atendida',
  cancelada: 'Cancelada',
  falta: 'No vino',
};

export const ETIQUETA_EVENTO: Record<Evento, string> = {
  nueva: 'Cuando agendan una cita',
  confirmada: 'Cuando el cliente confirma',
  cancelada: 'Cuando cancelan',
  resumen: 'Resumen de mi día (7 a. m.)',
};

export const slugValido = (s: string) => /^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/.test(s);
export function aSlug(t: string) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}
