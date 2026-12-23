-- Contador de visitas de las páginas públicas (22 dic 2026). Solo agrega una tabla y una función; no toca datos existentes.
-- Guarda totales por día: nada que identifique a quien entra (ni IP, ni teléfono, ni cookies).
--   visitas  = veces que se abrió la página
--   personas = teléfonos distintos en el día (el navegador avisa si es su primera visita de hoy)
create table if not exists public.visitas (
  dia date not null,
  pagina text not null,
  visitas integer not null default 0,
  personas integer not null default 0,
  primary key (dia, pagina)
);

-- Solo el Worker (llave de servicio) la lee y escribe.
alter table public.visitas enable row level security;
revoke all on public.visitas from anon, authenticated;

-- Suma en una sola operación, para que dos visitas al mismo tiempo no se pisen.
create or replace function public.sumar_visita(p_dia date, p_pagina text, p_nueva boolean)
returns void
language sql
set search_path = ''
as $$
  insert into public.visitas as v (dia, pagina, visitas, personas)
  values (p_dia, p_pagina, 1, case when p_nueva then 1 else 0 end)
  on conflict (dia, pagina) do update
  set visitas = v.visitas + 1, personas = v.personas + excluded.personas;
$$;
revoke execute on function public.sumar_visita(date, text, boolean) from public, anon, authenticated;
grant execute on function public.sumar_visita(date, text, boolean) to service_role;
