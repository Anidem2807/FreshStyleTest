#!/usr/bin/env node
// Convierte el historial de la hoja "SNOOP PUNTO DE VENTA" a SQL para Supabase.
//
// 1. En Google Sheets: Archivo > Descargar > CSV, de las pestañas "Ventas" y "Detalle".
// 2. Guárdalas como importar/Ventas.csv e importar/Detalle.csv (la carpeta no se sube al repo).
// 3. node scripts/importar-sheets.mjs  → escribe importar/historial.sql y muestra un resumen.
// 4. Revisa el resumen y pega importar/historial.sql en el editor SQL de Supabase.
//
// Es seguro repetirlo: cada venta entra por su folio y "on conflict do nothing" evita duplicados.
// No mueve inventario (solo se descuentan ml de perfumes con compras registradas).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VENDEDORES = { snoop: 'Snoop', barber: 'Snoop', cheke: 'Cheke', cheje: 'Cheke', choko: 'Choko' };
const PUNTOS = { sucursal: 'Sucursal', tianguis: 'Tianguis', otro: 'Otro', evento: 'Evento' };
const METODOS = ['Efectivo', 'Tarjeta', 'Transferencia'];
const SUCURSAL = '00000000-0000-4000-8000-000000000001';
const FOLIO = /^FS\d{6}-[A-Z0-9]+-\d+$/;

/** CSV con comillas (RFC 4180) → objetos con la primera fila como encabezado. */
export function leerCsv(texto) {
  const filas = [];
  let fila = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  const [cab, ...resto] = filas;
  return resto
    .filter((f) => f.some((x) => x.trim()))
    .map((f) => Object.fromEntries(cab.map((k, i) => [k.trim(), (f[i] ?? '').trim()])));
}

/** "$1.234,50" · "$160,00" · "160" · "$160.00" → número. */
export function dinero(t) {
  const s = String(t ?? '').replace(/[$\s]/g, '');
  if (!s) return 0;
  const n = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  return Number(n) || 0;
}

export const vendedor = (n = '') => VENDEDORES[n.trim().toLowerCase()] ?? (n.trim() || 'Sin nombre');
export const punto = (p = '') => PUNTOS[p.trim().toLowerCase()] ?? (p.trim() || 'Sucursal');

/** "Bharara King 35 ml (rellenado)" → { ml: 35, rellenado: true } */
export function presentacion(producto, mlCol = '', rellCol = '') {
  const m = /(\d+)\s*ml\b/i.exec(producto);
  const ml = Math.round(Number(mlCol)) || (m ? Number(m[1]) : null);
  const rellenado = /^s[ií]/i.test(rellCol) || /\(rellenado\)/i.test(producto);
  return { ml, rellenado };
}

const q = (s) => (s === null || s === undefined ? 'null' : `'${String(s).replace(/'/g, "''")}'`);

