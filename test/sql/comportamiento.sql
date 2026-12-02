-- Pruebas del esquema: se corre después de migraciones + seed. Falla con error si algo no cumple.
\set ON_ERROR_STOP 1
begin;

-- Perfil: el rol solo sale de app_metadata; quien se registra solo queda inactivo como vendedor.
insert into auth.users (id, email, raw_app_meta_data) values ('11111111-1111-4111-8111-111111111111', 'snoop@x.mx', '{"rol":"barbero"}');
insert into auth.users (id, email, raw_user_meta_data) values ('22222222-2222-4222-8222-222222222222', 'colado@x.mx', '{"rol":"admin"}');
do $$ begin
  assert (select rol::text from perfiles where id = '11111111-1111-4111-8111-111111111111') = 'barbero', 'rol desde app_metadata';
  assert (select rol::text || activo::text from perfiles where id = '22222222-2222-4222-8222-222222222222') = 'vendedorfalse', 'user_metadata no da rol';
end $$;

-- Horario inicial.
select horario_inicial('11111111-1111-4111-8111-111111111111');
select horario_inicial('11111111-1111-4111-8111-111111111111');
do $$ begin
  assert (select count(*) from horario_semanal) = 6, 'seis días abiertos';
  assert (select count(*) from descansos) = 0, 'sin comida fija';
end $$;

-- Inventario: compra 1000 ml, venta 2 x 16 ml, cancelación regresa.
insert into movimientos_inventario (perfume_id, ml, tipo) values ('1-million', 1000, 'compra');
insert into ventas (id, folio, vendedor_nombre, fecha, total, metodo) values ('33333333-3333-4333-8333-333333333333', 'FS-1', 'Eduardo', now(), 150, 'Efectivo');
insert into venta_items (venta_id, perfume_id, nombre, ml, cantidad, precio_unitario, importe) values ('33333333-3333-4333-8333-333333333333', '1-million', '1 Million 16 ml', 16, 2, 90, 180);
do $$ begin assert (select ml from existencias where perfume_id = '1-million') = 968, 'descuenta 32 ml'; end $$;
update ventas set estado = 'cancelada' where folio = 'FS-1';
do $$ begin assert (select ml from existencias where perfume_id = '1-million') = 1000, 'cancelación regresa'; end $$;

-- Citas: no se enciman; una cancelada libera el horario.
insert into clientes (id, nombre, telefono) values ('44444444-4444-4444-8444-444444444444', 'Juan', '3312345678');
insert into citas (barbero_id, servicio_id, cliente_id, inicio, fin, precio)
values ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '44444444-4444-4444-8444-444444444444', '2026-12-10 17:00+00', '2026-12-10 17:45+00', 150);
do $$ begin
  begin
    insert into citas (barbero_id, servicio_id, cliente_id, inicio, fin, precio)
    values ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '44444444-4444-4444-8444-444444444444', '2026-12-10 17:30+00', '2026-12-10 18:15+00', 150);
    raise exception 'debió rechazar la cita encimada';
  exception when exclusion_violation then null;
  end;
end $$;
update citas set estado = 'cancelada';
insert into citas (barbero_id, servicio_id, cliente_id, inicio, fin, precio)
values ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '44444444-4444-4444-8444-444444444444', '2026-12-10 17:30+00', '2026-12-10 18:15+00', 150);

-- RLS: el público lee el catálogo, no lee ventas, citas ni clientes.
set local role anon;
do $$ begin
  assert (select count(*) from perfumes) = 149, 'anon ve perfumes';
  assert (select count(*) from servicios) = 5, 'anon ve servicios';
  assert (select count(*) from ventas) = 0, 'anon no ve ventas';
  assert (select count(*) from citas) = 0, 'anon no ve citas';
  assert (select count(*) from clientes) = 0, 'anon no ve clientes';
  assert (select count(*) from perfiles) = 0, 'anon no ve perfiles';
end $$;
reset role;

-- Balance mensual.
insert into gastos (concepto, monto, negocio) values ('Envases', 100, 'perfumeria');
do $$ begin assert (select gastos from balance_mensual limit 1) = 100, 'balance suma gastos'; end $$;

rollback;
\echo 'OK: comportamiento del esquema'
