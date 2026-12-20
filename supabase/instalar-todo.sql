-- ===== supabase/migrations/20261202000000_base.sql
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

-- ===== supabase/migrations/20261202000100_horario_inicial.sql
-- Horario inicial de un barbero, igual al de Weibook: lunes a viernes 10:00 a 19:00, sábado 10:00 a 17:00,
-- domingo cerrado. Sin comida fija: el barbero aparta horarios (bloqueos) cuando lo necesita. Seguro de repetir.
create function public.horario_inicial(barbero uuid) returns void
language sql security definer set search_path = public as $$
  insert into horario_semanal (barbero_id, dia, abre, cierra) values
    (barbero, 1, '10:00', '19:00'), (barbero, 2, '10:00', '19:00'), (barbero, 3, '10:00', '19:00'),
    (barbero, 4, '10:00', '19:00'), (barbero, 5, '10:00', '19:00'), (barbero, 6, '10:00', '17:00')
  on conflict do nothing;
$$;

revoke execute on function public.horario_inicial(uuid) from public, anon, authenticated;
grant execute on function public.horario_inicial(uuid) to service_role;

-- ===== supabase/migrations/20261202000200_registrar_ventas.sql
-- Registro de ventas del punto de venta, por lotes y sin duplicados.
-- El teléfono guarda las ventas sin señal y las manda después; puede mandar la misma dos veces.
-- Cada venta se guarda completa (encabezado + productos) o no se guarda, y una venta inválida no
-- detiene a las demás del lote.

create function public.registrar_ventas(p_ventas jsonb, p_vendedor uuid)
returns table (folio text, ok boolean, error text)
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  it jsonb;
  v_id uuid;
  v_perfil perfiles%rowtype;
  v_suma numeric;
  v_rellenos numeric;
  v_productos numeric;
  v_desc numeric;
  v_total numeric;
begin
  select * into v_perfil from perfiles where id = p_vendedor and activo;
  if not found then
    raise exception 'vendedor inactivo o inexistente';
  end if;

  for v in select * from jsonb_array_elements(p_ventas) loop
    folio := v ->> 'folio';
    begin
      if folio is null or folio !~ '^[A-Z0-9-]{6,40}$' then
        raise exception 'folio inválido';
      end if;
      if jsonb_typeof(v -> 'items') <> 'array' or jsonb_array_length(v -> 'items') = 0 then
        raise exception 'la venta no tiene productos';
      end if;

      -- Los importes se recalculan aquí; el total del teléfono debe coincidir.
      select coalesce(sum((x ->> 'precio_unitario')::numeric * (x ->> 'cantidad')::int), 0),
             coalesce(sum(coalesce((x ->> 'descuento_relleno')::numeric, 0) * (x ->> 'cantidad')::int), 0)
        into v_productos, v_rellenos
        from jsonb_array_elements(v -> 'items') x;
      v_suma := v_productos - v_rellenos;
      v_desc := coalesce((v ->> 'descuento')::numeric, 0);
      v_total := (v ->> 'total')::numeric;
      if v_desc < 0 or v_desc > v_suma then
        raise exception 'descuento inválido';
      end if;
      if abs(v_total - (v_suma - v_desc)) > 0.01 then
        raise exception 'el total no coincide con los productos';
      end if;

      insert into ventas (folio, sucursal_id, vendedor_id, vendedor_nombre, punto_venta, fecha, productos, rellenos,
                          descuento, total, metodo, recibido, cambio, notas, dispositivo, origen)
      values (folio, v_perfil.sucursal_id, v_perfil.id, v_perfil.nombre,
              coalesce(nullif(v ->> 'punto_venta', ''), v_perfil.punto_venta),
              (v ->> 'fecha')::timestamptz, v_productos, v_rellenos, v_desc, v_total, v ->> 'metodo',
              (v ->> 'recibido')::numeric, (v ->> 'cambio')::numeric, coalesce(v ->> 'notas', ''),
              v ->> 'dispositivo', 'pos')
      on conflict on constraint ventas_folio_key do nothing
      returning id into v_id;

      if v_id is not null then
        for it in select * from jsonb_array_elements(v -> 'items') loop
          if (it ->> 'cantidad')::int <= 0 or (it ->> 'precio_unitario')::numeric < 0 then
            raise exception 'producto con cantidad o precio inválido';
          end if;
          insert into venta_items (venta_id, perfume_id, nombre, ml, rellenado, cantidad, precio_unitario,
                                   descuento_relleno, importe)
          values (v_id, nullif(it ->> 'perfume_id', ''), it ->> 'nombre', (it ->> 'ml')::int,
                  coalesce((it ->> 'rellenado')::boolean, false), (it ->> 'cantidad')::int,
                  (it ->> 'precio_unitario')::numeric, coalesce((it ->> 'descuento_relleno')::numeric, 0),
                  ((it ->> 'precio_unitario')::numeric - coalesce((it ->> 'descuento_relleno')::numeric, 0))
                    * (it ->> 'cantidad')::int);
        end loop;
      end if;

      ok := true;
      error := null;
    exception when others then
      ok := false;
      error := sqlerrm;
    end;
    return next;
  end loop;
end $$;

