-- Pagos con Mercado Pago: anticipo al reservar (y, después, pedidos del catálogo).
-- Las llaves de Mercado Pago viven en secretos del Worker; aquí solo se guarda el estado de cada cobro.

create table public.pagos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('anticipo', 'pedido')),
  cita_id uuid references public.citas (id) on delete set null,
  monto numeric(10, 2) not null check (monto > 0),
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'aprobado', 'rechazado', 'vencido', 'reembolsado', 'cancelado')),
  vence timestamptz,                       -- si no paga antes, se libera el horario
  mp_preferencia text,                     -- id de la preferencia de Checkout Pro
  mp_pago text unique,                     -- id del pago en Mercado Pago (llega por webhook)
  mp_estado text,                          -- estado tal cual lo manda Mercado Pago (approved, rejected, …)
  metodo text,                             -- tarjeta, OXXO, saldo, …
  pagado_en timestamptz,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index pagos_cita_idx on public.pagos (cita_id);
create index pagos_pendientes_idx on public.pagos (vence) where estado = 'pendiente';
alter table public.pagos enable row level security;   -- solo el Worker (llave secreta) la lee y escribe

-- Anticipo apagado hasta que Snoop lo active: porcentaje del servicio o monto fijo, y minutos para pagar.
insert into public.ajustes (clave, valor)
values ('anticipo', '{"activo": false, "tipo": "porcentaje", "valor": 50, "minutos": 20}')
on conflict (clave) do nothing;

-- Cancela las citas cuyo anticipo no se pagó a tiempo y libera su horario. Devuelve cuántas liberó.
create function public.liberar_anticipos_vencidos()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  with vencidos as (
    update pagos set estado = 'vencido', actualizado = now()
    where estado = 'pendiente' and tipo = 'anticipo' and vence < now()
    returning cita_id
  )
  update citas c set estado = 'cancelada', cancelada_por = 'cliente'
  from vencidos v
  where c.id = v.cita_id and c.estado = 'pendiente';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.liberar_anticipos_vencidos() from public, anon, authenticated;
grant execute on function public.liberar_anticipos_vencidos() to service_role;
