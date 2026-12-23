import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { diaEn } from '../../shared/fechas';
import { sumarDias } from '../../shared/agenda';

// Contador de visitas del catálogo público: solo totales por día, sin datos de quien entra.
export const visitas = new Hono<AppEnv>();
const PAGINAS = ['catalogo'];

visitas.post('/visitas', async (c) => {
  const b = (await c.req.json().catch(() => null)) as { pagina?: unknown; nueva?: unknown } | null;
  if (typeof b?.pagina !== 'string' || !PAGINAS.includes(b.pagina)) return c.json({ error: 'Página no válida' }, 400);
  const { error } = await supabaseAdmin(c.env).rpc('sumar_visita', { p_dia: diaEn(new Date(), c.env.ZONA_HORARIA), p_pagina: b.pagina, p_nueva: b.nueva === true });
  if (error) return fallo(c, error);
  return c.json({ ok: true });
});

/** Visitas del catálogo: hoy, últimos 7 días (con hoy) y mes en curso. */
visitas.get('/visitas', requiere('admin'), async (c) => {
  const hoy = diaEn(new Date(), c.env.ZONA_HORARIA);
  const semana = sumarDias(hoy, -6);
  const mes = `${hoy.slice(0, 7)}-01`;
  const { data, error } = await supabaseAdmin(c.env)
    .from('visitas').select('dia, visitas, personas').eq('pagina', 'catalogo').gte('dia', semana < mes ? semana : mes);
  if (error) return fallo(c, error);
  const desde = (dia: string) => data.filter((r) => r.dia >= dia)
    .reduce((s, r) => ({ visitas: s.visitas + r.visitas, personas: s.personas + r.personas }), { visitas: 0, personas: 0 });
  return c.json({ hoy: desde(hoy), semana: desde(semana), mes: desde(mes) });
});
