import { Hono } from 'hono';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppEnv } from '../env';
import { requiere } from '../lib/auth';
import { anotar } from '../lib/bitacora';
import { supabaseAdmin } from '../lib/supabase';
import { fallo } from '../lib/fallo';
import { diaEn, inicioDelDia } from '../../shared/fechas';
import { aCsv, mesSiguiente } from '../../shared/csv';

// Finanzas del dueño (ingresos de perfumería y barbería, gastos, balance y exportación a Sheets/Excel)
// y supervisión del equipo (ventas por vendedor, cancelaciones, ajustes de inventario y bitácora).
export const finanzas = new Hono<AppEnv>();
const admin = requiere('admin');
const MES = /^\d{4}-\d{2}$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const METODOS = ['Efectivo', 'Tarjeta', 'Transferencia'];
const NEGOCIOS = ['perfumeria', 'barberia', 'general'];
export const CATEGORIAS_GASTO = ['Perfume a granel', 'Envases y etiquetas', 'Renta', 'Luz y agua', 'Productos de barbería', 'Publicidad', 'Sueldos', 'Otro'];

/** PostgREST regresa máximo 1000 filas por consulta: pide por páginas hasta traer todo. */
async function todo<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const filas: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await consulta(i, i + 999);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if (!data || data.length < 1000 || filas.length >= 50000) return filas;
  }
}

