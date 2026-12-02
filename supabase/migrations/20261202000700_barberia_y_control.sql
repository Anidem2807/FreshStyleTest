-- Portafolio, tarjeta de lealtad, lista de espera, permisos extra por persona, conteos de inventario,
-- bitácora para que el dueño supervise y la base de los cortes de caja.
-- Todo lo escribe el Worker con la llave secreta; el navegador solo lee el portafolio público.

-- ---------------------------------------------------------------- Ajustes generales

create table public.ajustes (
  clave text primary key,
  valor jsonb not null,
  actualizado timestamptz not null default now()
);
alter table public.ajustes enable row level security;

insert into public.ajustes (clave, valor) values
  ('lealtad', '{"activa": true, "sellos": 10, "premio": "Corte gratis"}'),
  ('existencia_minima_ml', '60')
on conflict (clave) do nothing;

-- ---------------------------------------------------------------- Portafolio

create table public.portafolio (
  id uuid primary key default gen_random_uuid(),
  imagen text not null,                    -- URL pública en Storage
  ruta text not null,                      -- ruta dentro del bucket, para borrarla
  servicio_id uuid references public.servicios (id) on delete set null,
  descripcion text not null default '',
  orden integer not null default 0,
  activo boolean not null default true,
  subido_por uuid references public.perfiles (id),
  creado timestamptz not null default now()
);
create index portafolio_orden_idx on public.portafolio (orden desc, creado desc);
alter table public.portafolio enable row level security;
create policy "portafolio publico" on public.portafolio for select using (activo);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portafolio', 'portafolio', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------- Tarjeta de lealtad

-- Cada corte atendido es un sello. Canjear un premio consume `sellos` cortes.
create table public.canjes_lealtad (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  sellos integer not null check (sellos > 0),
  premio text not null,
  cita_id uuid references public.citas (id) on delete set null,
  registrado_por uuid references public.perfiles (id),
  creado timestamptz not null default now()
);
create index canjes_cliente_idx on public.canjes_lealtad (cliente_id);
alter table public.canjes_lealtad enable row level security;

create view public.sellos_lealtad with (security_invoker = true) as
  select cl.id as cliente_id,
         coalesce((select count(*) from public.citas c where c.cliente_id = cl.id and c.estado = 'completada'), 0)::int as cortes,
         coalesce((select sum(k.sellos) from public.canjes_lealtad k where k.cliente_id = cl.id), 0)::int as canjeados
  from public.clientes cl;

-- ---------------------------------------------------------------- Lista de espera

create table public.lista_espera (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  servicio_id uuid not null references public.servicios (id),
  dia date not null,
  estado text not null default 'activa' check (estado in ('activa', 'avisada', 'reservada', 'cancelada')),
  token uuid not null default gen_random_uuid() unique,
  avisada_en timestamptz,
  creado timestamptz not null default now()
);
create unique index lista_espera_una_por_dia on public.lista_espera (cliente_id, dia) where estado in ('activa', 'avisada');
create index lista_espera_dia_idx on public.lista_espera (dia) where estado = 'activa';
alter table public.lista_espera enable row level security;

-- ---------------------------------------------------------------- Permisos extra por persona

-- Además del rol: 'inventario' (hacer conteos) y los que vengan después.
alter table public.perfiles add column permisos text[] not null default '{}';

-- ---------------------------------------------------------------- Conteo cíclico de inventario

-- Cada conteo guarda lo que el sistema esperaba, lo que se contó y por qué difiere.
-- La diferencia entra como movimiento 'ajuste', así la existencia queda igual a lo contado.
create table public.conteos_inventario (
  id uuid primary key default gen_random_uuid(),
  perfume_id text not null references public.perfumes (id) on delete cascade on update cascade,
  esperado_ml numeric(10, 2),              -- null = el perfume aún no tenía control
  contado_ml numeric(10, 2) not null check (contado_ml >= 0),
  diferencia_ml numeric(10, 2) not null,
  motivo text not null default '',
  usuario_id uuid references public.perfiles (id),
  usuario_nombre text not null,
  creado timestamptz not null default now()
);
create index conteos_creado_idx on public.conteos_inventario (creado desc);
alter table public.conteos_inventario enable row level security;

create function public.registrar_conteo(p_perfume text, p_contado numeric, p_motivo text, p_usuario uuid)
returns public.conteos_inventario
language plpgsql security definer set search_path = public as $$
declare
  v_esperado numeric;
  v_nombre text;
  v_fila conteos_inventario;
begin
  if p_contado is null or p_contado < 0 then raise exception 'Cantidad inválida'; end if;
  perform 1 from perfumes where id = p_perfume for update;
  if not found then raise exception 'No existe ese perfume'; end if;
  select ml into v_esperado from existencias where perfume_id = p_perfume;
  select nombre into v_nombre from perfiles where id = p_usuario;
  insert into conteos_inventario (perfume_id, esperado_ml, contado_ml, diferencia_ml, motivo, usuario_id, usuario_nombre)
  values (p_perfume, v_esperado, p_contado, p_contado - coalesce(v_esperado, 0), coalesce(p_motivo, ''), p_usuario, coalesce(v_nombre, '—'))
  returning * into v_fila;
  -- Siempre deja un movimiento 'ajuste' (aunque sea 0): marca el perfume como controlado.
  insert into movimientos_inventario (perfume_id, ml, tipo, nota, usuario_id)
  values (p_perfume, v_fila.diferencia_ml, 'ajuste', 'Conteo: ' || coalesce(nullif(p_motivo, ''), 'sin motivo'), p_usuario);
  return v_fila;
end $$;
revoke execute on function public.registrar_conteo(text, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.registrar_conteo(text, numeric, text, uuid) to service_role;

-- ---------------------------------------------------------------- Bitácora (supervisión del dueño)

create table public.bitacora (
  id bigint generated always as identity primary key,
  usuario_id uuid references public.perfiles (id),
  usuario_nombre text not null,
  accion text not null,                    -- 'venta.cancelar', 'inventario.conteo', 'catalogo.editar', ...
  detalle jsonb not null default '{}',
  creado timestamptz not null default now()
);
create index bitacora_creado_idx on public.bitacora (creado desc);
alter table public.bitacora enable row level security;

-- ---------------------------------------------------------------- Cortes de caja (base, aún sin pantalla)

create table public.cortes_caja (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid references public.perfiles (id),
  punto_venta text not null default 'Sucursal',
  abierto timestamptz not null default now(),
  cerrado timestamptz,
  fondo numeric(10, 2) not null default 0 check (fondo >= 0),
  efectivo_esperado numeric(10, 2),
  efectivo_contado numeric(10, 2),
  diferencia numeric(10, 2),
  notas text not null default ''
);
create unique index cortes_uno_abierto on public.cortes_caja (usuario_id, punto_venta) where cerrado is null;
alter table public.cortes_caja enable row level security;
