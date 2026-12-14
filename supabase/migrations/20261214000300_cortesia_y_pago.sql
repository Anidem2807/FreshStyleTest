-- Cortesía: el admin de la plataforma regala X días (prueba_hasta) marcando cortesia.
-- pagado_hasta: hasta cuándo está pagado (mientras no hay cobro automático, lo marca el admin).
alter table negocios add column cortesia boolean not null default false;
alter table negocios add column pagado_hasta timestamptz;
