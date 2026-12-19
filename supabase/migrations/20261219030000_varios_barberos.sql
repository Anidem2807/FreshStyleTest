-- Varios barberos (19 dic 2026): Aarón empieza a cortar además de Snoop.
-- Las citas, bloqueos, horarios por fecha y el horario semanal ya eran por barbero (barbero_id).
-- Falta: horas de inicio por barbero, qué servicios hace cada uno y con quién espera cada cliente.

-- Horas fijas de inicio por barbero y día (antes, una sola lista en ajustes.turnos para todos).
alter table public.horario_semanal add column if not exists turnos text[];

-- Las horas que ya había quedan en el horario de cada barbero que ya tenía horario (Snoop).
update public.horario_semanal h
set turnos = array(select jsonb_array_elements_text(a.valor -> h.dia::text) order by 1)
from public.ajustes a
where a.clave = 'turnos' and jsonb_typeof(a.valor -> h.dia::text) = 'array' and h.turnos is null;

-- Quién hace cada servicio. null = todos los que atienden citas.
alter table public.servicios add column if not exists barberos uuid[];

-- Lista de espera con un barbero en particular. null = con cualquiera.
alter table public.lista_espera add column if not exists barbero_id uuid references public.perfiles (id) on delete set null;
