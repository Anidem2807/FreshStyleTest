export type Rol = 'admin' | 'barbero' | 'vendedor';
export const NOMBRE_ROL: Record<Rol, string> = { admin: 'Administrador', barbero: 'Barbero', vendedor: 'Vendedor' };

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

/** ¿Recibe citas? Rol barbero, o cualquier cuenta con el permiso extra 'barbero' (Snoop admin, Aarón vendedor). */
export const atiendeCitas = (p: Pick<Perfil, 'rol' | 'permisos'>) => p.rol === 'barbero' || !!p.permisos?.includes('barbero');

/** Módulos que puede abrir una cuenta: los de su rol, sus permisos extra y la agenda si atiende citas. */
export const permisosDe = (p: Pick<Perfil, 'rol' | 'permisos'>) =>
  [...new Set([...PERMISOS[p.rol], ...(p.rol === 'admin' ? ['inventario'] : p.permisos ?? []), ...(atiendeCitas(p) ? ['agenda'] : [])])];

/** "Snoop", "Snoop y Aarón", "Snoop, Aarón y Beto". */
export const listaNombres = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);
