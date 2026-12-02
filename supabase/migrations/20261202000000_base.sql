-- SNOOPSTYLE · esquema base
-- Perfumería FreshStyle (POS, inventario por ml) + barbería Renew Style (agenda) + finanzas.
--
-- Seguridad: RLS activado en todas las tablas. El navegador solo puede LEER el catálogo público
-- y su propio perfil. Todo lo demás pasa por el Worker, que valida la sesión y el rol y usa la
-- llave de servicio. Así ninguna regla de negocio depende del teléfono.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------- Personal

create type public.rol as enum ('admin', 'barbero', 'vendedor');

create table public.sucursales (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  direccion text,
  zona_horaria text not null default 'America/Mexico_City',
  creado timestamptz not null default now()
);

create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null,
  rol public.rol not null default 'vendedor',
  sucursal_id uuid references public.sucursales (id),
  punto_venta text not null default 'Sucursal',
  activo boolean not null default true,
  creado timestamptz not null default now()
);

-- ---------------------------------------------------------------- Perfumería

create table public.perfumes (
  id text primary key,                                  -- slug estable, p. ej. '1-million'
  codigo integer not null unique check (codigo > 0),    -- número corto para buscar en el POS
  nombre text not null,
  descripcion text not null default '',
  genero text not null check (genero in ('Hombre', 'Mujer', 'Unisex')),
  familias text[] not null default '{}',
  imagen text,
  mas_vendido boolean not null default false,
  precio_base numeric(10, 2) not null check (precio_base >= 0),   -- precio de 35 ml
  activo boolean not null default true,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

create sequence public.perfumes_codigo_seq owned by public.perfumes.codigo;
alter table public.perfumes alter column codigo set default nextval('public.perfumes_codigo_seq');

create table public.presentaciones (
  ml integer primary key check (ml > 0),
  descuento_relleno numeric(10, 2) not null default 0 check (descuento_relleno >= 0),
  orden integer not null default 0,
  activo boolean not null default true
);

-- Tabla de niveles: para un precio de 35 ml, cuánto cuesta cada presentación.
create table public.tabla_precios (
  precio_base numeric(10, 2) not null,
  ml integer not null references public.presentaciones (ml) on update cascade,
  precio numeric(10, 2) not null check (precio >= 0),
  primary key (precio_base, ml)
);

-- Precio propio de un perfume en una presentación (opcional; gana sobre la tabla).
create table public.precios_perfume (
  perfume_id text not null references public.perfumes (id) on delete cascade on update cascade,
  ml integer not null references public.presentaciones (ml) on update cascade,
  precio numeric(10, 2) not null check (precio >= 0),
  primary key (perfume_id, ml)
);

create table public.ventas (
  id uuid primary key default gen_random_uuid(),
  folio text not null unique,                          -- generado en el teléfono; evita duplicados sin señal
  sucursal_id uuid references public.sucursales (id),
  vendedor_id uuid references public.perfiles (id),
  vendedor_nombre text not null,
  punto_venta text not null default 'Sucursal',
  fecha timestamptz not null,
  productos numeric(10, 2) not null default 0,
  rellenos numeric(10, 2) not null default 0,
  descuento numeric(10, 2) not null default 0,
  total numeric(10, 2) not null check (total >= 0),
  metodo text not null check (metodo in ('Efectivo', 'Tarjeta', 'Transferencia')),
  recibido numeric(10, 2),
  cambio numeric(10, 2),
  notas text not null default '',
  estado text not null default 'pagada' check (estado in ('pagada', 'cancelada')),
  cancelada_en timestamptz,
  cancelada_por uuid references public.perfiles (id),
  dispositivo text,
  origen text not null default 'pos' check (origen in ('pos', 'sheets', 'panel')),
  creado timestamptz not null default now()
);
create index ventas_fecha_idx on public.ventas (fecha desc);
create index ventas_vendedor_idx on public.ventas (vendedor_id, fecha desc);

create table public.venta_items (
  id bigint generated always as identity primary key,
  venta_id uuid not null references public.ventas (id) on delete cascade,
  perfume_id text references public.perfumes (id) on update cascade,   -- null = artículo libre
  paquete_id uuid,                                                      -- fk abajo
  nombre text not null,
  ml integer,
  rellenado boolean not null default false,
  cantidad integer not null check (cantidad > 0),
  precio_unitario numeric(10, 2) not null check (precio_unitario >= 0),
  descuento_relleno numeric(10, 2) not null default 0,
  importe numeric(10, 2) not null
);
create index venta_items_venta_idx on public.venta_items (venta_id);
create index venta_items_perfume_idx on public.venta_items (perfume_id);

-- ---------------------------------------------------------------- Inventario (ml)

create table public.movimientos_inventario (
  id bigint generated always as identity primary key,
  perfume_id text not null references public.perfumes (id) on delete cascade on update cascade,
  ml numeric(10, 2) not null,                           -- + entra, − sale
  tipo text not null check (tipo in ('compra', 'venta', 'cancelacion', 'ajuste', 'merma')),
  venta_id uuid references public.ventas (id) on delete set null,
  nota text not null default '',
  usuario_id uuid references public.perfiles (id),
  creado timestamptz not null default now()
);
create index movimientos_perfume_idx on public.movimientos_inventario (perfume_id);

-- Existencia solo para perfumes con al menos un movimiento (los demás: sin control de inventario).
create view public.existencias with (security_invoker = true) as
  select perfume_id, sum(ml)::numeric(10, 2) as ml
  from public.movimientos_inventario
  group by perfume_id;

-- Cada venta descuenta sus ml; cancelarla los regresa.
create function public.inventario_por_venta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.perfume_id is not null and new.ml is not null then
    insert into movimientos_inventario (perfume_id, ml, tipo, venta_id)
    values (new.perfume_id, -(new.ml * new.cantidad), 'venta', new.venta_id);
  end if;
  return new;
end $$;

create trigger venta_items_inventario after insert on public.venta_items
  for each row execute function public.inventario_por_venta();

create function public.inventario_por_cancelacion() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'cancelada' and old.estado <> 'cancelada' then
    insert into movimientos_inventario (perfume_id, ml, tipo, venta_id, usuario_id)
    select perfume_id, -ml, 'cancelacion', venta_id, new.cancelada_por
    from movimientos_inventario
    where venta_id = new.id and tipo = 'venta';
  end if;
  return new;
end $$;

create trigger ventas_cancelacion after update of estado on public.ventas
  for each row execute function public.inventario_por_cancelacion();

-- ---------------------------------------------------------------- Barbería

create table public.servicios (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid references public.sucursales (id),
  nombre text not null,
  descripcion text,
  precio numeric(10, 2) not null check (precio >= 0),
  duracion_min integer not null check (duracion_min between 5 and 480),
  categoria text,
  es_paquete boolean not null default false,
  orden integer not null default 0,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

-- Horario base por barbero: un renglón por día abierto (0 = domingo … 6 = sábado).
create table public.horario_semanal (
  barbero_id uuid not null references public.perfiles (id) on delete cascade,
  dia smallint not null check (dia between 0 and 6),
  abre time not null,
  cierra time not null check (cierra > abre),
  primary key (barbero_id, dia)
);

-- Descansos que se repiten (comida). dia null = todos los días.
create table public.descansos (
  id uuid primary key default gen_random_uuid(),
  barbero_id uuid not null references public.perfiles (id) on delete cascade,
  dia smallint check (dia between 0 and 6),
  inicio time not null,
  fin time not null check (fin > inicio),
  motivo text not null default 'Comida'
);

-- Horarios apartados una sola vez (vacaciones, pendiente personal, cita fuera de sistema).
create table public.bloqueos (
  id uuid primary key default gen_random_uuid(),
  barbero_id uuid not null references public.perfiles (id) on delete cascade,
  inicio timestamptz not null,
  fin timestamptz not null check (fin > inicio),
  motivo text not null default '',
  creado timestamptz not null default now()
);
create index bloqueos_rango_idx on public.bloqueos using gist (barbero_id, tstzrange(inicio, fin));

create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text not null unique check (telefono ~ '^[0-9]{10}$'),
  email text,
  notas text not null default '',
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

create table public.citas (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid references public.sucursales (id),
  barbero_id uuid not null references public.perfiles (id),
  servicio_id uuid not null references public.servicios (id),
  cliente_id uuid not null references public.clientes (id),
  inicio timestamptz not null,
  fin timestamptz not null check (fin > inicio),
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'confirmada', 'cancelada', 'completada', 'no_asistio')),
  precio numeric(10, 2) not null,
  notas text not null default '',
  origen text not null default 'web' check (origen in ('web', 'panel')),
  token uuid not null default gen_random_uuid() unique,   -- enlace de confirmar/cancelar del correo
  correo_confirmacion_en timestamptz,
  recordatorio_en timestamptz,
  cancelada_por text check (cancelada_por in ('cliente', 'barbero')),
  creado timestamptz not null default now(),
  -- Dos citas activas del mismo barbero nunca se enciman, aunque lleguen al mismo tiempo.
  constraint citas_sin_choque exclude using gist (
    barbero_id with =, tstzrange(inicio, fin) with &&
  ) where (estado in ('pendiente', 'confirmada'))
);
create index citas_inicio_idx on public.citas (inicio);
create index citas_cliente_idx on public.citas (cliente_id);

