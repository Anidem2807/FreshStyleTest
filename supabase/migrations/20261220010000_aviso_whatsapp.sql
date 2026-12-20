-- Aviso masivo por WhatsApp (20 dic 2026): a los clientes que venían de Weibook se les avisa del nuevo enlace de reservas.
-- Cada envío queda anotado para no repetirle a nadie. sin_whatsapp = no mandarle avisos masivos (se marca a mano).
alter table public.clientes add column if not exists sin_whatsapp boolean not null default false;

create table if not exists public.avisos_whatsapp (
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  plantilla text not null,
  enviado timestamptz not null default now(),
  ok boolean not null,
  error text,
  primary key (cliente_id, plantilla)
);

-- Solo el Worker (llave de servicio) la lee y escribe.
alter table public.avisos_whatsapp enable row level security;
