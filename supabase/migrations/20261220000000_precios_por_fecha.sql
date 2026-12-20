-- Precios especiales por fecha (20 dic 2026): un día con horario especial (por ejemplo 24 o 31 de diciembre)
-- puede tener otro precio por servicio. Es de toda la barbería (no por barbero) y solo lo cambia el administrador.
-- Sin fila = el precio normal del servicio. Solo agrega una tabla nueva; no toca datos existentes.
create table if not exists public.precios_fecha (
  fecha date not null,
  servicio_id uuid not null references public.servicios (id) on delete cascade,
  precio numeric(10, 2) not null check (precio >= 0),
  creado timestamptz not null default now(),
  primary key (fecha, servicio_id)
);

-- Igual que el resto de la agenda: solo el Worker (llave de servicio) la lee y escribe.
alter table public.precios_fecha enable row level security;
