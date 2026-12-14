import type { Miembro, Negocio } from '../shared/tipos';

export interface Env {
  ASSETS: Fetcher;
  APP_URL: string;
  DOMINIO_BASE?: string; // p. ej. softservice.jep.digital: negocio.softservice.jep.digital abre su página
  CORREO_REMITENTE: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RESEND_API_KEY?: string;
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_ID?: string;
  ADMIN_CODIGO?: string;
  GOOGLE_CLIENT_ID?: string; // público: botón de Google en la propia página (Google Identity Services) // secreto: código para dar de alta administradores de la plataforma
  RESPALDOS?: R2Bucket; // opcional: respaldo diario
}

export type AppEnv = { Bindings: Env; Variables: { miembro: Miembro; negocio: Negocio } };