function rango(env: { ZONA_HORARIA: string }, desdeDia: string, hastaDia: string) {
  const fin = new Date(Date.parse(`${hastaDia}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
  return { desde: inicioDelDia(desdeDia, env.ZONA_HORARIA), hasta: inicioDelDia(fin, env.ZONA_HORARIA), finDia: fin };
}

interface Venta { folio: string; fecha: string; vendedor_nombre: string; punto_venta: string; productos: number; rellenos: number; descuento: number; total: number; metodo: string; estado: string; origen: string; notas: string }
interface Cita { id: string; inicio: string; estado: string; precio: number; origen: string; servicios: { nombre: string }; clientes: { nombre: string }; barbero: { nombre: string } | null }
interface Gasto { id: string; fecha: string; concepto: string; monto: number; metodo: string; negocio: string; categorias: { nombre: string } | null; perfiles: { nombre: string } | null }

async function datos(sb: SupabaseClient, env: { ZONA_HORARIA: string }, desdeDia: string, hastaDia: string) {
  const r = rango(env, desdeDia, hastaDia);
  const [ventas, citas, gastos, cobros] = await Promise.all([
    todo<Venta>((a, z) => sb.from('ventas').select('folio, fecha, vendedor_nombre, punto_venta, productos, rellenos, descuento, total, metodo, estado, origen, notas').gte('fecha', r.desde).lt('fecha', r.hasta).order('fecha').range(a, z)),
    todo<Cita>((a, z) => sb.from('citas').select('id, inicio, estado, precio, origen, servicios(nombre), clientes(nombre), barbero:perfiles!citas_barbero_id_fkey(nombre)').eq('estado', 'completada').gte('inicio', r.desde).lt('inicio', r.hasta).order('inicio').range(a, z) as never),
    todo<Gasto>((a, z) => sb.from('gastos').select('id, fecha, concepto, monto, metodo, negocio, categorias(nombre), perfiles:registrado_por(nombre)').gte('fecha', desdeDia).lt('fecha', r.finDia).order('fecha').range(a, z) as never),
    todo<Cobro>((a, z) => sb.from('cobros').select('cita_id, monto, propina, fecha, metodo').gte('fecha', r.desde).lt('fecha', r.hasta).range(a, z)),
  ]);
  // Citas atendidas sin cobro registrado (de antes, o si falló el registro): cuentan a precio completo en efectivo.
  const conCobro = new Set(cobros.map((x) => x.cita_id).filter(Boolean));
  const sinCobro = citas.filter((x) => !conCobro.has(x.id));
  return { ventas, citas, gastos, cobros, sinCobro };
}

interface Cobro { cita_id: string | null; monto: number; propina: number; fecha: string; metodo: string }

const suma = (l: number[]) => Math.round(l.reduce((s, n) => s + Number(n), 0) * 100) / 100;

function resumir(d: Awaited<ReturnType<typeof datos>>) {
  const pagadas = d.ventas.filter((v) => v.estado === 'pagada');
  const perfumeria = suma(pagadas.map((v) => v.total));
  const barberia = suma(d.sinCobro.map((c) => c.precio)) + suma(d.cobros.map((c) => Number(c.monto) + Number(c.propina)));
  const barberiaPorMetodo: Record<string, number> = {};
  for (const x of d.cobros) barberiaPorMetodo[x.metodo] = suma([barberiaPorMetodo[x.metodo] ?? 0, Number(x.monto) + Number(x.propina)]);
  if (d.sinCobro.length) barberiaPorMetodo.Efectivo = suma([barberiaPorMetodo.Efectivo ?? 0, ...d.sinCobro.map((c) => c.precio)]);
  const gastos = suma(d.gastos.map((g) => g.monto));
  const porMetodo = Object.fromEntries(METODOS.map((m) => [m, suma(pagadas.filter((v) => v.metodo === m).map((v) => v.total))]));
  const porNegocio = Object.fromEntries(NEGOCIOS.map((n) => [n, suma(d.gastos.filter((g) => g.negocio === n).map((g) => g.monto))]));
  // Por barbero: cortes atendidos, lo cobrado (servicio + anticipo) y propinas. Sin comisiones: el reparto es aparte.
  const barberoDe = new Map(d.citas.map((x) => [x.id, x.barbero?.nombre ?? 'Sin barbero']));
  const por = new Map<string, { nombre: string; cortes: number; cobrado: number; propinas: number }>();
  const de = (n: string) => por.get(n) ?? por.set(n, { nombre: n, cortes: 0, cobrado: 0, propinas: 0 }).get(n)!;
  for (const x of d.citas) de(barberoDe.get(x.id)!).cortes++;
  for (const x of d.sinCobro) de(barberoDe.get(x.id)!).cobrado += Number(x.precio);
  for (const x of d.cobros) {
    const b = de((x.cita_id && barberoDe.get(x.cita_id)) || 'Sin barbero');
    b.cobrado += Number(x.monto);
    b.propinas += Number(x.propina);
  }
  const porBarbero = [...por.values()].map((b) => ({ ...b, cobrado: suma([b.cobrado]), propinas: suma([b.propinas]) })).sort((a, z) => z.cobrado + z.propinas - (a.cobrado + a.propinas));
  return {
    porBarbero,
    perfumeria, barberia, ingresos: perfumeria + barberia, gastos, balance: Math.round((perfumeria + barberia - gastos) * 100) / 100,
    ventas: pagadas.length, cortes: d.citas.length, canceladas: d.ventas.length - pagadas.length, porMetodo, gastosPorNegocio: porNegocio,
    barberiaPorMetodo, propinas: suma(d.cobros.map((c) => c.propina)),
  };
}

// Resumen de un mes con sus gastos, y la tendencia de los 6 meses anteriores.
finanzas.get('/finanzas', admin, async (c) => {
  // Por mes (?mes=YYYY-MM) o por rango libre (?desde=YYYY-MM-DD&hasta=YYYY-MM-DD).
  const desde = c.req.query('desde');
  const hasta = c.req.query('hasta');
  const porRango = !!(desde || hasta);
  if (porRango && (!DIA.test(desde ?? '') || !DIA.test(hasta ?? '') || desde! > hasta!)) return c.json({ error: 'Rango de fechas inválido' }, 400);
  if (porRango && (Date.parse(hasta!) - Date.parse(desde!)) / 864e5 > 731) return c.json({ error: 'El rango no puede pasar de 2 años' }, 400);
  const mes = porRango ? hasta!.slice(0, 7) : c.req.query('mes') || diaEn(new Date(), c.env.ZONA_HORARIA).slice(0, 7);
  if (!MES.test(mes)) return c.json({ error: 'Mes inválido' }, 400);
  const sb = supabaseAdmin(c.env);
  const meses = [mes];
  for (let i = 0; i < 5; i++) meses.unshift(mesAnterior(meses[0]));
  try {
    const inicio = porRango && desde! < `${meses[0]}-01` ? desde! : `${meses[0]}-01`;
    const todos = await datos(sb, c.env, inicio, porRango ? (hasta! > ultimoDia(mes) ? hasta! : ultimoDia(mes)) : ultimoDia(mes));
    const delMes = (iso: string) => diaEn(new Date(iso), c.env.ZONA_HORARIA).slice(0, 7);
    const tendencia = meses.map((m) => {
      const r = resumir({
        ventas: todos.ventas.filter((v) => delMes(v.fecha) === m),
        citas: todos.citas.filter((x) => delMes(x.inicio) === m),
        gastos: todos.gastos.filter((g) => g.fecha.slice(0, 7) === m),
        cobros: todos.cobros.filter((x) => delMes(x.fecha) === m),
        sinCobro: todos.sinCobro.filter((x) => delMes(x.inicio) === m),
      });
      return { mes: m, perfumeria: r.perfumeria, barberia: r.barberia, gastos: r.gastos, balance: r.balance };
    });
    const delDia = (iso: string) => diaEn(new Date(iso), c.env.ZONA_HORARIA);
    const dentro = porRango ? (d: string) => d >= desde! && d <= hasta! : (d: string) => d.slice(0, 7) === mes;
    const actual = {
      ventas: todos.ventas.filter((v) => dentro(delDia(v.fecha))),
      citas: todos.citas.filter((x) => dentro(delDia(x.inicio))),
      gastos: todos.gastos.filter((g) => dentro(g.fecha.slice(0, 10))),
      cobros: todos.cobros.filter((x) => dentro(delDia(x.fecha))),
      sinCobro: todos.sinCobro.filter((x) => dentro(delDia(x.inicio))),
    };
    return c.json({
      mes, desde: porRango ? desde : `${mes}-01`, hasta: porRango ? hasta : ultimoDia(mes), resumen: resumir(actual), tendencia, categorias: CATEGORIAS_GASTO,
      gastos: actual.gastos.reverse().map((g) => ({ id: g.id, fecha: g.fecha, concepto: g.concepto, monto: Number(g.monto), metodo: g.metodo, negocio: g.negocio, categoria: g.categorias?.nombre ?? null, registro: g.perfiles?.nombre ?? null })),
    });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});

// Lo que entró hoy en la barbería, para el inicio. Mismas reglas que /finanzas, sin cargar los 6 meses.
finanzas.get('/finanzas/hoy', admin, async (c) => {
  const dia = diaEn(new Date(), c.env.ZONA_HORARIA);
  try {
    const r = resumir(await datos(supabaseAdmin(c.env), c.env, dia, dia));
    return c.json({ dia, barberia: r.barberia, cortes: r.cortes, propinas: r.propinas });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});

const mesAnterior = (m: string) => { const [a, n] = m.split('-').map(Number); return n === 1 ? `${a - 1}-12` : `${a}-${String(n - 1).padStart(2, '0')}`; };
const ultimoDia = (m: string) => new Date(Date.parse(`${mesSiguiente(m)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

finanzas.post('/finanzas/gastos', admin, async (c) => {
  const b = await c.req.json<{ fecha?: string; concepto?: string; monto?: number; metodo?: string; negocio?: string; categoria?: string }>().catch(() => ({}) as Record<string, never>);
  const monto = Number(b.monto);
  const concepto = String(b.concepto ?? '').trim().slice(0, 120);
  const fecha = b.fecha || diaEn(new Date(), c.env.ZONA_HORARIA);
  if (!(monto > 0 && monto < 1e7)) return c.json({ error: 'Escribe el monto' }, 400);
  if (concepto.length < 2) return c.json({ error: 'Escribe en qué se gastó' }, 400);
  if (!DIA.test(fecha)) return c.json({ error: 'Fecha inválida' }, 400);
  const metodo = METODOS.includes(String(b.metodo)) ? b.metodo : 'Efectivo';
  const negocio = NEGOCIOS.includes(String(b.negocio)) ? b.negocio : 'general';
  const sb = supabaseAdmin(c.env);
  let categoria_id: string | null = null;
  const nombreCat = String(b.categoria ?? '').trim().slice(0, 60);
  if (nombreCat) {
    const { data } = await sb.from('categorias').upsert({ nombre: nombreCat, tipo: 'gasto' }, { onConflict: 'nombre,tipo' }).select('id').single();
    categoria_id = data?.id ?? null;
  }
  const yo = c.get('perfil');
  const { data, error } = await sb.from('gastos').insert({ fecha, concepto, monto, metodo, negocio, categoria_id, registrado_por: yo.id, sucursal_id: yo.sucursal_id }).select('id').single();
  if (error) return fallo(c, error);
  await anotar(sb, yo, 'gasto.agregar', { concepto, monto, negocio, fecha });
  return c.json(data, 201);
});

finanzas.delete('/finanzas/gastos/:id', admin, async (c) => {
  const sb = supabaseAdmin(c.env);
  const { data, error } = await sb.from('gastos').delete().eq('id', c.req.param('id')).select('concepto, monto, fecha').maybeSingle();
  if (error) return fallo(c, error);
  if (data) await anotar(sb, c.get('perfil'), 'gasto.borrar', { ...data, monto: Number(data.monto) });
  return c.json({ ok: true });
});

// Exportación CSV (abre directo en Google Sheets o Excel). tipo: ventas | productos | cortes | gastos | resumen
finanzas.get('/finanzas/exportar', admin, async (c) => {
  const tipo = c.req.query('tipo') ?? 'ventas';
  const desde = c.req.query('desde') ?? '';
  const hasta = c.req.query('hasta') ?? '';
  if (!DIA.test(desde) || !DIA.test(hasta) || hasta < desde) return c.json({ error: 'Elige el rango de fechas' }, 400);
  const sb = supabaseAdmin(c.env);
  const fecha = (iso: string) => diaEn(new Date(iso), c.env.ZONA_HORARIA);
  const hora = (iso: string) => new Intl.DateTimeFormat('es-MX', { timeZone: c.env.ZONA_HORARIA, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  let filas: (string | number | null)[][];
  try {
    if (tipo === 'productos') {
      const r = rango(c.env, desde, hasta);
      const items = await todo<{ nombre: string; ml: number | null; rellenado: boolean; cantidad: number; precio_unitario: number; descuento_relleno: number; importe: number; ventas: { folio: string; fecha: string; vendedor_nombre: string; estado: string; metodo: string } }>((a, z) =>
        sb.from('venta_items').select('nombre, ml, rellenado, cantidad, precio_unitario, descuento_relleno, importe, ventas!inner(folio, fecha, vendedor_nombre, estado, metodo)')
          .gte('ventas.fecha', r.desde).lt('ventas.fecha', r.hasta).order('id').range(a, z) as never);
      filas = [['Fecha', 'Hora', 'Folio', 'Vendedor', 'Producto', 'ml', 'Relleno', 'Cantidad', 'Precio unitario', 'Descuento relleno', 'Importe', 'Método', 'Estado'],
        ...items.map((i) => [fecha(i.ventas.fecha), hora(i.ventas.fecha), i.ventas.folio, i.ventas.vendedor_nombre, i.nombre, i.ml, i.rellenado ? 'Sí' : 'No', i.cantidad, Number(i.precio_unitario), Number(i.descuento_relleno), Number(i.importe), i.ventas.metodo, i.ventas.estado])];
    } else {
      const d = await datos(sb, c.env, desde, hasta);
      if (tipo === 'ventas') {
        filas = [['Fecha', 'Hora', 'Folio', 'Vendedor', 'Punto de venta', 'Productos', 'Rellenos', 'Descuento', 'Total', 'Método', 'Estado', 'Origen', 'Notas'],
          ...d.ventas.map((v) => [fecha(v.fecha), hora(v.fecha), v.folio, v.vendedor_nombre, v.punto_venta, Number(v.productos), Number(v.rellenos), Number(v.descuento), Number(v.total), v.metodo, v.estado, v.origen, v.notas])];
      } else if (tipo === 'cortes') {
        const deCita = (id: string) => d.cobros.filter((k) => k.cita_id === id);
        filas = [['Fecha', 'Hora', 'Barbero', 'Cliente', 'Servicio', 'Precio', 'Anticipo (Mercado Pago)', 'Cobrado en barbería', 'Método', 'Propina', 'Origen'], ...d.citas.map((x) => {
          const ks = deCita(x.id);
          const ant = ks.find((k) => k.metodo === 'Mercado Pago');
          const resto = ks.find((k) => k.metodo !== 'Mercado Pago');
          return [fecha(x.inicio), hora(x.inicio), x.barbero?.nombre ?? '', x.clientes.nombre, x.servicios.nombre, Number(x.precio), Number(ant?.monto ?? 0),
            ks.length ? Number(resto?.monto ?? 0) : Number(x.precio), ks.length ? (resto?.metodo ?? '') : 'Efectivo', Number(resto?.propina ?? 0), x.origen === 'web' ? 'En línea' : 'Panel'];
        })];
      } else if (tipo === 'gastos') {
        filas = [['Fecha', 'Concepto', 'Categoría', 'Negocio', 'Método', 'Monto', 'Registró'], ...d.gastos.map((g) => [g.fecha, g.concepto, g.categorias?.nombre ?? '', g.negocio, g.metodo, Number(g.monto), g.perfiles?.nombre ?? ''])];
      } else if (tipo === 'resumen') {
        const dias = new Map<string, { p: number; b: number; g: number }>();
        const de = (k: string) => dias.get(k) ?? dias.set(k, { p: 0, b: 0, g: 0 }).get(k)!;
        for (const v of d.ventas) if (v.estado === 'pagada') de(fecha(v.fecha)).p += Number(v.total);
        for (const x of d.sinCobro) de(fecha(x.inicio)).b += Number(x.precio);
        for (const x of d.cobros) de(fecha(x.fecha)).b += Number(x.monto) + Number(x.propina);
        for (const g of d.gastos) de(g.fecha).g += Number(g.monto);
        filas = [['Fecha', 'Perfumería', 'Barbería', 'Gastos', 'Balance'],
          ...[...dias.entries()].sort(([a], [z]) => a.localeCompare(z)).map(([k, x]) => [k, x.p, x.b, x.g, Math.round((x.p + x.b - x.g) * 100) / 100])];
      } else return c.json({ error: 'Tipo de exportación inválido' }, 400);
    }
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
  await anotar(sb, c.get('perfil'), 'finanzas.exportar', { tipo, desde, hasta, filas: filas.length - 1 });
  return new Response(aCsv(filas), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="somosstyle-${tipo}-${desde}_a_${hasta}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
});

// ---------------------------------------------------------------- Supervisión

finanzas.get('/supervision', admin, async (c) => {
  const desde = c.req.query('desde') ?? diaEn(new Date(), c.env.ZONA_HORARIA);
  const hasta = c.req.query('hasta') ?? desde;
  if (!DIA.test(desde) || !DIA.test(hasta) || hasta < desde) return c.json({ error: 'Fechas inválidas' }, 400);
  const r = rango(c.env, desde, hasta);
  const sb = supabaseAdmin(c.env);
  try {
    const [ventas, conteos, bitacora] = await Promise.all([
      todo<{ folio: string; fecha: string; vendedor_nombre: string; total: number; estado: string; cancelada_en: string | null; metodo: string }>((a, z) =>
        sb.from('ventas').select('folio, fecha, vendedor_nombre, total, estado, cancelada_en, metodo').gte('fecha', r.desde).lt('fecha', r.hasta).order('fecha', { ascending: false }).range(a, z)),
      sb.from('conteos_inventario').select('perfume_id, esperado_ml, contado_ml, diferencia_ml, motivo, usuario_nombre, creado, perfumes(codigo, nombre)').gte('creado', r.desde).lt('creado', r.hasta).order('creado', { ascending: false }).limit(200),
      sb.from('bitacora').select('id, usuario_nombre, accion, detalle, creado').gte('creado', r.desde).lt('creado', r.hasta).order('creado', { ascending: false }).limit(200),
    ]);
    if (conteos.error || bitacora.error) throw new Error((conteos.error || bitacora.error)!.message);
    const vendedores = new Map<string, { nombre: string; ventas: number; total: number; canceladas: number; totalCancelado: number; efectivo: number }>();
    for (const v of ventas) {
      const x = vendedores.get(v.vendedor_nombre) ?? { nombre: v.vendedor_nombre, ventas: 0, total: 0, canceladas: 0, totalCancelado: 0, efectivo: 0 };
      if (v.estado === 'pagada') { x.ventas++; x.total += Number(v.total); if (v.metodo === 'Efectivo') x.efectivo += Number(v.total); }
      else { x.canceladas++; x.totalCancelado += Number(v.total); }
      vendedores.set(v.vendedor_nombre, x);
    }
    return c.json({
      vendedores: [...vendedores.values()].sort((a, z) => z.total - a.total),
      canceladas: ventas.filter((v) => v.estado === 'cancelada').map((v) => ({ folio: v.folio, fecha: v.fecha, vendedor: v.vendedor_nombre, total: Number(v.total), cancelada_en: v.cancelada_en })),
      conteos: conteos.data,
      bitacora: bitacora.data,
    });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});
