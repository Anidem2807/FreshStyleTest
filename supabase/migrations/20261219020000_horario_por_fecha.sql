-- Horarios especiales por fecha (19 dic 2026): un día con otro horario (por ejemplo 24 de diciembre de 8 a 17)
-- o cerrado (festivos, vacaciones). Gana sobre el horario semanal solo ese día. abre/cierra null = cerrado.
-- turnos: horas de inicio fijas de ese día; null = se toman las del día de la semana si caben, o una cada hora.
create table if not exists public.horario_fechas (
  barbero_id uuid not null references public.perfiles (id) on delete cascade,
  fecha date not null,
  abre time,
  cierra time,
  turnos text[],
  motivo text not null default '',
  creado timestamptz not null default now(),
  primary key (barbero_id, fecha),
  check ((abre is null and cierra is null) or (abre is not null and cierra is not null and cierra > abre))
);

-- Igual que el resto de la agenda: solo el Worker (llave de servicio) la lee y escribe.
alter table public.horario_fechas enable row level security;
