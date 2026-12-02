import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { supabaseAdmin } from '../lib/supabase';
import { diaSemana, horariosLibres, sumarDias } from '../../shared/agenda';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { barberoPrincipal, datosAgenda } from './agenda';

// Datos de prueba para el demo: ventas, citas, cobros y gastos de esta semana, un día lleno y uno casi lleno.
// Todo va marcado ([demo] en notas/concepto, folio DEMO-, teléfonos 330000xxxx) y se borra con un botón.
export const demo = new Hono<AppEnv>();
const admin = requiere('admin');
const MARCA = '[demo]';
const TEL = '330000'; // + 4 dígitos

const NOMBRES = ['Luis Martínez', 'Pedro Ramírez', 'Jorge Aguilar', 'Ángel Torres', 'Daniel Herrera', 'Carlos Medina', 'Iván Rosales', 'Óscar Navarro', 'Ricardo Peña', 'Emilio Castro', 'Diego Salas', 'Raúl Ibarra'];
const METODOS = ['Efectivo', 'Efectivo', 'Tarjeta', 'Transferencia'];

/** Aleatorio con semilla: el mismo día da los mismos datos. */
function azar(semilla: number) {
  let s = semilla >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Instante de un día a una hora local. */
const a = (dia: string, hhmm: string, zona: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.parse(inicioDelDia(dia, zona)) + (h * 60 + m) * 60e3);
};

async function contar(sb: SupabaseClient) {
  const [ventas, citas, clientes, gastos] = await Promise.all([
    sb.from('ventas').select('id', { count: 'exact', head: true }).like('folio', 'DEMO-%'),
    sb.from('citas').select('id', { count: 'exact', head: true }).like('notas', `${MARCA}%`),
    sb.from('clientes').select('id', { count: 'exact', head: true }).like('telefono', `${TEL}%`),
    sb.from('gastos').select('id', { count: 'exact', head: true }).like('concepto', `${MARCA}%`),
  ]);
  return { ventas: ventas.count ?? 0, citas: citas.count ?? 0, clientes: clientes.count ?? 0, gastos: gastos.count ?? 0 };
}

demo.get('/demo', admin, async (c) => c.json(await contar(supabaseAdmin(c.env))));

/** Borra todo lo marcado como demo. También lo usa el alta (para no duplicar). */
export async function borrarDemo(sb: SupabaseClient) {
  const { data: cls } = await sb.from('clientes').select('id').like('telefono', `${TEL}%`);
  const clientes = (cls ?? []).map((x) => x.id as string);
  // Citas demo y también las que alguien haya hecho con un cliente demo (si no, el cliente no se puede borrar).
  const { data: cis } = await sb.from('citas').select('id').like('notas', `${MARCA}%`);
  const citas = new Set((cis ?? []).map((x) => x.id as string));
  for (let i = 0; i < clientes.length; i += 100) {
    const { data } = await sb.from('citas').select('id').in('cliente_id', clientes.slice(i, i + 100));
    for (const x of data ?? []) citas.add(x.id as string);
  }
  const { data: vs } = await sb.from('ventas').select('id').like('folio', 'DEMO-%');
  const ventas = (vs ?? []).map((x) => x.id as string);
  const trozos = <T,>(l: T[]) => Array.from({ length: Math.ceil(l.length / 100) }, (_, i) => l.slice(i * 100, i * 100 + 100));
  const ok = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };

  ok(await sb.from('cobros').delete().like('concepto', `${MARCA}%`));
  for (const t of trozos([...citas])) {
    ok(await sb.from('cobros').delete().in('cita_id', t));
    await sb.from('pagos').delete().in('cita_id', t).then(() => undefined, () => undefined);
    ok(await sb.from('citas').delete().in('id', t));
  }
  for (const t of trozos(clientes)) ok(await sb.from('clientes').delete().in('id', t));
  for (const t of trozos(ventas)) {
    ok(await sb.from('movimientos_inventario').delete().in('venta_id', t)); // regresa los ml al inventario
    ok(await sb.from('ventas').delete().in('id', t));
  }
  ok(await sb.from('gastos').delete().like('concepto', `${MARCA}%`));
}

