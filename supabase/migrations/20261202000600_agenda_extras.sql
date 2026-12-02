-- Agenda: encuesta de satisfacción, aviso de "ya te toca tu corte" y baja de correos.

alter table public.citas add column encuesta_en timestamptz;          -- cuándo se mandó la encuesta
alter table public.clientes add column sin_correos boolean not null default false;   -- pidió no recibir avisos
alter table public.clientes add column aviso_regreso_en timestamptz;  -- último "ya te toca tu corte"

create table public.encuestas (
  cita_id uuid primary key references public.citas (id) on delete cascade,
  calificacion smallint not null check (calificacion between 1 and 5),
  comentario text not null default '',
  creado timestamptz not null default now()
);
alter table public.encuestas enable row level security;   -- solo el Worker (llave secreta) la lee y escribe

-- Clientes cuyo último corte atendido fue hace entre `dias` y `dias + 30` días, sin cita futura
-- y sin aviso desde entonces. Devuelve el último servicio para invitarlos a repetirlo.
create function public.clientes_para_regreso(dias integer default 28)
returns table (cliente_id uuid, nombre text, email text, servicio_id uuid, servicio text, ultima timestamptz, token uuid)
language sql stable security definer set search_path = public as $$
  with ultima as (
    select distinct on (c.cliente_id) c.cliente_id, c.servicio_id, c.fin, c.token
    from citas c
    where c.estado in ('completada', 'confirmada') and c.fin < now()
    order by c.cliente_id, c.fin desc
  )
  select cl.id, cl.nombre, cl.email, u.servicio_id, s.nombre, u.fin, u.token
  from ultima u
  join clientes cl on cl.id = u.cliente_id
  join servicios s on s.id = u.servicio_id
  where cl.email is not null and not cl.sin_correos
    and u.fin < now() - make_interval(days => dias)
    and u.fin > now() - make_interval(days => dias + 30)
    and (cl.aviso_regreso_en is null or cl.aviso_regreso_en < u.fin)
    and not exists (select 1 from citas f where f.cliente_id = cl.id and f.estado in ('pendiente', 'confirmada') and f.inicio > now())
$$;
revoke execute on function public.clientes_para_regreso(integer) from public, anon, authenticated;
grant execute on function public.clientes_para_regreso(integer) to service_role;
