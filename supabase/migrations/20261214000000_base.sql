-- Soft Service: esquema multi-negocio. Todo se lee y escribe desde el Worker con la llave secreta;
-- RLS queda activo sin políticas para que la llave publicable no vea nada.

create extension if not exists pgcrypto;

create table negocios (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'),
  nombre text not null,
  giro text not null,
  plan text not null default 'basico' check (plan in ('basico', 'pro', 'premium')),
  prueba_hasta timestamptz default now() + interval '14 days',
  colores jsonb not null default '{"primario":"#8a5a3b","fondo":"#f6efe6","acento":"#c08a5b"}',
  logo text,                           -- data URL pequeña (256 px) por ahora
  telefono text,
  whatsapp text,
  correo text,
  direccion text,
  descripcion text,
  zona text not null default 'America/Mexico_City',
  horario jsonb not null default '{"1":{"abre":"10:00","cierra":"20:00"},"2":{"abre":"10:00","cierra":"20:00"},"3":{"abre":"10:00","cierra":"20:00"},"4":{"abre":"10:00","cierra":"20:00"},"5":{"abre":"10:00","cierra":"20:00"},"6":{"abre":"10:00","cierra":"18:00"}}',
  -- Qué le llega al cliente final y por dónde.
  avisos_cliente jsonb not null default '{"correo":true,"whatsapp":false,"recordatorio_horas":3}',
  demo boolean not null default false,
  expira_en timestamptz,               -- solo demos: se borran solas
  creado_en timestamptz not null default now()
);

create table miembros (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocios on delete cascade,
  user_id uuid references auth.users on delete set null,
  nombre text not null,
  rol text not null default 'profesional' check (rol in ('dueno', 'admin', 'profesional')),
  atiende boolean not null default true, -- aparece en la agenda pública
  correo text,
  telefono text,
  color text not null default '#8a5a3b',
  horario jsonb,                         -- null = el del negocio
  -- Qué avisos recibe y por dónde: {"nueva":{"correo":true,"whatsapp":false},…}
  avisos jsonb not null default '{"nueva":{"correo":true,"whatsapp":false},"confirmada":{"correo":false,"whatsapp":false},"cancelada":{"correo":true,"whatsapp":false},"resumen":{"correo":true,"whatsapp":false}}',
  activo boolean not null default true,
  orden int not null default 0,
  creado_en timestamptz not null default now()
);
create unique index miembros_usuario on miembros (negocio_id, user_id) where user_id is not null;
create index on miembros (user_id);

create table servicios (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocios on delete cascade,
  categoria text not null default 'General',
  nombre text not null,
  descripcion text,
  duracion int not null check (duracion between 5 and 600),
  precio numeric(10, 2) not null default 0 check (precio >= 0),
  activo boolean not null default true,
  orden int not null default 0
);
create index on servicios (negocio_id);

-- Quién hace qué servicio.
create table miembro_servicios (
  miembro_id uuid not null references miembros on delete cascade,
  servicio_id uuid not null references servicios on delete cascade,
  primary key (miembro_id, servicio_id)
);

create table citas (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocios on delete cascade,
  miembro_id uuid not null references miembros on delete cascade,
  servicio_id uuid references servicios on delete set null,
  servicio text not null,
  precio numeric(10, 2) not null default 0,
  inicio timestamptz not null,
  fin timestamptz not null,
  cliente text not null,
  telefono text,
  correo text,
  notas text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmada', 'atendida', 'cancelada', 'falta')),
  origen text not null default 'en_linea' check (origen in ('en_linea', 'negocio')),
  token text not null unique default encode(gen_random_bytes(12), 'hex'),
  recordatorio_en timestamptz,
  creado_en timestamptz not null default now(),
  check (fin > inicio)
);
create index on citas (negocio_id, inicio);
create index on citas (miembro_id, inicio);

create table bloqueos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocios on delete cascade,
  miembro_id uuid references miembros on delete cascade, -- null = todo el negocio
  inicio timestamptz not null,
  fin timestamptz not null,
  motivo text,
  check (fin > inicio)
);
create index on bloqueos (negocio_id, inicio);

create table movimientos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocios on delete cascade,
  tipo text not null check (tipo in ('ingreso', 'gasto')),
  concepto text not null,
  categoria text not null default 'General',
  monto numeric(10, 2) not null check (monto > 0),
  metodo text not null default 'efectivo' check (metodo in ('efectivo', 'tarjeta', 'transferencia', 'otro')),
  fecha date not null default current_date,
  cita_id uuid references citas on delete set null,
  miembro_id uuid references miembros on delete set null,
  creado_en timestamptz not null default now()
);
create index on movimientos (negocio_id, fecha);

-- Bitácora de avisos: lo que se mandó (o se habría mandado) por correo o WhatsApp.
-- En la demo nada sale de verdad: todo cae aquí y se ve en la Bandeja.
create table avisos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocios on delete cascade,
  cita_id uuid references citas on delete set null,
  para text not null,            -- 'cliente' o nombre del miembro
  canal text not null check (canal in ('correo', 'whatsapp')),
  evento text not null,
  destino text,
  asunto text,
  cuerpo text,
  estado text not null default 'simulado' check (estado in ('enviado', 'simulado', 'fallido', 'sin_plan')),
  creado_en timestamptz not null default now()
);
create index on avisos (negocio_id, creado_en desc);

alter table negocios enable row level security;
alter table miembros enable row level security;
alter table servicios enable row level security;
alter table miembro_servicios enable row level security;
alter table citas enable row level security;
alter table bloqueos enable row level security;
alter table movimientos enable row level security;
alter table avisos enable row level security;
