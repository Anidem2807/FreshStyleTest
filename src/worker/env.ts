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
  // Mercado Pago (secretos; de prueba con la cuenta de Cheke, al entregar las de Snoop)
  MP_ACCESS_TOKEN?: string;
  MP_PUBLIC_KEY?: string;
  MP_WEBHOOK_SECRET?: string;
  // WhatsApp Cloud API de Meta (secretos). Sin token ni número no se envía nada y todo sigue por correo.
  WHATSAPP_TOKEN?: string; // token permanente de un usuario del sistema
  WHATSAPP_PHONE_ID?: string; // identificador del número de teléfono (no el número)
  WHATSAPP_APP_SECRET?: string; // clave secreta de la app: valida que los avisos vengan de Meta
  WHATSAPP_VERIFY_TOKEN?: string; // palabra que inventas y pegas igual en Meta al registrar el webhook
}

export type AppEnv = { Bindings: Env; Variables: { perfil: Perfil } };
