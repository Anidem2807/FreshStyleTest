import type { SupabaseClient } from '@supabase/supabase-js';
import type { Perfil } from '../../shared/tipos';

/** Deja constancia de una acción del equipo para que el dueño la pueda revisar. Nunca rompe la acción. */
export async function anotar(sb: SupabaseClient, quien: Pick<Perfil, 'id' | 'nombre'>, accion: string, detalle: Record<string, unknown> = {}) {
  const { error } = await sb.from('bitacora').insert({ usuario_id: quien.id, usuario_nombre: quien.nombre, accion, detalle });
  if (error) console.error('bitacora', error.message);
}
