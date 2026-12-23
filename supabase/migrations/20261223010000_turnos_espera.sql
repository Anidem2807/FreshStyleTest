-- Lista de espera por turnos (23 dic 2026): cuando se libera un horario se le aparta unos minutos a la primera persona
-- de la fila; si no responde o no puede, pasa a la siguiente. Solo agrega una tabla; no toca datos existentes.

create table if not exists public.espera_ofertas (
  id uuid primary key default gen_random_uuid(),
  lista_id uuid not null references public.lista_espera (id) on delete cascade,
  token uuid not null default gen_random_uuid() unique,   -- enlace del correo y botones de WhatsApp
  barbero_id uuid not null references public.perfiles (id) on delete cascade,
  inicio timestamptz not null,
  fin timestamptz not null,
  vence timestamptz not null,
  -- sin_aviso: no se pudo mandar por ningún canal. ocupada: quiso tomarlo y ya no estaba libre. cerrada: reservó por otro lado o se salió.
  estado text not null default 'abierta' check (estado in ('abierta', 'aceptada', 'rechazada', 'vencida', 'ocupada', 'sin_aviso', 'cerrada')),
  cita_id uuid references public.citas (id) on delete set null,
  creado timestamptz not null default now(),
  check (fin > inicio),
  -- El mismo horario nunca se le ofrece a dos personas a la vez, aunque dos procesos corran al mismo tiempo.
  constraint espera_ofertas_sin_choque exclude using gist (
    barbero_id with =, tstzrange(inicio, fin) with &&
  ) where (estado = 'abierta')
);
-- Una persona solo tiene un turno abierto a la vez.
create unique index if not exists espera_ofertas_una_abierta on public.espera_ofertas (lista_id) where estado = 'abierta';
create index if not exists espera_ofertas_lista_idx on public.espera_ofertas (lista_id);
create index if not exists espera_ofertas_cita_idx on public.espera_ofertas (cita_id);

-- Solo el Worker (llave de servicio) la lee y escribe.
alter table public.espera_ofertas enable row level security;
revoke all on public.espera_ofertas from anon, authenticated;