revoke execute on function public.registrar_ventas(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.registrar_ventas(jsonb, uuid) to service_role;

-- ===== supabase/migrations/20261202000300_inventario_controlado.sql
-- Solo se descuentan ml de los perfumes con inventario controlado (que ya tienen una compra o un ajuste).
-- Antes, la primera venta de un perfume sin compras lo dejaba en negativo y la app lo marcaba "Agotado".
create or replace function public.inventario_por_venta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.perfume_id is not null and new.ml is not null
     and exists (select 1 from movimientos_inventario m where m.perfume_id = new.perfume_id and m.tipo in ('compra', 'ajuste')) then
    insert into movimientos_inventario (perfume_id, ml, tipo, venta_id)
    values (new.perfume_id, -(new.ml * new.cantidad), 'venta', new.venta_id);
  end if;
  return new;
end $$;

-- Limpia lo que haya quedado de ventas de perfumes sin compras ni ajustes.
delete from public.movimientos_inventario m
where m.tipo in ('venta', 'cancelacion')
  and not exists (select 1 from public.movimientos_inventario c where c.perfume_id = m.perfume_id and c.tipo in ('compra', 'ajuste'));

-- ===== supabase/migrations/20261202000400_ligar_historial.sql
-- Al crear (o renombrar) una cuenta, se le asignan las ventas del historial de Sheets con su nombre.
create function public.ligar_historial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update ventas set vendedor_id = new.id
  where origen = 'sheets' and vendedor_id is null and lower(vendedor_nombre) = lower(new.nombre);
  return new;
end $$;

revoke execute on function public.ligar_historial() from public, anon, authenticated;

create trigger perfiles_ligar_historial after insert or update of nombre on public.perfiles
  for each row execute function public.ligar_historial();

-- Cuentas que ya existan.
update public.ventas v set vendedor_id = p.id
from public.perfiles p
where v.origen = 'sheets' and v.vendedor_id is null and lower(v.vendedor_nombre) = lower(p.nombre);

-- ===== supabase/migrations/20261202000500_fotos_perfumes.sql
-- Fotos de perfumes nuevos: bucket público de Supabase Storage (solo el Worker sube, con la llave secreta).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('perfumes', 'perfumes', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- ===== supabase/migrations/20261202000600_agenda_extras.sql
-- Agenda: encuesta de satisfacción, aviso de "ya te toca tu corte" y baja de correos.

alter table public.citas add column encuesta_en timestamptz;          -- cuándo se mandó la encuesta
alter table public.clientes add column sin_correos boolean not null default false;   -- pidió no recibir avisos
alter table public.clientes add column aviso_regreso_en timestamptz;  -- último "ya te toca tu corte"

create table public.encuestas (
  cita_id uuid primary key references public.citas (id) on delete cascade,
  calificacion smallint not null check (calificacion between 1 and 5),
  comentario text not null default '',
  creado timestamptz not null default now()
);
alter table public.encuestas enable row level security;   -- solo el Worker (llave secreta) la lee y escribe

-- Clientes cuyo último corte atendido fue hace entre `dias` y `dias + 30` días, sin cita futura
-- y sin aviso desde entonces. Devuelve el último servicio para invitarlos a repetirlo.
create function public.clientes_para_regreso(dias integer default 28)
returns table (cliente_id uuid, nombre text, email text, servicio_id uuid, servicio text, ultima timestamptz, token uuid)
language sql stable security definer set search_path = public as $$
  with ultima as (
    select distinct on (c.cliente_id) c.cliente_id, c.servicio_id, c.fin, c.token
    from citas c
    where c.estado in ('completada', 'confirmada') and c.fin < now()
    order by c.cliente_id, c.fin desc
  )
  select cl.id, cl.nombre, cl.email, u.servicio_id, s.nombre, u.fin, u.token
  from ultima u
  join clientes cl on cl.id = u.cliente_id
  join servicios s on s.id = u.servicio_id
  where cl.email is not null and not cl.sin_correos
    and u.fin < now() - make_interval(days => dias)
    and u.fin > now() - make_interval(days => dias + 30)
    and (cl.aviso_regreso_en is null or cl.aviso_regreso_en < u.fin)
    and not exists (select 1 from citas f where f.cliente_id = cl.id and f.estado in ('pendiente', 'confirmada') and f.inicio > now())
$$;
revoke execute on function public.clientes_para_regreso(integer) from public, anon, authenticated;
grant execute on function public.clientes_para_regreso(integer) to service_role;

-- ===== supabase/migrations/20261202000700_barberia_y_control.sql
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

-- ===== supabase/migrations/20261202000800_pagos.sql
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

-- ===== supabase/migrations/20261202000900_anticipo_por_cliente.sql
-- A quién se le pide anticipo: Snoop puede marcar a un cliente para pedirle siempre o nunca.
-- Sin marca (null) se siguen las reglas del ajuste 'anticipo': clientes nuevos y clientes con faltas.
alter table public.clientes add column anticipo text check (anticipo in ('siempre', 'nunca'));

-- Reglas por defecto: solo a clientes nuevos y a quien junte 2 faltas (plantones o cancelaciones).
update public.ajustes
set valor = valor || '{"para": "reglas", "nuevos": true, "faltas": 2}'::jsonb
where clave = 'anticipo' and not (valor ? 'para');

-- ===== supabase/migrations/20261202001000_cobros_de_citas.sql
-- Cobro de cada cita atendida: anticipo (Mercado Pago) + resto en la barbería con su método y propina.
-- También guarda el anticipo que se queda Snoop cuando el cliente no llega.
alter table public.cobros drop constraint if exists cobros_metodo_check;
alter table public.cobros add constraint cobros_metodo_check
  check (metodo in ('Efectivo', 'Tarjeta', 'Transferencia', 'Mercado Pago'));
create index if not exists cobros_cita_idx on public.cobros (cita_id);
create index if not exists cobros_fecha_idx on public.cobros (fecha);

-- ===== supabase/migrations/20261219000000_seguridad.sql
-- Revisión de seguridad (19 dic 2026).
-- La extensión http solo se usó para cargar el seed inicial; nada la necesita y permite peticiones salientes.
drop extension if exists http;
-- Funciones de trigger con SECURITY DEFINER: nadie debe poder llamarlas por la API. Los triggers siguen
-- funcionando (Postgres no revisa EXECUTE al dispararlos).
revoke execute on function public.crear_perfil() from public, anon, authenticated;
revoke execute on function public.inventario_por_venta() from public, anon, authenticated;
revoke execute on function public.inventario_por_cancelacion() from public, anon, authenticated;

-- ===== supabase/migrations/20261219010000_respaldo.sql
-- Respaldo diario a Cloudflare R2 (19 dic 2026).
-- Devuelve todas las tablas de public como un solo JSON { tabla: [filas] }, para que el Worker las respalde con una
-- sola petición (el plan gratis de Workers permite 50 peticiones externas por ejecución). Lee las tablas que existan
-- en ese momento: una tabla nueva entra sola al respaldo. Solo la llave secreta (service_role) puede llamarla.
create or replace function public.respaldo_tablas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t record;
  filas jsonb;
  todo jsonb := '{}'::jsonb;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t.relname) into filas;
    todo := todo || jsonb_build_object(t.relname, filas);
  end loop;
  return todo;
end;
$$;

revoke execute on function public.respaldo_tablas() from public, anon, authenticated;
grant execute on function public.respaldo_tablas() to service_role;

-- ===== supabase/migrations/20261219020000_horario_por_fecha.sql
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

-- ===== supabase/migrations/20261219030000_varios_barberos.sql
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

-- ===== supabase/migrations/20261220000000_precios_por_fecha.sql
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
-- ===== supabase/migrations/20261220010000_aviso_whatsapp.sql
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

-- ===== supabase/seed.sql
-- Generado por scripts/generar-seed.mjs. No editar a mano.
begin;

insert into public.sucursales (id, nombre, direccion) values ('00000000-0000-4000-8000-000000000001', 'Renew Style', 'Marina Mazatlán 892, Zapopan, Jalisco') on conflict (id) do nothing;

insert into public.presentaciones (ml, descuento_relleno, orden) values
  (16, 15, 1), (25, 20, 2), (35, 20, 3), (60, 30, 4)
on conflict (ml) do nothing;

insert into public.tabla_precios (precio_base, ml, precio) values
  (160, 16, 90), (160, 25, 120), (160, 35, 160), (160, 60, 250),
  (180, 16, 100), (180, 25, 135), (180, 35, 180), (180, 60, 280)
on conflict do nothing;

insert into public.perfumes (id, codigo, nombre, descripcion, genero, familias, imagen, mas_vendido, precio_base) values
  ('1-million', 1, '1 Million (Paco Rabanne)', 'Fragancia vibrante y seductora que mezcla frescura cítrica con un fondo cálido y sensual de ámbar y cuero 🍊🔥🌹✨ Un aroma atrevido, elegante y lleno de carácter que impone presencia 😎💛', 'Hombre', array['Dulce']::text[], '/img/1-million.webp', false, 160),
  ('1-million-lucky', 2, '1 Million Lucky (Paco Rabanne)', '✨ Fragancia intensa y adictiva que mezcla la dulzura de la ciruela 🍑 y la miel 🍯 con el toque cremoso de la avellana 🌰, envuelta en notas ozónicas 🌊 y cedro 🌲 que le dan frescura y carácter. Un aroma moderno, elegante y con mucha personalidad 🔥', 'Hombre', array['Dulce', 'Nocturno']::text[], '/img/1-million-lucky.webp', false, 160),
  ('212-man', 3, '212 Man', 'Fresco y moderno con notas cítricas de toronja 🍊 y acordes verdes 🌿, mezclado con un toque especiado de jengibre y un fondo amaderado elegante 🌲✨Perfecto para el día a día: limpio, masculino y con estilo 😎💼', 'Hombre', array['Fresco']::text[], '/img/212-man.webp', true, 160),
  ('212-vip-black', 4, '212 VIP Black', 'Aroma intenso y moderno con notas dulces, especiadas y amaderadas. Perfecto para la noche y para destacar donde llegues. 🖤🔥', 'Hombre', array['Dulce']::text[], '/img/212-vip-black.webp', false, 160),
  ('212-vip-men', 5, '212 VIP Men', 'Fresco con toque dulce y fiestero 😏 Con notas de lima 🍋, especias y un toque de vodka Moderno, juvenil y muy llamativo 💃 Perfecto para salidas, fiestas y destacar de noche 🌙✨', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/212-vip-men.webp', false, 160),
  ('360-red', 6, '360° Red (Perry Ellis)', 'Fresco especiado 🍊 con cítricos y canela. Versátil, económico y fácil de usar diario 👌', 'Hombre', array['Fresco']::text[], '/img/360-red.webp', false, 160),
  ('9pm', 7, '9PM', 'Dulce con vainilla y canela. Nocturno, juvenil y muy llamativo.', 'Hombre', array['Dulce']::text[], '/img/9pm.webp', false, 160),
  ('acqua-di-gio', 8, 'Acqua di Giò (Giorgio Armani)', 'Cítrico marino fresco y ligero 😍Huele a limón, bergamota y brisa de marLimpio, natural y muy fácil de usar 💼Perfecto para calor, diario y hombres que quieren oler fresco sin esfuerzo ✨', 'Hombre', array['Fresco']::text[], '/img/acqua-di-gio.webp', false, 160),
  ('acqua-di-gio-profondo', 9, 'Acqua di Giò Profondo (Giorgio Armani)', 'Fresco marino intenso con toque elegante 😮‍🔥Huele a agua de mar, cítricos y notas limpiasMasculino, moderno y muy versátil 💼Perfecto para uso diario y siempre oler limpio y atractivo ✨', 'Hombre', array['Fresco']::text[], '/img/acqua-di-gio-profondo.webp', true, 160),
  ('allure-homme-sport', 10, 'Allure Homme Sport (Chanel)', 'Fresco deportivo 🏃‍♂️ con cítricos 🍊 y notas marinas. Limpio, elegante y muy versátil', 'Hombre', array['Fresco']::text[], '/img/allure-homme-sport.webp', false, 160),
  ('animal', 11, 'Animal', '🔥 Fragancia vibrante y atrevida que combina la frescura cítrica de la mandarina 🍊 con el toque exótico de la piña 🍍, se intensifica con la pimienta negra 🌶️ y termina con un fondo cálido de ámbar ✨. Potente, juvenil y con mucha personalidad', 'Hombre', array['Amaderado']::text[], '/img/animal.webp', false, 160),
  ('armani-code', 12, 'Armani Code', 'Elegancia y seducción en cada aplicación. Una mezcla intensa de cuero, haba tonka, tabaco y limón que deja una impresión inolvidable. 🖤✨', 'Hombre', array['Dulce']::text[], '/img/armani-code.webp', false, 160),
  ('asad-bourbon', 13, 'Asad Bourbon', '🔥 Un aroma intenso y elegante con vainilla, cacao y ámbar. Dulce, masculino y con mucha presencia, perfecto para destacar en cualquier ocasión.', 'Hombre', array['Dulce']::text[], '/img/asad-bourbon.webp', false, 160),
  ('bad-boy', 14, 'Bad Boy', '🔥 Fragancia intensa y elegante ⚡ Notas de pimienta, cacao y haba tonka 🌙 Ideal para noche y ocasiones especiales', 'Hombre', array['Dulce']::text[], '/img/bad-boy.webp', false, 160),
  ('bharara-king', 15, 'Bharara King', 'Aroma dulce, intenso y elegante con fondo de vainilla y ámbar 🍦✨. Proyecta fuerte, dura horas y deja una estela que impone presencia 💯💨', 'Hombre', array['Dulce', 'Nocturno']::text[], '/img/bharara-king.webp', true, 180),
  ('bleu-de-chanel', 16, 'Bleu de Chanel', 'Uno de los más completos 🔥: fresco, amaderado y elegante. Sirve para TODO (citas, trabajo, eventos).', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/bleu-de-chanel.webp', true, 160),
  ('boss-bottled-citrus', 17, 'Boss Bottled Citrus', 'Fresco, cítrico y energético 😍Con notas de naranja 🍊 y limón que lo hacen vibrante y limpio', 'Hombre', array['Fresco']::text[], '/img/boss-bottled-citrus.webp', false, 160),
  ('boss-infinite', 18, 'Boss Infinite', '✨ Fragancia fresca y elegante que combina la suavidad de la lavanda 💜 y la manzana 🍏 con el toque cálido del sándalo 🌲 y la canela 🍂, envuelta en notas verdes de olivo 🫒 y romero 🌿 que le dan un carácter moderno y sofisticado 🔥', 'Hombre', array['Amaderado']::text[], '/img/boss-infinite.webp', false, 160),
  ('bvlgari-man-rain-essence', 19, 'Bvlgari Man Rain Essence', 'Acuático elegante 🌧️🌊. Huele a limpio premium, muy usable diario.', 'Hombre', array['Fresco']::text[], '/img/bvlgari-man-rain-essence.webp', false, 160),
  ('carlo-corinto', 20, 'Carlo Corinto', '🌿 Fragancia fresca y ligera que abre con la chispa cítrica del limón 🍋 y la dulzura suave del melón 🍈, se mezcla con notas verdes naturales 🌱 y un toque elegante de rosa 🌹, terminando en un fondo limpio de almizcle ✨. Sutil, clásico y muy versátil', 'Hombre', array['Amaderado']::text[], '/img/carlo-corinto.webp', false, 160),
  ('chrome', 21, 'Chrome', 'Fresco, limpio y relajado 🌊Con notas cítricas y verdes que dan sensación de recién bañado 🧼Ligero, masculino y muy versátil 😎Perfecto para el día, calor y uso diario ☀️✨', 'Hombre', array['Fresco']::text[], '/img/chrome.webp', false, 160),
  ('ck-one', 22, 'CK One (Calvin Klein)', 'Fresco y ligero 🌿 con cítricos 🍋 y notas verdes. Unisex y perfecto para el día ☀️, ideal para uso diario ✨.', 'Hombre', array['Fresco']::text[], '/img/ck-one.webp', true, 160),
  ('coach-blue', 23, 'Coach Blue', 'Fresco y moderno 🌊 con notas cítricas y ozónicas. Ideal para clima cálido ☀️, limpio y juvenil', 'Hombre', array['Fresco']::text[], '/img/coach-blue.webp', false, 160),
  ('cr7-fearless', 24, 'CR7 Fearless', 'Moderno y dinámico ⚡ con notas frutales 🍎 y especiadas 🌿. Perfecto para hombres activos y seguros 💪', 'Hombre', array['Fresco']::text[], '/img/cr7-fearless.webp', false, 160),
  ('creed', 25, 'Creed', '✨ Fragancia poderosa y elegante que mezcla la frescura jugosa de la piña 🍍 y la manzana 🍎 con un fondo ahumado 🔥 y almizclado que le da profundidad y carácter. Un aroma masculino, dominante y lleno de presencia 👑', 'Hombre', array['Amaderado']::text[], '/img/creed.webp', false, 180),
  ('desire-for-a-man', 26, 'Desire for a Man (Dunhill)', 'Dulce y atractivo ❤️ con manzana 🍏, vainilla 🍦 y rosa 🌹. Un perfume seductor ideal para citas y ocasiones especiales 🔥✨', 'Hombre', array['Fresco']::text[], '/img/desire-for-a-man.webp', false, 160),
  ('dior-homme', 27, 'Dior Homme', 'Aroma elegante, intenso y sofisticado con notas de iris, madera y ámbar 🌲✨. Dulce, profundo y muy masculino, ideal para destacar con clase 💯💨', 'Hombre', array['Dulce']::text[], '/img/dior-homme.webp', false, 160),
  ('dior-sauvage', 28, 'Dior Sauvage', 'Fresco, intenso y magnético. Bergamota vibrante con fondo amaderado que impone presencia. 🔥 Poder y libertad en cada aroma', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/dior-sauvage.webp', true, 160),
  ('drakkar', 29, 'Drakkar', '✨ Clásico masculino con carácter limpio y elegante: abre con limón fresco 🍋, evoluciona a una lavanda aromática 🌿 y termina con un fondo profundo de musgo de roble 🌲 que transmite fuerza y seguridad. Un aroma atemporal y seductor 🖤', 'Hombre', array['Amaderado']::text[], '/img/drakkar.webp', false, 160),
  ('eternity-for-men', 30, 'Eternity For Men (Calvin Klein)', 'Clásico y elegante 💼 con lavanda, cítricos 🍋 y fondo amaderado 🌳. Perfecto para uso diario con un toque sofisticado ✨.', 'Hombre', array['Fresco']::text[], '/img/eternity-for-men.webp', false, 160),
  ('fahrenheit', 31, 'Fahrenheit – Dior', 'Una fragancia intensa y masculina que mezcla la frescura cítrica de la mandarina 🍊 con el toque especiado de la nuez moscada 🌰, envuelta en un fondo profundo de cuero 🧥 y pachulí 🌿. Poderosa, elegante y con carácter único 💥', 'Hombre', array['Amaderado']::text[], '/img/fahrenheit.webp', false, 160),
  ('ferragamo', 32, 'Ferragamo', '🍋 Una mezcla sofisticada de bergamota, limón, salvia y almizcle que ofrece un aroma fresco, moderno y elegante. Perfecto para hombres con estilo.', 'Hombre', array['Fresco']::text[], '/img/ferragamo.webp', false, 160),
  ('gucci-guilty', 33, 'Gucci Guilty', 'Aromático con lavanda y maderas. Clásico moderno, elegante y seguro.', 'Hombre', array['Dulce']::text[], '/img/gucci-guilty.webp', false, 160),
  ('gucci-guilty-black', 34, 'Gucci Guilty Black', 'Verde, limpio y algo floral 🌿. Rico pero más simple, no proyecta tanto', 'Hombre', array['Fresco']::text[], '/img/gucci-guilty-black.webp', false, 160),
  ('halloween-man', 35, 'Halloween Man', 'Aroma dulce, especiado y seductor con vainilla, canela y ámbar 🍦🌶️✨. Moderno, llamativo y perfecto para destacar de noche 💯💨', 'Hombre', array['Dulce']::text[], '/img/halloween-man.webp', false, 160),
  ('hawas', 36, 'Hawas', '🔥 Fragancia vibrante y adictiva que abre con una mezcla cítrica brillante de bergamota 🍊 y pomelo rosado 🍈, se endulza con un toque jugoso de piña 🍍 y evoluciona hacia un fondo limpio y sensual. Fresco, moderno y con mucha presencia', 'Hombre', array['Amaderado']::text[], '/img/hawas.webp', false, 180),
  ('hawas-tropical', 37, 'Hawas Tropical', 'Un aroma fresco, tropical y adictivo. La mezcla de coco, agua de coco y menta da una sensación limpia y relajante, mientras el sándalo y haba tonka le dan ese toque dulce y masculino que dura horas. Ideal para días de calor, salidas y uso diario 🌴🥥', 'Hombre', array['Fresco']::text[], '/img/hawas-tropical.webp', false, 180),
  ('hugo-extreme', 38, 'Hugo Extreme', 'Fresco y energético 🌿 con notas frutales 🍏 y amaderadas 🌳. Perfecto para el día ☀️, brindando un estilo moderno y dinámico', 'Hombre', array['Fresco']::text[], '/img/hugo-extreme.webp', false, 160),
  ('hugo-urban', 39, 'Hugo Urban – Hugo Boss', 'Fresco, moderno y relajado. La salida de té y notas verdes da una sensación limpia y energética, mientras las notas florales y el sándalo crean un fondo suave y elegante. Un aroma versátil, juvenil y con estilo urbano… perfecto para destacar todos los días sin perder la frescura.', 'Hombre', array['Fresco']::text[], '/img/hugo-urban.webp', false, 160),
  ('imagination', 40, 'Imagination (Louis Vuitton)', 'Fresco cítrico con toque elegante 😮‍🔥 Notas de limón 🍋, té y jengibre que lo hacen limpio y sofisticado', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/imagination.webp', true, 180),
  ('invictus', 41, 'Invictus', 'Fresco, dulce y muy llamativo 😮‍🔥Con notas marinas 🌊, toronja 🍊 y un toque dulce adictivo', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/invictus.webp', false, 160),
  ('invictus-acqua', 42, 'Invictus Acqua', '💙 Frescura acuática al máximo. Sus notas marinas, toronja y maderas ambaradas crean un aroma limpio, elegante y muy refrescante para el día a día.', 'Hombre', array['Fresco']::text[], '/img/invictus-acqua.webp', false, 160),
  ('invictus-legend', 43, 'Invictus Legend', 'Frescura marina con un toque intenso y elegante. Las notas de agua de mar🌊 , toronja y ámbar crean una fragancia poderosa, moderna y masculina que deja presencia desde el primer spray🌴', 'Hombre', array['Fresco']::text[], '/img/invictus-legend.webp', false, 160),
  ('invictus-parfum', 44, 'Invictus Parfum', 'Fresco acuático con toque intenso. Energía, limpieza y poder masculino.', 'Hombre', array['Dulce']::text[], '/img/invictus-parfum.webp', false, 160),
  ('invictus-victory-elixir', 45, 'Invictus Victory Elixir', 'Aroma intenso, dulce y especiado con vainilla, tonka e incienso 🍦🌶️✨. Súper potente, oscuro y seductor, hecho para destacar de noche 💯💨', 'Hombre', array['Dulce', 'Nocturno']::text[], '/img/invictus-victory-elixir.webp', true, 160),
  ('khamrah', 46, 'Khamrah', 'Aroma dulce, cálido y especiado con vainilla, canela y ámbar 🍦🌶️✨. Súper adictivo, potente y elegante, perfecto para noches y destacar 💯💨', 'Hombre', array['Dulce', 'Nocturno']::text[], '/img/khamrah.webp', false, 180),
  ('lacoste-l-12-12-white', 47, 'Lacoste L.12.12 White', 'Limpio y fresco 🤍 con cítricos 🍋 y notas florales suaves 🌼. Ideal para un estilo casual y elegante en el día ☀️.', 'Hombre', array['Fresco']::text[], '/img/lacoste-l-12-12-white.webp', true, 160),
  ('lacoste-red', 48, 'Lacoste Red', '🍎 Energía pura en cada aplicación. La dulzura de la manzana se mezcla con notas de pino, pachulí y vetiver para un aroma juvenil, dinámico y deportivo.', 'Hombre', array['Fresco']::text[], '/img/lacoste-red.webp', false, 160),
  ('le-beau-paradise-garden', 49, 'Le Beau Paradise Garden (JPG)', 'Exótico y fresco 🌿 con coco 🥥 y notas verdes. Perfecto para días cálidos ☀️ con un toque tropical y seductor 🌊', 'Hombre', array['Fresco']::text[], '/img/le-beau-paradise-garden.webp', false, 160),
  ('le-male-elixir', 50, 'Le Male Elixir', 'Aroma dulce, cálido y seductor con vainilla, miel y tabaco 🍦✨. Súper potente, elegante y adictivo, perfecto para noches y llamar la atención 💯💨', 'Hombre', array['Dulce', 'Nocturno']::text[], '/img/le-male-elixir.webp', true, 160),
  ('legend-blue', 51, 'Legend Blue (Montblanc)', 'Fresco, limpio y moderno 💧. Seguro para diario pero no muy llamativo', 'Hombre', array['Fresco']::text[], '/img/legend-blue.webp', false, 160),
  ('legend-spirit', 52, 'Legend Spirit (Montblanc)', 'Fresco y acuático 🌊 con notas cítricas 🍋 y aromáticas 🌿. Perfecto para el día, con un estilo limpio y versátil ✨.', 'Hombre', array['Fresco']::text[], '/img/legend-spirit.webp', false, 160),
  ('light-blue', 53, 'Light Blue (Hombre)', 'Fresco cítrico con toque limpio. Ligero, masculino y perfecto para diario.', 'Hombre', array['Fresco']::text[], '/img/light-blue.webp', false, 160),
  ('luna-rossa-black', 54, 'Luna Rossa Black', 'Fresco elegante con toque dulce 😮‍🔥 Combina notas limpias con vainilla y ámbar Moderno, suave y muy atractivo 😏 Perfecto para la noche o clima fresco 🌙✨', 'Hombre', array['Fresco']::text[], '/img/luna-rossa-black.webp', false, 160),
  ('limmensite', 55, 'L’Immensité – Louis Vuitton', 'Fresco, limpio y elegante con toronja 🍊 y jengibre 🌿 Perfecto para oler sofisticado todos los días 😎✨', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/limmensite.webp', true, 180),
  ('mandarin', 56, 'Mandarin (Odyssey Mandarin Sky)', 'Aroma dulce, moderno y llamativo con mandarina, caramelo y ámbar 🍬✨. Adictivo, cálido y con buena duración, perfecto para destacar 💯💨', 'Hombre', array['Dulce']::text[], '/img/mandarin.webp', false, 180),
  ('million-gold', 57, 'Million Gold', 'Aroma dulce, cálido y elegante con notas especiadas, maderas y ámbar ✨🌲. Intenso, moderno y muy llamativo, perfecto para destacar con estilo 💯💨', 'Hombre', array['Dulce']::text[], '/img/million-gold.webp', false, 160),
  ('montblanc-explorer', 58, 'Montblanc Explorer', '✨ Fragancia fresca y aventurera que combina la chispa cítrica de la bergamota 🍋 con la intensidad de la pimienta negra 🌶️, envuelta en la profundidad del pachulí 🌿 y el ambroxan 🪵 que le da un toque moderno y elegante. Un aroma masculino, limpio y sofisticado 🌌🔥', 'Hombre', array['Amaderado']::text[], '/img/montblanc-explorer.webp', false, 160),
  ('moschino-forever', 59, 'Moschino Forever', 'Fresco, limpio y elegante 😌 Con notas cítricas 🍋 y aromáticas que dan sensación de recién bañado Clásico moderno, masculino y muy versátil 💼 Perfecto para el día y uso diario ☀️✨', 'Hombre', array['Fresco']::text[], '/img/moschino-forever.webp', false, 160),
  ('myslf', 60, 'MYSLF', 'Aromático con fondo amaderado y ámbar. Limpio, elegante y muy versátil', 'Hombre', array['Dulce']::text[], '/img/myslf.webp', false, 160),
  ('nautica-voyage', 61, 'Nautica Voyage', 'Fresco y limpio 🌊 con notas verdes 🌿 y manzana 🍏. Ideal para el día ☀️, brindando una sensación acuática y relajante ✨.', 'Hombre', array['Fresco']::text[], '/img/nautica-voyage.webp', true, 160),
  ('odyssey-mega-man', 62, 'Odyssey Mega Man (Armaf)', 'Fresco y vibrante 🍊 con notas cítricas y especiadas 🌿. Perfecto para el día, con un aire energético y moderno ⚡.', 'Hombre', array['Fresco']::text[], '/img/odyssey-mega-man.webp', false, 180),
  ('paco', 63, 'Paco (Paco Rabanne)', 'Fresco, limpio y clásico 😌Con notas cítricas 🍋 y herbales que dan sensación natural', 'Hombre', array['Fresco']::text[], '/img/paco.webp', false, 160),
  ('paris-hilton-for-men', 64, 'Paris Hilton for Men', 'Fresco y tropical 🌴 con notas frutales 🥭 y verdes 🌿. Ideal para el día, con un estilo juvenil y relajado ☀️.', 'Hombre', array['Fresco']::text[], '/img/paris-hilton-for-men.webp', false, 160),
  ('perry-ellis-reserve', 65, 'Perry Ellis Reserve', 'Cítrico aromático 🍊 clásico. Tipo “aftershave limpio”, elegante pero sencillo.', 'Hombre', array['Fresco']::text[], '/img/perry-ellis-reserve.webp', false, 160),
  ('polo-blue', 66, 'Polo Blue (Ralph Lauren)', 'Refrescante, limpio y súper atractivo 💙🧊. Polo Blue mezcla notas acuáticas con un toque frutal 🍈 que transmite elegancia relajada y seguridad en todo momento 😎✨.', 'Hombre', array['Fresco']::text[], '/img/polo-blue.webp', false, 160),
  ('polo-red', 67, 'Polo Red (Ralph Lauren)', 'Vibrante y energético 🔴 con notas frutales 🍒 y café ☕. Perfecto para hombres activos que buscan un aroma intenso y moderno ⚡.', 'Hombre', array['Fresco']::text[], '/img/polo-red.webp', false, 160),
  ('polo', 68, 'Polo – Ralph Lauren', 'Aroma clásico y sofisticado que abre con notas verdes intensas de pino 🌲 y lavanda 🌿, se suaviza con un toque fresco de melón 🍈 y evoluciona a un fondo profundo de musgo y tabaco 🚬 que transmite elegancia y carácter. Atemporal, masculino y muy distinguido 💫', 'Hombre', array['Amaderado']::text[], '/img/polo.webp', false, 160),
  ('santal-33', 69, 'Santal 33 – Le Labo', 'Aroma elegante y envolvente que destaca por el carácter cremoso del sándalo 🌳, combinado con la calidez del cedro 🌲 y un toque especiado de cardamomo 🌿, terminando en un fondo suave y adictivo de almizcle ✨. Sofisticado, moderno y con mucha personalidad 💫', 'Hombre', array['Amaderado']::text[], '/img/santal-33.webp', false, 180),
  ('sauvage-elixir', 70, 'Sauvage Elixir', 'Aroma intenso, especiado y elegante con lavanda, maderas y toques dulces 🌑✨. Súper potente, oscuro y sofisticado, hecho para destacar con presencia 💯💨', 'Hombre', array['Dulce']::text[], '/img/sauvage-elixir.webp', false, 160),
  ('scandal', 71, 'Scandal', 'Aroma dulce, cremoso y seductor con caramelo, tonka y mandarina 🍬🍊✨. Adictivo, llamativo y perfecto para cualquier ocasión 💯💨', 'Hombre', array['Dulce']::text[], '/img/scandal.webp', true, 160),
  ('scandal-pour-homme', 72, 'Scandal Pour Homme', 'Fragancia intensa y seductora que envuelve con un toque dulce y amaderado, creando un aroma poderoso, elegante y totalmente adictivo 🔥🍯🌙✨ Ideal para destacar con presencia, seguridad y mucho estilo 😎🖤', 'Hombre', array['Dulce', 'Nocturno']::text[], '/img/scandal-pour-homme.webp', true, 160),
  ('spicebomb-extreme', 73, 'Spicebomb Extreme', '🔥 Intenso, cálido y seductor. La vainilla, el tabaco y la canela se mezclan con notas de whisky bourbon y azafrán para crear una fragancia masculina con mucha personalidad y excelente duración.', 'Hombre', array['Dulce']::text[], '/img/spicebomb-extreme.webp', false, 160),
  ('stronger-with-you', 74, 'Stronger With You', 'Aroma dulce, intenso y adictivo con vainilla, ámbar y castaña 🌰✨. Muy potente, cálido y seductor, ideal para destacar de noche 💯💨', 'Hombre', array['Dulce']::text[], '/img/stronger-with-you.webp', false, 160),
  ('swiss-army', 75, 'Swiss Army', 'Una fragancia fresca y energética que combina la chispa cítrica de la bergamota 🍋 con el toque herbal del cilantro 🌿 y la suavidad relajante de la lavanda 💜, cerrando con un fondo limpio de almizcle 🤍. Perfecta para un estilo activo y seguro 💪✨', 'Hombre', array['Amaderado']::text[], '/img/swiss-army.webp', false, 160),
  ('tommy', 76, 'Tommy (Tommy Hilfiger)', 'Clásico fresco masculino.Limpio, juvenil y fácil de usar.✨ Notas: manzana, menta, cítricos🌿 Perfil: fresco, deportivo☀️ Ideal: diario', 'Hombre', array['Fresco']::text[], '/img/tommy.webp', false, 160),
  ('toy-boy', 77, 'Toy Boy', 'Rosa especiada con toque dulce y elegante. Masculino, moderno y seductor', 'Hombre', array['Dulce']::text[], '/img/toy-boy.webp', false, 160),
  ('ultra-male', 78, 'Ultra Male', 'Aroma dulce, intenso y provocador con pera, vainilla y canela 🍬✨. Potente, juvenil y súper seductor, perfecto para llamar la atención 💯💨', 'Hombre', array['Dulce']::text[], '/img/ultra-male.webp', false, 160),
  ('valentino-born-in-roma-intense', 79, 'Valentino Born in Roma Intense', 'Fragancia elegante y envolvente que combina la frescura aromática de la lavanda con la calidez dulce de la vainilla y la profundidad del vetiver 🌿💜✨ Un aroma moderno, sensual y sofisticado que deja huella 🔥🖤', 'Hombre', array['Dulce', 'Fresco', 'Nocturno']::text[], '/img/valentino-born-in-roma-intense.webp', true, 160),
  ('valentino-extradose', 80, 'Valentino Extradose', 'Una fragancia intensa y elegante que mezcla la frescura aromática de la lavanda con notas amaderadas profundas y un fondo sofisticado que impone presencia desde el primer spray. Perfecto para quien quiere oler fino, moderno y con mucha seguridad. 🔥', 'Hombre', array['Dulce']::text[], '/img/valentino-extradose.webp', false, 160),
  ('valentino-uomo-born-in-roma', 81, 'Valentino Uomo Born In Roma', 'Fresco mineral con toque salado. Masculino, urbano y sofisticado.', 'Hombre', array['Dulce']::text[], '/img/valentino-uomo-born-in-roma.webp', false, 160),
  ('valentino-uomo-born-in-roma-rockstud-noir', 82, 'Valentino Uomo Born in Roma Rockstud Noir', 'Más oscuro y masculino 🌑 con toque herbal y ámbar. Elegante pero moderno', 'Hombre', array['Fresco', 'Nocturno']::text[], '/img/valentino-uomo-born-in-roma-rockstud-noir.webp', true, 160),
  ('valentino-uomo-intense', 83, 'Valentino Uomo Intense', 'Una fragancia elegante y seductora con notas de iris, vainilla, cuero y haba tonka. Ideal para quienes buscan dejar huella con un aroma intenso y sofisticado. 🖤🔥', 'Hombre', array['Dulce']::text[], '/img/valentino-uomo-intense.webp', false, 160),
  ('versace-eros', 84, 'Versace Eros', 'Aroma dulce, intenso y seductor con vainilla, menta y maderas 🍦🌿. Potente, llamativo y muy masculino, perfecto para destacar y atraer miradas 💯💨', 'Hombre', array['Dulce']::text[], '/img/versace-eros.webp', true, 160),
  ('versace-eros-flame', 85, 'Versace Eros Flame', 'Aroma intenso, cálido y seductor con vainilla, maderas y especias 🌶️✨. Potente, dulce y masculino, perfecto para destacar de noche 💯💨', 'Hombre', array['Dulce']::text[], '/img/versace-eros-flame.webp', true, 160),
  ('y-eau-de-parfum', 86, 'Y Eau de Parfum (YSL)', 'Fresco y elegante 🌿 con un toque frutal 🍏 y fondo amaderado 🌳. Ideal para el día a día, proyectando confianza y sofisticación ✨', 'Hombre', array['Fresco']::text[], '/img/y-eau-de-parfum.webp', false, 160),
  ('yves-saint-laurent-y', 87, 'Yves Saint Laurent Y', 'Aroma fresco, limpio y moderno con notas cítricas y aromáticas. Versátil y elegante, ideal para el día a día', 'Hombre', array['Fresco']::text[], '/img/yves-saint-laurent-y.webp', false, 160),
  ('212', 88, '212', 'Floral fresco con toque limpio y elegante. Delicado, femenino y muy versátil.', 'Mujer', array['Floral', 'Fresco']::text[], '/img/212.webp', false, 160),
  ('212-vip-rose', 89, '212 VIP Rosé', 'Floral afrutado con champagne 🍓✨ elegante, femenino y fiestero 💕💃', 'Mujer', array['Floral', 'Fresco']::text[], '/img/212-vip-rose.webp', false, 160),
  ('5th-avenue', 90, '5th Avenue', 'Sofisticado y femenino con jazmín, magnolia y nardo. Huele a elegancia clásica y lujo discreto.', 'Mujer', array['Dulce']::text[], '/img/5th-avenue.webp', false, 160),
  ('acqua-di-gioia', 91, 'Acqua di Gioia', 'Cítrico fresco con toque verde 🍋🌿 limpio, natural y súper elegante ✨', 'Mujer', array['Fresco']::text[], '/img/acqua-di-gioia.webp', true, 160),
  ('amarige-givenchy', 92, 'Amarige Givenchy', 'Floral intenso y elegante con gardenia, mimosa y jazmín. Un perfume femenino clásico que transmite presencia y delicadeza al mismo tiempo.', 'Mujer', array['Dulce']::text[], '/img/amarige-givenchy.webp', false, 160),
  ('amor-amor-cacharel', 93, 'Amor Amor Cacharel', 'frutal con vainilla 🍓🍊 romántico, juvenil y súper coqueto 💕✨', 'Mujer', array['Floral', 'Fresco']::text[], '/img/amor-amor-cacharel.webp', true, 160),
  ('anais-anais', 94, 'Anaïs Anaïs', 'Floral clásico y elegante con jazmín, lirio y madreselva. Un aroma femenino, delicado y lleno de suavidad.', 'Mujer', array['Dulce']::text[], '/img/anais-anais.webp', false, 160),
  ('baccarat-rouge-540', 95, 'Baccarat Rouge 540', 'Dulce elegante con ámbar y jazmín. Sofisticado, intenso y súper adictivo', 'Mujer', array['Dulce']::text[], '/img/baccarat-rouge-540.webp', false, 160),
  ('bae-kkw', 96, 'BAE KKW', 'Avainillado cítrico 🥥🍊 suave, cremoso y súper atractivo ✨💫', 'Mujer', array['Dulce']::text[], '/img/bae-kkw.webp', false, 160),
  ('bebe', 97, 'Bebé', 'Floral dulce con mango y maderas suaves. Romántico, delicado y encantador', 'Mujer', array['Dulce']::text[], '/img/bebe.webp', false, 160),
  ('bff-kkw', 98, 'BFF KKW', 'Dulce frutal con vainilla 🍓🍬 juvenil, divertido y súper girly ✨💕', 'Mujer', array['Dulce']::text[], '/img/bff-kkw.webp', false, 160),
  ('bianco-latte', 99, 'Bianco Latte', 'Dulce avainillado con caramelo 🍯🍦 cremoso, cálido y súper delicioso ✨🤍', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/bianco-latte.webp', false, 180),
  ('bright-crystal-versace', 100, 'Bright Crystal Versace', 'Floral fresco con frutas 🍊🌸 delicado, femenino y elegante ✨💖', 'Mujer', array['Floral', 'Fresco', 'Nocturno']::text[], '/img/bright-crystal-versace.webp', true, 160),
  ('burberry-her', 101, 'Burberry Her', 'Dulce frutal con frutos rojos 🍓✨ femenino, moderno y súper adictivo 💕', 'Mujer', array['Fresco']::text[], '/img/burberry-her.webp', true, 160),
  ('chance-eau-tendre', 102, 'Chance Eau Tendre – Chanel', 'Fresco, floral y delicado ✨ 👉 Aroma suave y elegante con un toque afrutado, muy femenino 💕', 'Mujer', array['Fresco', 'Nocturno']::text[], '/img/chance-eau-tendre.webp', false, 160),
  ('cloud', 103, 'Cloud', 'Dulce cremoso con coco y vainilla. Suave, coqueto y adictivo.', 'Mujer', array['Dulce']::text[], '/img/cloud.webp', false, 160),
  ('cloud-pink', 104, 'Cloud Pink', 'Dulce frutal tropical 🍍🍓 divertido, femenino y súper cute 💖✨', 'Mujer', array['Dulce']::text[], '/img/cloud-pink.webp', false, 160),
  ('coco-eau-de-parfum', 105, 'Coco Eau de Parfum – Chanel', 'Ámbar especiado 🌶️✨ intenso, elegante y muy clásico 💎🔥', 'Mujer', array['Dulce']::text[], '/img/coco-eau-de-parfum.webp', false, 160),
  ('coco-mademoiselle', 106, 'Coco Mademoiselle', 'Cítrico floral con fondo elegante. Clásico, sofisticado y atemporal.', 'Mujer', array['Fresco']::text[], '/img/coco-mademoiselle.webp', false, 160),
  ('cry-baby', 107, 'Cry Baby', 'Dulce lactónico frutal 🍓🥛 suave, nostálgico y muy único 💕✨', 'Mujer', array['Dulce']::text[], '/img/cry-baby.webp', false, 180),
  ('devotion-d-g', 108, 'Devotion D&G', 'Dulce avainillado con limón 🍰🍋 cremoso, cálido y delicioso ✨💛', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/devotion-d-g.webp', false, 160),
  ('dkny-be-delicious', 109, 'DKNY Be Delicious', 'Fresco verde con manzana 🍏✨ limpio, jugoso y súper refrescante 💚💧', 'Mujer', array['Fresco']::text[], '/img/dkny-be-delicious.webp', false, 160),
  ('donna-born-in-roma-pink-pp', 110, 'Donna Born In Roma Pink PP – Valentino', 'Dulce y moderno ✨ 👉 Aroma cítrico con vainilla, femenino y juvenil', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/donna-born-in-roma-pink-pp.webp', false, 160),
  ('dylan-purple', 111, 'Dylan Purple – Versace', 'Fresco, afrutado y elegante ✨ 👉 Aroma cítrico con frutas y flores, ligero pero sofisticado 💕', 'Mujer', array['Fresco', 'Nocturno']::text[], '/img/dylan-purple.webp', false, 160),
  ('eau-de-lacoste-l-12-12-natural', 112, 'Eau de Lacoste L.12.12 Natural', 'Dulce, tropical y fresco ✨ 👉 Aroma frutal con coco y piña, ligero y veraniego 💕', 'Mujer', array['Fresco']::text[], '/img/eau-de-lacoste-l-12-12-natural.webp', false, 160),
  ('eilish-billie-eilish', 113, 'Eilish Billie Eilish', 'Dulce avainillado con cacao 🍫✨ cálido, sexy y súper envolvente 🔥💛', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/eilish-billie-eilish.webp', false, 160),
  ('eternity-calvin-klein', 114, 'Eternity Calvin Klein', 'Floral verde 🌿🌸 clásico, limpio y muy elegante ✨💛', 'Mujer', array['Dulce']::text[], '/img/eternity-calvin-klein.webp', false, 160),
  ('fame-couture', 115, 'Fame Couture', 'Dulce floral con toque cremoso y elegante. Sofisticado, moderno y muy femenino.', 'Mujer', array['Fresco']::text[], '/img/fame-couture.webp', false, 160),
  ('flower-by-kenzo', 116, 'Flower by Kenzo – Kenzo', 'Floral y suave ✨ 👉 Aroma delicado con rosas y violeta, muy femenino 💕', 'Mujer', array['Dulce']::text[], '/img/flower-by-kenzo.webp', false, 160),
  ('gaultier-divine-le-parfum', 117, 'Gaultier Divine Le Parfum', 'Ámbar floral tropical 🌺✨ cálido, elegante y súper sensual 🔥💛', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/gaultier-divine-le-parfum.webp', true, 160),
  ('good-girl-blush', 118, 'Good Girl Blush', 'Floral dulce con vainilla 🌸🍦 femenino, delicado y muy coqueto 💖✨', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/good-girl-blush.webp', false, 160),
  ('good-girl-carolina-herrera', 119, 'Good Girl Carolina Herrera', 'Dulce avainillado con cacao 🍫✨ elegante, sexy y muy poderosa 🔥💃', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/good-girl-carolina-herrera.webp', false, 160),
  ('halloween', 120, 'Halloween', 'Floral fresco con toque misterioso. Suave, femenino y encantador.', 'Mujer', array['Floral', 'Fresco']::text[], '/img/halloween.webp', false, 160),
  ('i-love-love-moschino', 121, 'I Love Love Moschino', 'Cítrico dulce 🍋🍊 fresco, energético y súper alegre ✨💃', 'Mujer', array['Fresco']::text[], '/img/i-love-love-moschino.webp', false, 160),
  ('irresistible', 122, 'Irresistible', 'floral con pera y rosa. Elegante, delicado y muy femenino.', 'Mujer', array['Fresco']::text[], '/img/irresistible.webp', false, 160),
  ('la-belle-paradise', 123, 'La Belle Paradise', 'Dulce floral exótico. Sensual, tropical y llamativo.', 'Mujer', array['Floral', 'Fresco']::text[], '/img/la-belle-paradise.webp', false, 160),
  ('la-bomba', 124, 'La Bomba – Carolina Herrera', 'Floral, tropical y femenino ✨ 👉 Aroma con frutas y vainilla, vibrante y muy llamativo 💕', 'Mujer', array['Fresco', 'Nocturno']::text[], '/img/la-bomba.webp', false, 160),
  ('la-vie-est-belle', 125, 'La Vie Est Belle', 'Dulce avainillado 🍫✨ intenso, elegante y súper duradero 💕', 'Mujer', array['Dulce']::text[], '/img/la-vie-est-belle.webp', true, 160),
  ('libre', 126, 'Libre', 'Floral con vainilla y lavanda. Fuerte, elegante y muy femenino', 'Mujer', array['Floral', 'Fresco']::text[], '/img/libre.webp', false, 160),
  ('light-blue-d-g', 127, 'Light Blue D&G', 'Cítrico fresco con limón 🍋🌊 limpio, ligero y perfecto para calor ☀️✨', 'Mujer', array['Fresco']::text[], '/img/light-blue-d-g.webp', true, 160),
  ('million-gold-for-her', 128, 'Million Gold For Her', 'Dulce floral 🍐✨ brillante, elegante y súper llamativo 💎', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/million-gold-for-her.webp', false, 160),
  ('miss-dior', 129, 'Miss Dior', 'Floral con rosas 🌹✨ fresco, elegante y súper delicado', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/miss-dior.webp', true, 160),
  ('mod-vainilla', 130, 'Mod Vainilla', '🤍 Dulce, femenina y adictiva. La vainilla cremosa, la ciruela y las notas florales crean una esencia elegante que deja huella donde quiera que vayas.', 'Mujer', array['Dulce']::text[], '/img/mod-vainilla.webp', false, 160),
  ('my-way', 131, 'My Way – Giorgio Armani', 'Floral y elegante 💕 👉 Aroma femenino con flores blancas y toque sofisticado', 'Mujer', array['Fresco']::text[], '/img/my-way.webp', false, 160),
  ('olympea', 132, 'Olympéa – Rabanne', 'Dulce y sensual ✨ 👉 Vainilla con toque salado, elegante y muy envolvente', 'Mujer', array['Dulce']::text[], '/img/olympea.webp', false, 160),
  ('paris-hilton', 133, 'Paris Hilton', 'Fresco y frutal 🍎🍈 juvenil, limpio y coqueto', 'Mujer', array['Fresco']::text[], '/img/paris-hilton.webp', true, 160),
  ('purr-katy-perry', 134, 'Purr Katy Perry', 'Dulce frutal con vainilla 🍑🍦 divertido, coqueto y súper cute 💜✨', 'Mujer', array['Dulce']::text[], '/img/purr-katy-perry.webp', false, 160),
  ('ralph-fresh', 135, 'Ralph Fresh', 'Cítrico acuático 🍋💧 fresco, limpio y súper refrescante ✨☀️', 'Mujer', array['Fresco']::text[], '/img/ralph-fresh.webp', true, 160),
  ('selena-gomez-edp', 136, 'Selena Gomez EDP', 'Dulce frutal con chocolate 🍫🍓 tropical, juvenil y súper rico 😍✨', 'Mujer', array['Dulce']::text[], '/img/selena-gomez-edp.webp', true, 160),
  ('sorbetto-rosso-escada', 137, 'Sorbetto Rosso Escada', 'frutal acuático 🍓🌊 fresco, veraniego y súper jugoso ☀️✨', 'Mujer', array['Fresco']::text[], '/img/sorbetto-rosso-escada.webp', false, 160),
  ('tommy-girl', 138, 'Tommy Girl', 'Cítrico floral 🍋🌸 fresco, limpio y súper natural ✨💛', 'Mujer', array['Floral', 'Fresco']::text[], '/img/tommy-girl.webp', false, 160),
  ('tous-party', 139, 'Tous Party', 'Frutal tropical con piña colada 🍍🥥 dulce, fresco y súper divertido ✨💖', 'Mujer', array['Fresco']::text[], '/img/tous-party.webp', false, 160),
  ('toy-2-bubble-gum', 140, 'Toy 2 Bubble Gum – Moschino', 'Dulce y divertido 💕 👉 Aroma frutal tipo chicle, juvenil y súper llamativo', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/toy-2-bubble-gum.webp', true, 160),
  ('toy-2', 141, 'Toy 2 – Moschino', 'Fresco y limpio ✨ 👉 Aroma suave con frutas y flores, ligero y diario', 'Mujer', array['Fresco']::text[], '/img/toy-2.webp', false, 160),
  ('valentino-donna-born-in-roma', 142, 'Valentino Donna Born In Roma', 'Avainillado afrutado 🍓✨ elegante, moderno y muy femenino 💕', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/valentino-donna-born-in-roma.webp', true, 160),
  ('valentino-donna-green', 143, 'Valentino Donna Green', 'Una mezcla elegante de jazmín, vainilla 🍨y té lapsang con una vibra fresca, refinada y femenina.', 'Mujer', array['Fresco']::text[], '/img/valentino-donna-green.webp', false, 160),
  ('versense-versace', 144, 'Versense Versace', 'Cítrico verde 🌿🍋 fresco, elegante y muy natural ✨💫', 'Mujer', array['Fresco']::text[], '/img/versense-versace.webp', false, 160),
  ('very-good-girl', 145, 'Very Good Girl', 'Dulce floral con lichi y vainilla. Sensual, femenina y muy llamativa.', 'Mujer', array['Fresco']::text[], '/img/very-good-girl.webp', false, 160),
  ('yara-candy', 146, 'Yara Candy', 'Dulce avainillado con frutas 🍓🍬 goloso, femenino y súper delicioso ✨💕', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/yara-candy.webp', true, 180),
  ('yara-lattafa', 147, 'Yara Lattafa', 'Dulce avainillado tropical 🍓🍦 cremoso, femenino y súper rico ✨💕', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/yara-lattafa.webp', true, 180),
  ('yum-boujee-marshmallow-81', 148, 'Yum Boujee Marshmallow | 81 – Kayali', 'Dulce y cremoso ✨ 👉 Aroma tipo malvavisco con vainilla y fresa, súper rico y femenino 💕', 'Mujer', array['Dulce', 'Nocturno']::text[], '/img/yum-boujee-marshmallow-81.webp', false, 160),
  ('yum-yum', 149, 'Yum Yum', 'Dulce frutal con vainilla cremosa. Divertido, juvenil y súper antojable', 'Mujer', array['Dulce']::text[], '/img/yum-yum.webp', false, 160)
on conflict (id) do nothing;
select setval('public.perfumes_codigo_seq', (select max(codigo) from public.perfumes));

insert into public.servicios (id, sucursal_id, nombre, descripcion, precio, duracion_min, categoria, es_paquete, orden) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 'Corte caballero', null, 150, 45, 'Cortes', false, 1),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'Corte y barba', null, 250, 90, 'Cortes', false, 2),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000001', 'Barba', 'Ritual de toalla caliente y vaporizador de ozono', 120, 45, 'Barba', false, 3),
  ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-000000000001', 'Niño de 2 a 10 años', null, 120, 45, 'Menores de 11 años', false, 4),
  ('00000000-0000-4000-8000-000000000105', '00000000-0000-4000-8000-000000000001', 'Paquete Estilo y Aroma Perfecto', 'Corte de cabello más un perfume FreshStyle en su nueva presentación', 250, 45, 'Paquetes', true, 5)
on conflict (id) do nothing;

insert into public.paquetes (id, nombre, descripcion, precio, servicio_id, perfume_ml) values ('00000000-0000-4000-8000-000000000201', 'Paquete Estilo y Aroma Perfecto', 'Corte de cabello más un perfume FreshStyle', 250, '00000000-0000-4000-8000-000000000105', 16) on conflict (id) do nothing;

insert into public.categorias (nombre, tipo) values
  ('Servicios de barbería', 'ingreso'),
  ('Propinas', 'ingreso'),
  ('Otros ingresos', 'ingreso'),
  ('Compra de perfumes y envases', 'gasto'),
  ('Insumos de barbería', 'gasto'),
  ('Renta', 'gasto'),
  ('Luz, agua e internet', 'gasto'),
  ('Publicidad', 'gasto'),
  ('Sueldos y comisiones', 'gasto'),
  ('Cuota de tianguis o plaza', 'gasto'),
  ('Transporte', 'gasto'),
  ('Otros gastos', 'gasto')
on conflict do nothing;

commit;