-- ---------------------------------------------------------------- Paquetes y finanzas

create table public.paquetes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  descripcion text not null default '',
  precio numeric(10, 2) not null check (precio >= 0),
  servicio_id uuid references public.servicios (id),     -- el servicio de agenda que lo representa
  perfume_ml integer references public.presentaciones (ml), -- presentación de perfume incluida
  perfume_id text references public.perfumes (id),         -- null = el cliente elige
  activo boolean not null default true,
  creado timestamptz not null default now()
);

alter table public.venta_items
  add constraint venta_items_paquete_fk foreign key (paquete_id) references public.paquetes (id);

create table public.categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text not null check (tipo in ('ingreso', 'gasto')),
  unique (nombre, tipo)
);

-- Cobros de la barbería (servicios, paquetes, propinas) y otros ingresos.
create table public.cobros (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid references public.sucursales (id),
  fecha timestamptz not null default now(),
  cita_id uuid references public.citas (id),
  servicio_id uuid references public.servicios (id),
  paquete_id uuid references public.paquetes (id),
  categoria_id uuid references public.categorias (id),
  concepto text not null,
  monto numeric(10, 2) not null check (monto >= 0),
  propina numeric(10, 2) not null default 0 check (propina >= 0),
  metodo text not null check (metodo in ('Efectivo', 'Tarjeta', 'Transferencia')),
  registrado_por uuid references public.perfiles (id),
  creado timestamptz not null default now()
);

