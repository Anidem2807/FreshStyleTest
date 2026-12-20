-- Avisos al celular del equipo (20 dic 2026): aviso de cada cita nueva al barbero que la atiende y, si lo piden,
-- a los administradores. Solo agrega dos tablas; no toca datos existentes.

-- Un renglón por celular/navegador que activó los avisos. todas = un administrador que quiere las citas de todos.
create table if not exists public.push_suscripciones (
  endpoint text primary key,
  perfil_id uuid not null references public.perfiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  todas boolean not null default false,
  creado timestamptz not null default now(),
  usado timestamptz
);
create index if not exists push_suscripciones_perfil on public.push_suscripciones (perfil_id);

-- Llaves con las que Somos Style firma los avisos (VAPID). Las crea el Worker la primera vez; un solo renglón.
create table if not exists public.push_vapid (
  id smallint primary key default 1 check (id = 1),
  publica text not null,
  privada jsonb not null,
  creado timestamptz not null default now()
);

-- Solo el Worker (llave de servicio) las lee y escribe.
alter table public.push_suscripciones enable row level security;
alter table public.push_vapid enable row level security;
revoke all on public.push_suscripciones, public.push_vapid from anon, authenticated;
