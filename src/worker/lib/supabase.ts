import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env } from '../env';

// Cliente con la llave de servicio: solo vive en el Worker. Cada ruta valida antes quién llama.
export function supabaseAdmin(env: Env): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY.trim(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
