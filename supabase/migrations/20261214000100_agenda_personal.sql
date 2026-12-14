-- Cada profesional tiene su enlace personal (/n/negocio/su-slug) para compartir con sus clientes frecuentes.
alter table miembros add column slug text check (slug ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$');
alter table miembros add column bio text;
create unique index miembros_slug on miembros (negocio_id, slug) where slug is not null;
