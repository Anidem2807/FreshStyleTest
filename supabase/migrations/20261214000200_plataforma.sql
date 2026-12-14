-- Administración de la plataforma (súper admin): quién administra, ajustes globales y negocios suspendibles.
create table plataforma_admins (
  user_id uuid primary key references auth.users on delete cascade,
  creado_en timestamptz not null default now()
);
create table plataforma_ajustes (
  clave text primary key,
  valor jsonb not null
);
insert into plataforma_ajustes values ('max_demos', '50');
alter table negocios add column activo boolean not null default true;
alter table negocios add column notas_admin text;
alter table plataforma_admins enable row level security;
alter table plataforma_ajustes enable row level security;
