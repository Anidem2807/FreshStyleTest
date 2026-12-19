-- Respaldo diario a Cloudflare R2 (19 dic 2026).
-- Devuelve todas las tablas de public como un solo JSON { tabla: [filas] }, para que el Worker las respalde con una
-- sola petición (el plan gratis de Workers permite 50 peticiones externas por ejecución). Lee las tablas que existan
-- en ese momento: una tabla nueva entra sola al respaldo. Solo la llave secreta (service_role) puede llamarla.
create or replace function public.respaldo_tablas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t record;
  filas jsonb;
  todo jsonb := '{}'::jsonb;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t.relname) into filas;
    todo := todo || jsonb_build_object(t.relname, filas);
  end loop;
  return todo;
end;
$$;

revoke execute on function public.respaldo_tablas() from public, anon, authenticated;
grant execute on function public.respaldo_tablas() to service_role;
