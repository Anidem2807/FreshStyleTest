import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv, Env } from '../env';
import { requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { correoEspera } from '../lib/correos';
import { supabaseAdmin } from '../lib/supabase';
import { DIAS_AGENDA, correoValido, diaSemana, horariosLibres, sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { normalizarTelefono } from '../../shared/telefono';
import { barberoPrincipal, datosAgenda } from './agenda';

// Portafolio de Snoop, tarjeta de lealtad y lista de espera.
export const barberia = new Hono<AppEnv>();
const panel = requiere('barbero');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS = ['image/webp', 'image/jpeg', 'image/png'];

// ---------------------------------------------------------------- Portafolio

barberia.get('/portafolio', async (c) => {
  const { data, error } = await supabaseAdmin(c.env)
    .from('portafolio').select('id, imagen, servicio_id, descripcion').eq('activo', true)
    .order('orden', { ascending: false }).order('creado', { ascending: false }).limit(60);
  if (error) return c.json({ error: error.message }, 500);
  c.header('Cache-Control', 'public, max-age=120');
  return c.json(data);
});

barberia.get('/agenda/portafolio', panel, async (c) => {
  const { data, error } = await supabaseAdmin(c.env)
    .from('portafolio').select('id, imagen, servicio_id, descripcion, activo, creado')
    .order('orden', { ascending: false }).order('creado', { ascending: false });
  if (error) return c.json({ error: error.message }, 500);
  return c.json(data);
});

// La foto llega ya reducida desde el teléfono; servicio y descripción van en la URL.
barberia.post('/agenda/portafolio', panel, async (c) => {
  const tipo = c.req.header('Content-Type') ?? '';
  if (!TIPOS.includes(tipo)) return c.json({ error: 'Sube una imagen JPG, PNG o WebP' }, 400);
  const cuerpo = await c.req.arrayBuffer();
  if (!cuerpo.byteLength || cuerpo.byteLength > 2 * 1024 * 1024) return c.json({ error: 'La foto debe pesar menos de 2 MB' }, 400);
  const servicio = c.req.query('servicio');
  const sb = supabaseAdmin(c.env);
  const ruta = `${crypto.randomUUID()}.${tipo.split('/')[1]}`;
  const { error } = await sb.storage.from('portafolio').upload(ruta, cuerpo, { contentType: tipo, cacheControl: '31536000', upsert: false });
  if (error) return c.json({ error: error.message }, 500);
  const imagen = sb.storage.from('portafolio').getPublicUrl(ruta).data.publicUrl;
  const { data, error: e2 } = await sb.from('portafolio').insert({
    imagen, ruta, servicio_id: servicio && UUID.test(servicio) ? servicio : null,
    descripcion: (c.req.query('descripcion') ?? '').trim().slice(0, 140), subido_por: c.get('perfil').id,
  }).select('id, imagen, servicio_id, descripcion, activo, creado').single();
  if (e2) return c.json({ error: e2.message }, 500);
  return c.json(data, 201);
});

barberia.patch('/agenda/portafolio/:id', panel, async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<{ servicio_id?: string | null; descripcion?: string; activo?: boolean }>().catch(() => ({}) as Record<string, never>);
  if (!UUID.test(id)) return c.json({ error: 'Foto inválida' }, 400);
  const cambios: Record<string, unknown> = {};
  if (b.servicio_id !== undefined) cambios.servicio_id = b.servicio_id && UUID.test(b.servicio_id) ? b.servicio_id : null;
  if (typeof b.descripcion === 'string') cambios.descripcion = b.descripcion.trim().slice(0, 140);
  if (typeof b.activo === 'boolean') cambios.activo = b.activo;
  const { error } = await supabaseAdmin(c.env).from('portafolio').update(cambios).eq('id', id);
  if (error) return c.json({ error: error.message }, 500);
  return c.json({ ok: true });
});

barberia.delete('/agenda/portafolio/:id', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Foto inválida' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data } = await sb.from('portafolio').delete().eq('id', id).select('ruta').maybeSingle();
  if (data?.ruta) await sb.storage.from('portafolio').remove([data.ruta]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- Tarjeta de lealtad

export interface Lealtad { activa: boolean; meta: number; premio: string; sellos: number; premios: number }

async function configLealtad(sb: SupabaseClient) {
  const { data } = await sb.from('ajustes').select('valor').eq('clave', 'lealtad').maybeSingle();
  const v = (data?.valor ?? {}) as { activa?: boolean; sellos?: number; premio?: string };
  return { activa: v.activa !== false, meta: Math.max(2, Number(v.sellos) || 10), premio: v.premio || 'Corte gratis' };
}

/** Sellos de la tarjeta actual (cortes atendidos menos los ya canjeados) y premios listos para canjear. */
export async function lealtadDe(sb: SupabaseClient, clienteId: string): Promise<Lealtad> {
  const [cfg, { data }] = await Promise.all([configLealtad(sb), sb.from('sellos_lealtad').select('cortes, canjeados').eq('cliente_id', clienteId).maybeSingle()]);
  const libres = Math.max(0, (data?.cortes ?? 0) - (data?.canjeados ?? 0));
  return { ...cfg, sellos: libres % cfg.meta, premios: Math.floor(libres / cfg.meta) };
}

barberia.get('/agenda/lealtad', panel, async (c) => c.json(await configLealtad(supabaseAdmin(c.env))));

barberia.put('/agenda/lealtad', panel, async (c) => {
  const b = await c.req.json<{ activa?: boolean; sellos?: number; premio?: string }>().catch(() => ({}) as Record<string, never>);
  const sellos = Number(b.sellos);
  const premio = String(b.premio ?? '').trim().slice(0, 60);
  if (!Number.isInteger(sellos) || sellos < 2 || sellos > 30) return c.json({ error: 'Los sellos van de 2 a 30' }, 400);
  if (premio.length < 3) return c.json({ error: 'Escribe el premio' }, 400);
  const sb = supabaseAdmin(c.env);
  const { error } = await sb.from('ajustes').upsert({ clave: 'lealtad', valor: { activa: b.activa !== false, sellos, premio }, actualizado: new Date().toISOString() });
  if (error) return c.json({ error: error.message }, 500);
  await anotar(sb, c.get('perfil'), 'lealtad.ajustar', { sellos, premio, activa: b.activa !== false });
  return c.json({ ok: true });
});

barberia.post('/agenda/clientes/:id/canjear', panel, async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json({ error: 'Cliente inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const l = await lealtadDe(sb, id);
  if (!l.activa || l.premios < 1) return c.json({ error: 'Aún no completa su tarjeta' }, 409);
  const { error } = await sb.from('canjes_lealtad').insert({ cliente_id: id, sellos: l.meta, premio: l.premio, registrado_por: c.get('perfil').id });
  if (error) return c.json({ error: error.message }, 500);
  await anotar(sb, c.get('perfil'), 'lealtad.canjear', { cliente_id: id, premio: l.premio });
  return c.json(await lealtadDe(sb, id));
});

// ---------------------------------------------------------------- Lista de espera

interface Anotarse { servicio_id?: string; dia?: string; nombre?: string; telefono?: string; email?: string; sitio?: string }

barberia.post('/lista-espera', async (c) => {
  const b = await c.req.json<Anotarse>().catch(() => ({}) as Anotarse);
  if (b.sitio) return c.json({ ok: true }); // trampa para bots
  const nombre = (b.nombre ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const telefono = normalizarTelefono(b.telefono ?? '');
  const email = (b.email ?? '').trim().toLowerCase();
  const dia = b.dia ?? '';
  if (nombre.length < 2) return c.json({ error: 'Escribe tu nombre' }, 400);
  if (!telefono) return c.json({ error: 'El teléfono debe tener 10 dígitos' }, 400);
  if (!correoValido(email)) return c.json({ error: 'Escribe tu correo para avisarte' }, 400);
  const hoy = diaEn(new Date(), c.env.ZONA_HORARIA);
  if (!DIA.test(dia) || dia < hoy || dia >= sumarDias(hoy, DIAS_AGENDA)) return c.json({ error: 'Ese día no está disponible' }, 400);
  const sb = supabaseAdmin(c.env);
  const { data: s } = await sb.from('servicios').select('id').eq('id', UUID.test(b.servicio_id ?? '') ? b.servicio_id! : '00000000-0000-0000-0000-000000000000').eq('activo', true).maybeSingle();
  if (!s) return c.json({ error: 'Elige un servicio' }, 400);
  const { data: cliente, error: e1 } = await sb.from('clientes')
    .upsert({ telefono, nombre, email, actualizado: new Date().toISOString() }, { onConflict: 'telefono' }).select('id').single();
  if (e1) return c.json({ error: e1.message }, 500);
  const { data, error } = await sb.from('lista_espera').insert({ cliente_id: cliente.id, servicio_id: s.id, dia }).select('token').single();
  if (error) return c.json(error.code === '23505' ? { error: 'Ya estás en la lista de ese día. Te avisamos por correo.' } : { error: error.message }, error.code === '23505' ? 409 : 500);
  return c.json({ token: data.token }, 201);
});

barberia.post('/lista-espera/:token/salir', async (c) => {
  const token = c.req.param('token');
  if (!UUID.test(token)) return c.json({ error: 'Enlace inválido' }, 400);
  await supabaseAdmin(c.env).from('lista_espera').update({ estado: 'cancelada' }).eq('token', token).in('estado', ['activa', 'avisada']);
  return c.json({ ok: true });
});

/**
 * Se libera un lugar ese día: avisa por correo a quienes esperan y ahora sí caben.
 * Se avisa a todos a la vez; el primero que reserve se queda el horario.
 */
export async function avisarEspera(env: Env, dia: string) {
  const sb = supabaseAdmin(env);
  const { data } = await sb.from('lista_espera')
    .select('id, token, servicio_id, servicios(nombre, duracion_min), clientes(nombre, email, sin_correos)')
    .eq('dia', dia).eq('estado', 'activa');
  const filas = (data ?? []) as unknown as {
    id: string; token: string; servicio_id: string; servicios: { nombre: string; duracion_min: number }; clientes: { nombre: string; email: string | null; sin_correos: boolean };
  }[];
  if (!filas.length) return 0;
  const barbero = await barberoPrincipal(sb);
  if (!barbero) return 0;
  const datos = await datosAgenda(sb, barbero.id, inicioDelDia(dia, env.ZONA_HORARIA), inicioDelDia(sumarDias(dia, 1), env.ZONA_HORARIA));
  let avisados = 0;
  for (const f of filas) {
    if (!f.clientes.email) continue;
    const libres = horariosLibres({ dia, zona: env.ZONA_HORARIA, horario: datos.horario.get(diaSemana(dia)), descansos: datos.descansos, ocupados: datos.ocupados, duracion: f.servicios.duracion_min, turnos: datos.turnosDe(dia) });
    if (!libres.length) continue;
    const ok = await correoEspera(env, { nombre: f.clientes.nombre, email: f.clientes.email, dia, servicio: f.servicios.nombre, servicio_id: f.servicio_id, token: f.token, primera: libres[0] }).catch(() => false);
    if (ok) {
      await sb.from('lista_espera').update({ estado: 'avisada', avisada_en: new Date().toISOString() }).eq('id', f.id);
      avisados++;
    }
  }
  return avisados;
}
