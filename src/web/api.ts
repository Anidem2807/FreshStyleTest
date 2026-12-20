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
    return createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  });
  return cliente;
}

export const sesion = signal<Session | null | undefined>(undefined); // undefined = cargando
export const perfil = signal<Perfil | null>(null);
/** true cuando la sesión se venció o la cuenta dejó de estar activa: se manda al inicio. */
export const sesionVencida = signal(false);

export async function iniciarSesion() {
  // Se mira antes de crear el cliente, porque Supabase borra la sesión guardada si ya no la puede renovar.
  const habiaSesion = (() => {
    try { return Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)); } catch { return false; }
  })();
  try {
    const sb = await supabase();
    const { data } = await sb.auth.getSession();
    // Había una sesión guardada pero ya no se pudo renovar: se trata como vencida (va al inicio).
    if (!data.session && habiaSesion) sesionVencida.value = true;
    sesion.value = data.session;
    sb.auth.onAuthStateChange((_e, s) => {
      // Supabase cerró la sesión por su cuenta (no se pudo renovar): cuenta como vencida.
      if (!s && sesion.value && !saliendo) sesionVencida.value = true;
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
  } catch (e) {
    perfil.value = null;
    // Sin perfil no se puede mostrar nada: si la cuenta no está activa, se cierra la sesión
    // (si no, la pantalla se quedaba cargando para siempre). Sin señal se deja como está.
    if (e instanceof ErrorApi && e.status === 403) await cerrarSesionVencida();
  }
}

/** Cierra la sesión guardada en este dispositivo y manda al inicio. */
export async function cerrarSesionVencida() {
  if (!sesion.value) return;
  sesionVencida.value = true;
  perfil.value = null;
  try {
    await (await supabase()).auth.signOut({ scope: 'local' });
  } catch {
    /* Aunque falle, la sesión se olvida aquí abajo. */
  }
  sesion.value = null;
}

/** El token vigente: Supabase lo renueva si ya venció (p. ej. tras dejar el celular dormido). */
async function tokenVigente(forzar = false): Promise<string | undefined> {
  if (!sesion.value) return undefined;
  try {
    const sb = await supabase();
    const { data } = forzar ? await sb.auth.refreshSession() : await sb.auth.getSession();
    return data.session?.access_token;
  } catch {
    return forzar ? undefined : sesion.value?.access_token;
  }
}

let saliendo = false;
export async function salir() {
  sesionVencida.value = false;
  saliendo = true;
  try {
    await (await supabase()).auth.signOut();
  } finally {
    saliendo = false;
  }
  perfil.value = null;
}

export class ErrorApi extends Error {
  constructor(message: string, public status: number, public datos?: { pasos?: unknown; captcha?: boolean }) {
    super(message);
  }
}

/** fetch a la API con la sesión del equipo. Lanza ErrorApi con el mensaje del servidor. */
export async function api<T>(ruta: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  if (init.json !== undefined) init.body = JSON.stringify(init.json);
  const pedir = async (token: string | undefined) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (init.json !== undefined) headers.set('Content-Type', 'application/json');
    try {
      return await fetch(ruta, { ...init, headers });
    } catch {
      throw new ErrorApi('Sin conexión. Revisa tu señal e intenta de nuevo.', 0);
    }
  };
  const token = await tokenVigente();
  let res = await pedir(token);
  if (res.status === 401 && token) {
    // El servidor no aceptó la sesión: se intenta renovar una vez; si no se puede, se cierra y va al inicio.
    const nuevo = await tokenVigente(true);
    if (nuevo) res = await pedir(nuevo);
    if (res.status === 401) await cerrarSesionVencida();
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; pasos?: unknown };
  if (!res.ok) throw new ErrorApi(data.error || 'Algo falló. Intenta de nuevo.', res.status, data);
  return data as T;
}
