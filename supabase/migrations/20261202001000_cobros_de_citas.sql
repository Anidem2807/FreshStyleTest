-- Cobro de cada cita atendida: anticipo (Mercado Pago) + resto en la barbería con su método y propina.
-- También guarda el anticipo que se queda Snoop cuando el cliente no llega.
alter table public.cobros drop constraint if exists cobros_metodo_check;
alter table public.cobros add constraint cobros_metodo_check
  check (metodo in ('Efectivo', 'Tarjeta', 'Transferencia', 'Mercado Pago'));
create index if not exists cobros_cita_idx on public.cobros (cita_id);
create index if not exists cobros_fecha_idx on public.cobros (fecha);
