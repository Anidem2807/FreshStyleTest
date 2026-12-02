export type Rol = 'admin' | 'barbero' | 'vendedor';

export interface Perfil {
  id: string;
  nombre: string;
  rol: Rol;
  sucursal_id: string | null;
  punto_venta: string;
  /** Permisos extra además del rol, p. ej. 'inventario'. */
  permisos?: string[];
}

export interface Perfume {
  id: string;
  codigo: number;
  nombre: string;
  descripcion: string;
  genero: 'Hombre' | 'Mujer' | 'Unisex';
  familias: string[];
  imagen: string | null;
  mas_vendido: boolean;
  precio_base: number;
  precios: Record<number, number>;
  activo: boolean;
  existencia_ml: number | null;
}

export interface Servicio {
  id: string;
  nombre: string;
  descripcion: string | null;
  precio: number;
  duracion_min: number;
  categoria: string | null;
  es_paquete: boolean;
}

export const PERMISOS: Record<Rol, string[]> = {
  admin: ['pos', 'agenda', 'admin'],
  barbero: ['agenda'],
  vendedor: ['pos'],
};
