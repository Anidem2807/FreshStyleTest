-- Recordatorio de regreso a los 21 días (22 dic 2026). Solo agrega una columna y una función; no cambia citas existentes.
-- El cliente marca al reservar si quiere que se lo recordemos por WhatsApp. Va en la cita: vale para esa visita, no para siempre.
alter table public.citas add column if not exists recordar_regreso boolean not null default false;

-- Como clientes_para_regreso, pero con teléfono y si lo pidió por WhatsApp. Quien no lo pidió solo entra si acepta correos.
create or replace function public.regresos_pendientes(dias integer default 21)
returns table (cliente_id uuid, nombre text, email text, telefono text, pidio_whatsapp boolean, servicio_id uuid, servicio text, ultima timestamptz, token uuid)
language sql stable security definer set search_path = '' as $$
  with ultima as (
    select distinct on (c.cliente_id) c.cliente_id, c.servicio_id, c.fin, c.token, c.recordar_regreso
    from public.citas c
    where c.estado in ('completada', 'confirmada') and c.fin < now()
    order by c.cliente_id, c.fin desc
  )
  select cl.id, cl.nombre, case when cl.sin_correos then null else cl.email end, cl.telefono,
         u.recordar_regreso and not cl.sin_whatsapp, u.servicio_id, s.nombre, u.fin, u.token
  from ultima u
  join public.clientes cl on cl.id = u.cliente_id
  join public.servicios s on s.id = u.servicio_id
  where ((cl.email is not null and not cl.sin_correos) or (u.recordar_regreso and not cl.sin_whatsapp))
    and u.fin < now() - make_interval(days => dias)
    and u.fin > now() - make_interval(days => dias + 30)
    and (cl.aviso_regreso_en is null or cl.aviso_regreso_en < u.fin)
    and not exists (select 1 from public.citas f where f.cliente_id = cl.id and f.estado in ('pendiente', 'confirmada') and f.inicio > now())
  order by u.fin
$$;
revoke execute on function public.regresos_pendientes(integer) from public, anon, authenticated;
grant execute on function public.regresos_pendientes(integer) to service_role;
