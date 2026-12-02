import type { Perfil } from '../shared/tipos';

export interface Env {
  ASSETS: Fetcher;
  APP_URL: string;
  ZONA_HORARIA: string;
  CORREO_REMITENTE: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  RESEND_API_KEY?: string;
}

export type AppEnv = { Bindings: Env; Variables: { perfil: Perfil } };
