-- Cada cuántos minutos se ofrecen horarios al reservar en línea (30 por defecto, más fácil de leer que cada 15).
alter table negocios add column paso_reserva int not null default 30 check (paso_reserva in (10, 15, 20, 30, 60));
