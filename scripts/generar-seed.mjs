// Genera supabase/seed.sql: sucursal, presentaciones, tabla de precios, los 149 perfumes con su código,
// servicios de Renew Style (tomados de Weibook), paquete corte + perfume y categorías de finanzas.
// Uso: npm run seed
import { readFileSync, writeFileSync } from 'node:fs';

const perfumes = JSON.parse(readFileSync(new URL('../supabase/datos/perfumes-freshstyle.json', import.meta.url)));

const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const arr = (a) => `array[${a.map(q).join(', ')}]::text[]`;

const SUCURSAL = '00000000-0000-4000-8000-000000000001';
const SERVICIO_PAQUETE = '00000000-0000-4000-8000-000000000105';

const servicios = [
  ['00000000-0000-4000-8000-000000000101', 'Corte caballero', null, 150, 45, 'Cortes', false, 1],
  ['00000000-0000-4000-8000-000000000102', 'Corte y barba', null, 250, 90, 'Cortes', false, 2],
  ['00000000-0000-4000-8000-000000000103', 'Barba', 'Ritual de toalla caliente y vaporizador de ozono', 120, 45, 'Barba', false, 3],
  ['00000000-0000-4000-8000-000000000104', 'Niño de 2 a 10 años', null, 120, 45, 'Menores de 11 años', false, 4],
  [SERVICIO_PAQUETE, 'Paquete Estilo y Aroma Perfecto', 'Corte de cabello más un perfume FreshStyle en su nueva presentación', 250, 45, 'Paquetes', true, 5],
];

const out = [];
out.push('-- Generado por scripts/generar-seed.mjs. No editar a mano.', 'begin;', '');
out.push(`insert into public.sucursales (id, nombre, direccion) values (${q(SUCURSAL)}, 'Renew Style', 'Marina Mazatlán 892, Zapopan, Jalisco') on conflict (id) do nothing;`, '');

out.push(
  'insert into public.presentaciones (ml, descuento_relleno, orden) values',
  '  (16, 15, 1), (25, 20, 2), (35, 20, 3), (60, 30, 4)',
  'on conflict (ml) do nothing;',
  '',
  'insert into public.tabla_precios (precio_base, ml, precio) values',
  '  (160, 16, 90), (160, 25, 120), (160, 35, 160), (160, 60, 250),',
  '  (180, 16, 100), (180, 25, 135), (180, 35, 180), (180, 60, 280)',
  'on conflict do nothing;',
  '',
);

out.push('insert into public.perfumes (id, codigo, nombre, descripcion, genero, familias, imagen, mas_vendido, precio_base) values');
out.push(
  perfumes
    .map((p, i) => {
      const imagen = p.imagen ? `/${p.imagen.replace(/^\/+/, '')}` : null;
      return `  (${q(p.id)}, ${i + 1}, ${q(p.nombre)}, ${q(p.descripcion)}, ${q(p.genero)}, ${arr(p.familias || [])}, ${q(imagen)}, ${p.mas_vendido ? 'true' : 'false'}, ${Number(p.precio) || 0})`;
    })
    .join(',\n'),
);
out.push('on conflict (id) do nothing;');
out.push(`select setval('public.perfumes_codigo_seq', (select max(codigo) from public.perfumes));`, '');

out.push('insert into public.servicios (id, sucursal_id, nombre, descripcion, precio, duracion_min, categoria, es_paquete, orden) values');
out.push(servicios.map((s) => `  (${q(s[0])}, ${q(SUCURSAL)}, ${q(s[1])}, ${q(s[2])}, ${s[3]}, ${s[4]}, ${q(s[5])}, ${s[6]}, ${s[7]})`).join(',\n'));
out.push('on conflict (id) do nothing;', '');

out.push(
  `insert into public.paquetes (id, nombre, descripcion, precio, servicio_id, perfume_ml) values ('00000000-0000-4000-8000-000000000201', 'Paquete Estilo y Aroma Perfecto', 'Corte de cabello más un perfume FreshStyle', 250, ${q(SERVICIO_PAQUETE)}, 16) on conflict (id) do nothing;`,
  '',
);

const categorias = [
  ['Servicios de barbería', 'ingreso'], ['Propinas', 'ingreso'], ['Otros ingresos', 'ingreso'],
  ['Compra de perfumes y envases', 'gasto'], ['Insumos de barbería', 'gasto'], ['Renta', 'gasto'],
  ['Luz, agua e internet', 'gasto'], ['Publicidad', 'gasto'], ['Sueldos y comisiones', 'gasto'],
  ['Cuota de tianguis o plaza', 'gasto'], ['Transporte', 'gasto'], ['Otros gastos', 'gasto'],
];
out.push('insert into public.categorias (nombre, tipo) values');
out.push(categorias.map(([n, t]) => `  (${q(n)}, ${q(t)})`).join(',\n'));
out.push('on conflict do nothing;', '', 'commit;', '');

writeFileSync(new URL('../supabase/seed.sql', import.meta.url), out.join('\n'));
console.log(`seed.sql: ${perfumes.length} perfumes, ${servicios.length} servicios, ${categorias.length} categorías`);
