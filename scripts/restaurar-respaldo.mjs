#!/usr/bin/env node
// Convierte un respaldo diario (tablas/AAAA-MM-DD.json.gz, descargado de R2) en un archivo SQL para restaurar.
//   node scripts/restaurar-respaldo.mjs 2026-12-20.json.gz > restaurar.sql
//   node scripts/restaurar-respaldo.mjs 2026-12-20.json.gz --tablas citas,clientes > restaurar.sql   (solo algunas)
// Luego: psql "$CADENA_DE_CONEXION" -f restaurar.sql   (o pegarlo en Supabase → SQL Editor si es chico).
// El SQL vacía cada tabla elegida y la vuelve a llenar con los datos del respaldo, todo en una transacción: si algo
// falla, no cambia nada. Las tablas deben existir (base nueva: primero supabase/instalar-todo.sql).
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const [archivo, ...resto] = process.argv.slice(2);
if (!archivo) {
  console.error('Uso: node scripts/restaurar-respaldo.mjs <respaldo.json.gz> [--tablas a,b,c]');
  process.exit(1);
}
const i = resto.indexOf('--tablas');
const solo = i >= 0 ? new Set(resto[i + 1].split(',')) : null;

const crudo = readFileSync(archivo);
const datos = JSON.parse((crudo[0] === 0x1f && crudo[1] === 0x8b ? gunzipSync(crudo) : crudo).toString('utf8'));
const tablas = Object.entries(datos.tablas).filter(([t]) => !solo || solo.has(t));
if (solo) for (const t of solo) if (!(t in datos.tablas)) console.error(`Aviso: la tabla ${t} no está en el respaldo`);
const ident = (t) => '"' + t.replace(/"/g, '""') + '"';
// Texto entre dólares, con una etiqueta que no aparezca dentro.
const literal = (s) => { let tag = 'r'; while (s.includes(`$${tag}$`)) tag += 'r'; return `$${tag}$${s}$${tag}$`; };

const out = [];
out.push(`-- Restauración del respaldo del ${datos.creado} (${tablas.length} tablas)`);
out.push('begin;');
// Sin revisar llaves foráneas ni disparar triggers mientras se carga: así el orden de las tablas no importa y el
// inventario no se descuenta dos veces. Requiere el usuario postgres (el del SQL Editor o la cadena de conexión).
out.push("set local session_replication_role = 'replica';");
for (const [t, filas] of tablas) {
  out.push(`\n-- ${t}: ${filas.length} filas`);
  // delete (no truncate cascade): con las llaves foráneas apagadas no arrastra a las tablas que no se restauran.
  out.push(`delete from public.${ident(t)};`);
  if (filas.length)
    out.push(`insert into public.${ident(t)} overriding system value select * from jsonb_populate_recordset(null::public.${ident(t)}, ${literal(JSON.stringify(filas))}::jsonb);`);
}
// Las columnas numeradas solas (identity) siguen contando después del valor más alto restaurado.
out.push(`
do $$ declare s record; begin
  for s in select c.relname tabla, a.attname col, pg_get_serial_sequence(format('public.%I', c.relname), a.attname) seq
    from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
    where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  loop
    if s.seq is not null then
      execute format('select setval(%L, coalesce((select max(%I) from public.%I), 0) + 1, false)', s.seq, s.col, s.tabla);
    end if;
  end loop;
end $$;`);
out.push('commit;');
process.stdout.write(out.join('\n') + '\n');
console.error(`Listo: ${tablas.length} tablas, ${tablas.reduce((n, [, f]) => n + f.length, 0)} filas. Cuentas del equipo en el respaldo: ${datos.usuarios?.length ?? 0} (ver docs/RESPALDOS.md).`);