export function convertir(ventasCsv, detalleCsv) {
  const avisos = [];
  const ventas = new Map();
  for (const v of ventasCsv) if (FOLIO.test(v.Folio ?? '')) ventas.set(v.Folio, v); // descarta "26 al 01 nov" y filas vacías
  const items = new Map();
  for (const d of detalleCsv) {
    if (!FOLIO.test(d.Folio ?? '')) continue;
    if (!items.has(d.Folio)) items.set(d.Folio, []);
    items.get(d.Folio).push(d);
  }
  // Las primeras ventas solo están en Detalle.
  for (const [folio, ds] of items)
    if (!ventas.has(folio)) ventas.set(folio, { Folio: folio, Fecha: ds[0].Fecha, Vendedor: ds[0].Vendedor, 'Punto de venta': ds[0]['Punto de venta'], Estado: ds[0].Estado });

  const sql = ['-- Historial importado de Google Sheets. Generado por scripts/importar-sheets.mjs', 'begin;'];
  let total = 0;
  let importadas = 0;
  const porVendedor = {};
  for (const [folio, v] of [...ventas].sort(([a], [b]) => a.localeCompare(b))) {
    const ds = items.get(folio) ?? [];
    if (!ds.length) { avisos.push(`${folio}: sin productos en Detalle, se omite`); continue; }
    const lineas = ds.map((d) => {
      const id = d['ID producto'] ?? '';
      const libre = !id || /^\d+$/.test(id); // "1" = artículo libre
      const { ml, rellenado } = presentacion(d.Producto, d['Presentación (ml)'], d['Envase rellenado']);
      const cantidad = Math.max(1, Math.round(Number(d.Cantidad)) || 1);
      const precio = dinero(d['Precio unitario']);
      // En la hoja el precio ya trae aplicado el descuento de relleno: se guarda tal cual.
      return { perfume_id: libre ? null : id, nombre: d.Producto, ml: libre ? null : ml, rellenado: !libre && rellenado, cantidad, precio, importe: dinero(d.Importe) || precio * cantidad };
    });
    const productos = lineas.reduce((s, l) => s + l.importe, 0);
    const descuento = dinero(v.Descuento);
    const totalVenta = v.Total ? dinero(v.Total) : productos - descuento;
    if (Math.abs(productos - descuento - totalVenta) > 0.01)
      avisos.push(`${folio}: productos ${productos} − descuento ${descuento} ≠ total ${totalVenta} (se respeta el total de la hoja)`);
    const metodo = METODOS.find((m) => m.toLowerCase() === (v['Método de pago'] ?? '').toLowerCase()) ?? 'Efectivo';
    const recibido = /^\$?\d/.test(v.Recibido ?? '') ? dinero(v.Recibido) : null; // "S" significa "sí recibió", no es monto
    const cambio = v.Cambio ? dinero(v.Cambio) : null;
    // Acepta "9:05", "12:14:00" y fechas "2026-10-26 00:00:00" (CSV de Sheets o de Excel).
    const h = /^(\d{1,2}):(\d{2})/.exec(v.Hora ?? '');
    const hora = h ? `${h[1].padStart(2, '0')}:${h[2]}` : '12:00';
    const fecha = `${(v.Fecha || ds[0].Fecha).slice(0, 10)}T${hora}:00-06:00`;
    const quien = vendedor(v.Vendedor || ds[0].Vendedor);
    const estado = /cancel/i.test(v.Estado ?? '') ? 'cancelada' : 'pagada';
    importadas++;
    if (estado === 'pagada') {
      total += totalVenta;
      porVendedor[quien] = (porVendedor[quien] ?? 0) + totalVenta;
    }
    sql.push(
      `with v as (insert into ventas (folio, sucursal_id, vendedor_id, vendedor_nombre, punto_venta, fecha, productos, rellenos, descuento, total, metodo, recibido, cambio, notas, estado, dispositivo, origen)`,
      `  values (${q(folio)}, '${SUCURSAL}', (select id from perfiles where lower(nombre) = lower(${q(quien)}) limit 1), ${q(quien)}, ${q(punto(v['Punto de venta'] || ds[0]['Punto de venta']))}, ${q(fecha)}, ${productos}, 0, ${descuento}, ${totalVenta}, ${q(metodo)}, ${recibido ?? 'null'}, ${cambio ?? 'null'}, ${q(v.Notas ?? '')}, ${q(estado)}, ${q(v.Dispositivo || folio.split('-')[1])}, 'sheets')`,
      `  on conflict (folio) do nothing returning id)`,
      `insert into venta_items (venta_id, perfume_id, nombre, ml, rellenado, cantidad, precio_unitario, descuento_relleno, importe)`,
      `select v.id, x.* from v, (values`,
      lineas
        .map((l) => `  ((select id from perfumes where id = ${q(l.perfume_id)}), ${q(l.nombre)}, ${l.ml ?? 'null::int'}, ${l.rellenado}, ${l.cantidad}, ${l.precio}::numeric, 0::numeric, ${l.importe}::numeric)`)
        .join(',\n'),
      `) as x (perfume_id, nombre, ml, rellenado, cantidad, precio_unitario, descuento_relleno, importe);`,
    );
  }
  sql.push('commit;', '');
  return { sql: sql.join('\n'), ventas: importadas, total, porVendedor, avisos };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'importar';
  const ruta = (n) => `${dir}/${n}`;
  for (const n of ['Ventas.csv', 'Detalle.csv'])
    if (!existsSync(ruta(n))) {
      console.error(`Falta ${ruta(n)}. Descarga esa pestaña de la hoja como CSV.`);
      process.exit(1);
    }
  const r = convertir(leerCsv(readFileSync(ruta('Ventas.csv'), 'utf8')), leerCsv(readFileSync(ruta('Detalle.csv'), 'utf8')));
  writeFileSync(ruta('historial.sql'), r.sql);
  console.log(`Ventas: ${r.ventas} · Total pagado: $${r.total.toFixed(2)}`);
  for (const [k, n] of Object.entries(r.porVendedor)) console.log(`  ${k}: $${n.toFixed(2)}`);
  for (const a of r.avisos) console.log(`  ⚠ ${a}`);
  console.log(`Listo: ${ruta('historial.sql')}`);
}