demo.delete('/demo', admin, async (c) => {
  const sb = supabaseAdmin(c.env);
  try {
    const antes = await contar(sb);
    await borrarDemo(sb);
    await anotar(sb, c.get('perfil'), 'demo.borrar', antes);
    return c.json({ ok: true, borrados: antes });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});

demo.post('/demo', admin, async (c) => {
  const env = c.env;
  const zona = env.ZONA_HORARIA;
  const sb = supabaseAdmin(env);
  const yo = c.get('perfil');
  try {
    await borrarDemo(sb);
    const hoy = diaEn(new Date(), zona);
    const lunes = sumarDias(hoy, -((diaSemana(hoy) + 6) % 7));
    const r = azar(Number(hoy.replaceAll('-', '')));
    const elige = <T,>(l: T[]) => l[Math.floor(r() * l.length)];

    // ---------------------------------------------------------------- Clientes
    const { data: clientes, error: e1 } = await sb.from('clientes')
      .insert(NOMBRES.map((nombre, i) => ({ nombre, telefono: `${TEL}${String(i + 1).padStart(4, '0')}`, notas: `${MARCA} Cliente de prueba` })))
      .select('id, nombre');
    if (e1) throw new Error(e1.message);

    // ---------------------------------------------------------------- Citas
    const barbero = await barberoPrincipal(sb);
    const { data: servicios } = await sb.from('servicios').select('id, nombre, precio, duracion_min').eq('activo', true).order('orden');
    let citasN = 0;
    if (barbero && servicios?.length) {
      const domingo = sumarDias(lunes, 6);
      const hasta = sumarDias(domingo > sumarDias(hoy, 3) ? domingo : sumarDias(hoy, 3), 1);
      const d = await datosAgenda(sb, barbero.id, inicioDelDia(lunes, zona), inicioDelDia(hasta, zona));
      const abiertos: string[] = [];
      for (let x = sumarDias(hoy, 1); x < hasta; x = sumarDias(x, 1)) if (d.horario.get(diaSemana(x))) abiertos.push(x);
      const lleno = abiertos[0]; // el próximo día abierto: lleno (para probar la lista de espera)
      const casi = abiertos[1]; // el siguiente: casi lleno
      const filas: Record<string, unknown>[] = [];
      const cobros: { i: number; metodo: string; propina: number }[] = [];
      let k = 0;
      const nueva = (dia: string, hhmm: string, estado: string, srv?: (typeof servicios)[number]) => {
        const s = srv ?? elige(servicios);
        const inicio = a(dia, hhmm, zona);
        const fin = new Date(inicio.getTime() + s.duracion_min * 60e3);
        const cl = clientes![k++ % clientes!.length];
        filas.push({
          sucursal_id: barbero.sucursal_id, barbero_id: barbero.id, servicio_id: s.id, cliente_id: cl.id, inicio: inicio.toISOString(), fin: fin.toISOString(),
          precio: s.precio, estado, origen: r() < 0.6 ? 'web' : 'panel', notas: `${MARCA} Cita de prueba`,
        });
        if (estado === 'completada') cobros.push({ i: filas.length - 1, metodo: elige(METODOS), propina: r() < 0.3 ? elige([20, 30, 50]) : 0 });
      };
      // Días pasados de la semana (y lo que ya pasó de hoy): atendidas, alguna falta.
      for (let x = lunes; x <= hoy; x = sumarDias(x, 1)) {
        const turnos = d.turnosDe(x);
        for (const t of turnos) {
          const inicio = a(x, t, zona);
          if (inicio.getTime() > Date.now() - 60 * 60e3) continue;
          const p = r();
          if (p < 0.65) nueva(x, t, 'completada');
          else if (p < 0.72) nueva(x, t, 'no_asistio');
        }
      }
      // Lo que queda de hoy y los días que vienen: lleno, casi lleno y algunas sueltas.
      // Se van sumando a lo ocupado para que ninguna se encime (el servicio se elige según el hueco).
      const ocupados = [...d.ocupados];
      const futuras = (dia: string, parte: number, libresA: number[] = []) => {
        for (const [i, t] of d.turnosDe(dia).entries()) {
          if (libresA.includes(i) || (parte < 1 && r() >= parte)) continue;
          const iso = a(dia, t, zona).toISOString();
          const orden = [...servicios].sort(() => r() - 0.5);
          for (const s of orden) {
            const libres = horariosLibres({ dia, zona, horario: d.horario.get(diaSemana(dia)), descansos: d.descansos, ocupados, duracion: s.duracion_min, turnos: [t] });
            if (!libres.includes(iso)) continue;
            nueva(dia, t, r() < 0.7 ? 'confirmada' : 'pendiente', s);
            ocupados.push({ inicio: iso, fin: new Date(Date.parse(iso) + s.duracion_min * 60e3).toISOString() });
            break;
          }
        }
      };
      futuras(hoy, 0.6);
      if (lleno) futuras(lleno, 1);
      if (casi) futuras(casi, 1, [2, 6]); // dos huecos libres
      for (const x of abiertos.slice(2)) futuras(x, 0.35);

      // Todas de un jalón (el Worker tiene límite de consultas por petición).
      const { data: creadas, error: e2 } = await sb.from('citas').insert(filas).select('id');
      if (e2) throw new Error(`Citas: ${e2.message}`);
      const ids = (creadas ?? []).map((x) => x.id as string);
      citasN = ids.length;
      const filasCobro = cobros.filter((x) => ids[x.i]).map((x) => ({
        cita_id: ids[x.i], servicio_id: filas[x.i].servicio_id, concepto: `${MARCA} Corte`, monto: filas[x.i].precio, propina: x.propina, metodo: x.metodo,
        fecha: filas[x.i].fin, registrado_por: barbero.id,
      }));
      if (filasCobro.length) await sb.from('cobros').insert(filasCobro);
      // Unas calificaciones para que se vean reseñas.
      const calif = cobros.filter((x) => ids[x.i]).slice(0, 6).map((x, i) => ({ cita_id: ids[x.i], calificacion: i === 3 ? 4 : 5, comentario: ['Excelente corte, muy puntual', '', 'Siempre quedo bien', '', 'Buen ambiente', ''][i] }));
      if (calif.length) await sb.from('encuestas').insert(calif).then(() => undefined, () => undefined);
    }

    // ---------------------------------------------------------------- Ventas de perfume
    const [{ data: perfumes }, { data: tabla }] = await Promise.all([
      sb.from('perfumes').select('id, nombre, precio_base').eq('activo', true).limit(300),
      sb.from('tabla_precios').select('precio_base, ml, precio'),
    ]);
    const precios: { perfume_id: string; nombre: string; ml: number; precio: number }[] = [];
    for (const p of perfumes ?? []) {
      const tamanos = (tabla ?? []).filter((x) => Number(x.precio_base) === Number(p.precio_base));
      for (const t of tamanos) precios.push({ perfume_id: p.id, nombre: p.nombre, ml: t.ml, precio: Number(t.precio) });
    }
    const { data: vendedores } = await sb.from('perfiles').select('id, nombre, punto_venta').eq('activo', true).in('rol', ['vendedor', 'admin']);
    const gente = vendedores?.length ? vendedores : [{ id: yo.id, nombre: yo.nombre, punto_venta: 'Sucursal' }];
    let ventasN = 0;
    if (precios.length) {
      let n = 0;
      const ventas: Record<string, unknown>[] = [];
      const renglones = new Map<string, typeof precios>();
      for (let x = lunes; x <= hoy; x = sumarDias(x, 1)) {
        const cuantas = 3 + Math.floor(r() * 5);
        for (let j = 0; j < cuantas; j++) {
          const fecha = a(x, `${11 + Math.floor(r() * 8)}:${String(Math.floor(r() * 60)).padStart(2, '0')}`, zona);
          if (fecha.getTime() > Date.now()) continue;
          const items = Array.from({ length: r() < 0.3 ? 2 : 1 }, () => elige(precios));
          const total = items.reduce((s, it) => s + Number(it.precio), 0);
          const v = elige(gente);
          const metodo = elige(METODOS);
          const folio = `DEMO-${x.replaceAll('-', '').slice(2)}-${String(++n).padStart(3, '0')}`;
          ventas.push({
            folio, vendedor_id: v.id, vendedor_nombre: v.nombre, punto_venta: v.punto_venta || 'Sucursal',
            fecha: fecha.toISOString(), productos: total, total, metodo, ...(metodo === 'Efectivo' ? { recibido: Math.ceil(total / 100) * 100, cambio: Math.ceil(total / 100) * 100 - total } : { recibido: null, cambio: null }),
            notas: MARCA, origen: 'panel',
          });
          renglones.set(folio, items);
        }
      }
      if (ventas.length) {
        const { data: hechas, error: e3 } = await sb.from('ventas').insert(ventas).select('id, folio');
        if (e3) throw new Error(`Ventas: ${e3.message}`);
        ventasN = hechas?.length ?? 0;
        const items = (hechas ?? []).flatMap((h) => (renglones.get(h.folio) ?? []).map((it) => ({
          venta_id: h.id, perfume_id: it.perfume_id, nombre: it.nombre, ml: it.ml, cantidad: 1, precio_unitario: it.precio, importe: it.precio,
        })));
        if (items.length) {
          const { error: e4 } = await sb.from('venta_items').insert(items);
          if (e4) throw new Error(`Renglones: ${e4.message}`);
        }
      }
    }

    // ---------------------------------------------------------------- Gastos
    const { data: cats } = await sb.from('categorias').select('id, nombre');
    const cat = (n: string) => cats?.find((x) => x.nombre === n)?.id ?? null;
    await sb.from('gastos').insert([
      { fecha: lunes, concepto: `${MARCA} Perfume a granel`, monto: 1850, metodo: 'Transferencia', negocio: 'perfumeria', categoria_id: cat('Perfume a granel'), registrado_por: yo.id },
      { fecha: sumarDias(lunes, 1) <= hoy ? sumarDias(lunes, 1) : lunes, concepto: `${MARCA} Navajas y talco`, monto: 320, metodo: 'Efectivo', negocio: 'barberia', categoria_id: cat('Productos de barbería'), registrado_por: yo.id },
      { fecha: hoy, concepto: `${MARCA} Envases 60 ml`, monto: 450, metodo: 'Efectivo', negocio: 'perfumeria', categoria_id: cat('Envases y etiquetas'), registrado_por: yo.id },
    ]);

    const total = await contar(sb);
    await anotar(sb, yo, 'demo.cargar', total);
    return c.json({ ok: true, ...total, citasCreadas: citasN, ventasCreadas: ventasN });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});