create table public.gastos (
  id uuid primary key default gen_random_uuid(),
  sucursal_id uuid references public.sucursales (id),
  fecha date not null default current_date,
  categoria_id uuid references public.categorias (id),
  concepto text not null,
  monto numeric(10, 2) not null check (monto > 0),
  metodo text not null default 'Efectivo' check (metodo in ('Efectivo', 'Tarjeta', 'Transferencia')),
  negocio text not null default 'general' check (negocio in ('perfumeria', 'barberia', 'general')),
  registrado_por uuid references public.perfiles (id),
  creado timestamptz not null default now()
);

-- Balance por mes (hora de México): ingresos de perfumería y barbería contra gastos.
create view public.balance_mensual with (security_invoker = true) as
with movimientos as (
  select date_trunc('month', fecha at time zone 'America/Mexico_City')::date as mes,
         'perfumeria' as negocio, total as ingreso, 0::numeric as gasto
  from public.ventas where estado = 'pagada'
  union all
  select date_trunc('month', fecha at time zone 'America/Mexico_City')::date,
         'barberia', monto + propina, 0
  from public.cobros
  union all
  select date_trunc('month', fecha)::date, negocio, 0, monto
  from public.gastos
)
select mes,
       sum(ingreso) filter (where negocio = 'perfumeria') as ingresos_perfumeria,
       sum(ingreso) filter (where negocio = 'barberia') as ingresos_barberia,
       sum(gasto) as gastos,
       sum(ingreso) - sum(gasto) as balance
from movimientos
group by mes
order by mes desc;

-- ---------------------------------------------------------------- Seguridad (RLS)

alter table public.sucursales enable row level security;
alter table public.perfiles enable row level security;
alter table public.perfumes enable row level security;
alter table public.presentaciones enable row level security;
alter table public.tabla_precios enable row level security;
alter table public.precios_perfume enable row level security;
alter table public.ventas enable row level security;
alter table public.venta_items enable row level security;
alter table public.movimientos_inventario enable row level security;
alter table public.servicios enable row level security;
alter table public.horario_semanal enable row level security;
alter table public.descansos enable row level security;
alter table public.bloqueos enable row level security;
alter table public.clientes enable row level security;
alter table public.citas enable row level security;
alter table public.paquetes enable row level security;
alter table public.categorias enable row level security;
alter table public.cobros enable row level security;
alter table public.gastos enable row level security;

-- Catálogo público: cualquiera puede leer lo activo.
create policy "catalogo publico" on public.perfumes for select using (activo);
create policy "presentaciones publicas" on public.presentaciones for select using (activo);
create policy "tabla publica" on public.tabla_precios for select using (true);
create policy "precios publicos" on public.precios_perfume for select using (true);
create policy "servicios publicos" on public.servicios for select using (activo);
create policy "paquetes publicos" on public.paquetes for select using (activo);
create policy "sucursales publicas" on public.sucursales for select using (true);

-- Cada persona del equipo ve su propio perfil.
create policy "mi perfil" on public.perfiles for select to authenticated using (id = auth.uid());

-- Al crear un usuario en Supabase Auth se crea su perfil. El rol sale de app_metadata, que solo
-- puede escribir la llave de servicio (el Worker o el panel de Supabase), nunca el propio usuario.
-- Una cuenta creada sin rol queda inactiva hasta que el administrador la active.
create function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfiles (id, nombre, rol, activo)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)),
    coalesce((new.raw_app_meta_data ->> 'rol')::rol, 'vendedor'),
    new.raw_app_meta_data ? 'rol'
  );
  return new;
end $$;

create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.crear_perfil();
