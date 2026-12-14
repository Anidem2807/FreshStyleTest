import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { signal } from '@preact/signals';
import type { Miembro, Negocio } from '../shared/tipos';

let cliente: Promise<SupabaseClient> | null = null;

/** Supabase en el navegador: solo para la sesión. Los datos van por /api. */
export function supabase(): Promise<SupabaseClient> {
  cliente ??= Promise.all([
    import('@supabase/supabase-js'),
    fetch('/api/config').then((r) => r.json() as Promise<{ supabaseUrl: string; supabaseAnonKey: string }>),
  ]).then(([{ createClient }, { supabaseUrl, supabaseAnonKey }]) => createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } }));
  return cliente;
}

export const sesion = signal<Session | null | undefined>(undefined); // undefined = cargando
export const yo = signal<{ miembro: Miembro; negocio: Negocio; negocios: { id: string; nombre: string; slug: string }[] } | null>(null);
export const esAdmin = () => ['dueno', 'admin'].includes(yo.value?.miembro.rol ?? '');

let iniciada: Promise<void> | null = null;
export function iniciarSesion() {
  iniciada ??= (async () => {
    try {
      const sb = await supabase();
      const { data } = await sb.auth.getSession();
      sesion.value = data.session;
      sb.auth.onAuthStateChange((_e, s) => {
        sesion.value = s;
        if (!s) yo.value = null;
      });
      if (data.session) await cargarYo();
    } catch {
      sesion.value = null;
    }
  })();
  return iniciada;
}

export async function cargarYo() {
  try {
    yo.value = await api('/api/p/yo');
  } catch {
    yo.value = null;
  }
}

export async function entrar(correo: string, password: string) {
  const sb = await supabase();
  const { data, error } = await sb.auth.signInWithPassword({ email: correo, password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'Correo o contraseña incorrectos' : 'No pudimos entrar. Intenta de nuevo.');
  sesion.value = data.session;
  await cargarYo();
  if (!yo.value) throw new Error('Tu cuenta no está ligada a ningún negocio');
}

export async function salir() {
  await (await supabase()).auth.signOut();
  yo.value = null;
  localStorage.removeItem('negocio');
}

export class ErrorApi extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T>(ruta: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = sesion.value?.access_token;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const negocio = localStorage.getItem('negocio');
  if (negocio) headers.set('X-Negocio', negocio);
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
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ErrorApi(data.error || 'Algo falló. Intenta de nuevo.', res.status);
  return data as T;
}
