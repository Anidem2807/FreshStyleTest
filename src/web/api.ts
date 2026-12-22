import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { signal } from '@preact/signals';
import type { Perfil } from '../shared/tipos';

let cliente: Promise<SupabaseClient> | null = null;

export interface ConfigPublica { supabaseUrl: string; supabaseAnonKey: string; captchaSitio?: string | null; captchaEntrar?: string | null }
let configCache: Promise<ConfigPublica> | null = null;

/** /api/config una sola vez por carga (Supabase y captcha). */
export function configPublica(): Promise<ConfigPublica> {
  configCache ??= fetch('/api/config').then((r) => r.json() as Promise<ConfigPublica>).catch((e) => { configCache = null; throw e; });
  return configCache;
}

/** Cliente de Supabase del navegador: solo para iniciar sesión. Los datos van por /api. */
export function supabase(): Promise<SupabaseClient> {
  // Se carga aparte para que las páginas públicas (catálogo, reservas) no descarguen Supabase.
  cliente ??= Promise.all([
    import('@supabase/supabase-js'),
    configPublica(),
  ]).then(([{ createClient }, { supabaseUrl, supabaseAnonKey }]) => {
    if (!supabaseUrl || !supabaseAnonKey) throw new Error('No se puede entrar por ahora. Avísale a soporte.');
    return createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, experimental: { passkey: true } } });
  });
  return cliente;
}

export const sesion = signal<Session | null | undefined>(undefined); // undefined = cargando
export const perfil = signal<Perfil | null>(null);

export async function iniciarSesion() {
  try {
    const sb = await supabase();
    const { data } = await sb.auth.getSession();
    sesion.value = data.session;
    sb.auth.onAuthStateChange((_e, s) => {
      sesion.value = s;
      if (!s) perfil.value = null;
    });
    if (data.session) await cargarPerfil();
  } catch {
    sesion.value = null;
  }
}

export async function cargarPerfil() {
  try {
    perfil.value = await api<Perfil>('/api/yo');
  } catch {
    perfil.value = null;
  }
}

export async function salir() {
  await (await supabase()).auth.signOut();
  perfil.value = null;
}

export class ErrorApi extends Error {
  constructor(message: string, public status: number, public datos?: { pasos?: unknown; captcha?: boolean }) {
    super(message);
  }
}

/** fetch a la API con la sesión del equipo. Lanza ErrorApi con el mensaje del servidor. */
export async function api<T>(ruta: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = sesion.value?.access_token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    init.body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(ruta, { ...init, headers });
  } catch {
    throw new ErrorApi('Sin conexión. Revisa tu señal e intenta de nuevo.', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; pasos?: unknown };
  if (!res.ok) throw new ErrorApi(data.error || 'Algo falló. Intenta de nuevo.', res.status, data);
  return data as T;
}
