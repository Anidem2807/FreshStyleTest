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

-- Un perfume sin compras no se vuelve "agotado" al venderlo.
insert into ventas (id, folio, vendedor_nombre, fecha, total, metodo) values ('33333333-3333-4333-8333-333333333334', 'FS-2', 'Eduardo', now(), 160, 'Efectivo');
insert into venta_items (venta_id, perfume_id, nombre, ml, cantidad, precio_unitario, importe) values ('33333333-3333-4333-8333-333333333334', '212-man', '212 Man 35 ml', 35, 1, 160, 160);
do $$ begin assert not exists (select 1 from existencias where perfume_id = '212-man'), 'sin control de inventario'; end $$;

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

-- "Ya te toca tu corte": último corte hace 30 días, sin cita futura y con correo.
update clientes set email = 'juan@x.mx' where id = '44444444-4444-4444-8444-444444444444';
insert into citas (barbero_id, servicio_id, cliente_id, inicio, fin, precio, estado)
values ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '44444444-4444-4444-8444-444444444444', now() - interval '30 days 1 hour', now() - interval '30 days', 150, 'completada');
do $$ begin
  -- la cita del 10 dic sigue activa (futura): no se le avisa
  assert (select count(*) from clientes_para_regreso(28)) = (case when exists (select 1 from citas where estado = 'pendiente' and inicio > now()) then 0 else 1 end), 'regreso respeta cita futura';
end $$;
update citas set estado = 'cancelada' where estado = 'pendiente';
do $$ begin assert (select count(*) from clientes_para_regreso(28)) = 1, 'regreso: candidato'; end $$;
update clientes set aviso_regreso_en = now() where id = '44444444-4444-4444-8444-444444444444';
do $$ begin assert (select count(*) from clientes_para_regreso(28)) = 0, 'regreso: solo un aviso'; end $$;
insert into encuestas (cita_id, calificacion) select id, 5 from citas where estado = 'completada';
do $$ begin
  begin insert into encuestas (cita_id, calificacion) select id, 9 from citas where estado = 'cancelada' limit 1; raise exception 'calificación fuera de rango';
  exception when check_violation then null; end;
end $$;

-- registrar_ventas: guarda completo, ignora repetidos, rechaza totales falsos sin detener el lote.
insert into auth.users (id, email, raw_app_meta_data) values ('55555555-5555-4555-8555-555555555555', 'eduardo@x.mx', '{"rol":"vendedor"}');
do $$
declare r record; n int := 0;
begin
  for r in select * from registrar_ventas('[
    {"folio":"FS261202-ABC-001","fecha":"2026-12-02T18:00:00Z","metodo":"Efectivo","descuento":10,"total":420,"recibido":500,"cambio":80,
     "items":[{"perfume_id":"1-million","nombre":"1 Million 16 ml","ml":16,"rellenado":true,"cantidad":2,"precio_unitario":90,"descuento_relleno":15},
              {"perfume_id":"bharara-king","nombre":"Bharara King 60 ml","ml":60,"cantidad":1,"precio_unitario":280}]},
    {"folio":"FS261202-ABC-002","fecha":"2026-12-02T18:05:00Z","metodo":"Tarjeta","total":1,
     "items":[{"perfume_id":"1-million","nombre":"x","ml":35,"cantidad":1,"precio_unitario":160}]},
    {"folio":"FS261202-ABC-003","fecha":"2026-12-02T18:06:00Z","metodo":"Transferencia","total":200,
     "items":[{"nombre":"Valentino Metal (libre)","cantidad":1,"precio_unitario":200}]}
  ]'::jsonb, '55555555-5555-4555-8555-555555555555') loop
    n := n + 1;
    if r.folio = 'FS261202-ABC-002' then assert not r.ok and r.error like '%total%', 'rechaza total falso'; else assert r.ok, r.error; end if;
  end loop;
  assert n = 3;
  assert (select count(*) from ventas where folio like 'FS261202-ABC-%') = 2, 'dos guardadas';
  assert (select total from ventas where folio = 'FS261202-ABC-001') = 420;
  assert (select rellenos from ventas where folio = 'FS261202-ABC-001') = 30;
  assert (select vendedor_nombre from ventas where folio = 'FS261202-ABC-001') = 'eduardo';
  assert (select sum(importe) from venta_items i join ventas v on v.id = i.venta_id where v.folio = 'FS261202-ABC-001') = 430;
  -- Repetir el lote no duplica.
  perform registrar_ventas('[{"folio":"FS261202-ABC-001","fecha":"2026-12-02T18:00:00Z","metodo":"Efectivo","descuento":10,"total":420,
     "items":[{"perfume_id":"1-million","nombre":"1 Million 16 ml","ml":16,"rellenado":true,"cantidad":2,"precio_unitario":90,"descuento_relleno":15},
              {"perfume_id":"bharara-king","nombre":"Bharara King 60 ml","ml":60,"cantidad":1,"precio_unitario":280}]}]'::jsonb,
     '55555555-5555-4555-8555-555555555555');
  assert (select count(*) from venta_items i join ventas v on v.id = i.venta_id where v.folio = 'FS261202-ABC-001') = 2, 'sin duplicar productos';
end $$;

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

-- Historial de Sheets: se liga a la cuenta al crearla con el mismo nombre (sin importar mayúsculas).
reset role;
insert into ventas (folio, vendedor_nombre, fecha, total, metodo, origen) values ('FS-H1', 'Choko', now(), 230, 'Efectivo', 'sheets');
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values ('66666666-6666-4666-8666-666666666666', 'c@x.mx', '{"rol":"vendedor"}', '{"nombre":"CHOKO"}');
do $$ begin assert (select vendedor_id from ventas where folio = 'FS-H1') = '66666666-6666-4666-8666-666666666666', 'historial ligado'; end $$;

-- Conteo cíclico: guarda esperado y diferencia, y la existencia queda en lo contado.
select registrar_conteo('1-million', 950, 'Derrame', '11111111-1111-4111-8111-111111111111');
do $$ begin
  assert (select ml from existencias where perfume_id = '1-million') = 950, 'existencia igual a lo contado';
  assert (select diferencia_ml = 950 - esperado_ml and esperado_ml is not null from conteos_inventario where perfume_id = '1-million'), 'diferencia guardada';
end $$;
-- Un perfume sin control queda controlado con su primer conteo.
select registrar_conteo('212-man', 300, '', '11111111-1111-4111-8111-111111111111');
do $$ begin
  assert (select esperado_ml from conteos_inventario where perfume_id = '212-man') is null, 'sin esperado previo';
  assert (select ml from existencias where perfume_id = '212-man') = 300, 'inicia control';
end $$;
do $$ begin
  begin perform registrar_conteo('1-million', -1, '', null); assert false, 'no acepta negativos';
  exception when raise_exception then null; end;
end $$;

-- Lealtad: los cortes atendidos suman sellos y los canjes los descuentan.
insert into clientes (id, nombre, telefono) values ('77777777-7777-4777-8777-777777777777', 'Fiel', '3300000077');
insert into citas (barbero_id, servicio_id, cliente_id, inicio, fin, precio, estado)
select '11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '77777777-7777-4777-8777-777777777777',
       now() - (n || ' days')::interval - interval '1 hour', now() - (n || ' days')::interval, 150, 'completada'
from generate_series(1, 3) n;
insert into canjes_lealtad (cliente_id, sellos, premio) values ('77777777-7777-4777-8777-777777777777', 2, 'Corte gratis');
do $$ begin
  assert (select cortes - canjeados from sellos_lealtad where cliente_id = '77777777-7777-4777-8777-777777777777') = 1, 'sellos disponibles';
end $$;

-- Lista de espera: una sola activa por cliente y día.
insert into lista_espera (cliente_id, servicio_id, dia) values ('77777777-7777-4777-8777-777777777777', '00000000-0000-4000-8000-000000000101', '2026-12-20');
do $$ begin
  begin
    insert into lista_espera (cliente_id, servicio_id, dia) values ('77777777-7777-4777-8777-777777777777', '00000000-0000-4000-8000-000000000101', '2026-12-20');
    assert false, 'duplicado en lista de espera';
  exception when unique_violation then null; end;
end $$;

-- Turnos de la lista de espera: un horario se le ofrece a una sola persona a la vez y cada quien tiene un turno abierto.
insert into espera_ofertas (lista_id, barbero_id, inicio, fin, vence)
select id, '11111111-1111-4111-8111-111111111111', '2026-12-20 17:00+00', '2026-12-20 17:45+00', '2026-12-20 15:00+00' from lista_espera where dia = '2026-12-20';
insert into clientes (id, nombre, telefono) values ('77777777-7777-4777-8777-777777777778', 'Otra persona', '3300000078');
insert into lista_espera (cliente_id, servicio_id, dia) values ('77777777-7777-4777-8777-777777777778', '00000000-0000-4000-8000-000000000101', '2026-12-20');
do $$
declare primera uuid; segunda uuid;
begin
  select id into primera from lista_espera where cliente_id = '77777777-7777-4777-8777-777777777777' and dia = '2026-12-20';
  select id into segunda from lista_espera where cliente_id = '77777777-7777-4777-8777-777777777778' and dia = '2026-12-20';
  begin
    insert into espera_ofertas (lista_id, barbero_id, inicio, fin, vence) values (segunda, '11111111-1111-4111-8111-111111111111', '2026-12-20 17:30+00', '2026-12-20 18:15+00', '2026-12-20 15:00+00');
    assert false, 'el mismo horario ofrecido a dos personas';
  exception when exclusion_violation then null; end;
  begin
    insert into espera_ofertas (lista_id, barbero_id, inicio, fin, vence) values (primera, '11111111-1111-4111-8111-111111111111', '2026-12-20 20:00+00', '2026-12-20 20:45+00', '2026-12-20 15:00+00');
    assert false, 'dos turnos abiertos para la misma persona';
  exception when unique_violation then null; end;
  update espera_ofertas set estado = 'vencida' where lista_id = primera;
  insert into espera_ofertas (lista_id, barbero_id, inicio, fin, vence) values (segunda, '11111111-1111-4111-8111-111111111111', '2026-12-20 17:00+00', '2026-12-20 17:45+00', '2026-12-20 15:15+00');
  assert not has_table_privilege('anon', 'public.espera_ofertas', 'select'), 'el público no ve los turnos';
end $$;

-- Portafolio: el público solo ve lo activo.
insert into portafolio (imagen, ruta, activo) values ('https://x/a.webp', 'a.webp', true), ('https://x/b.webp', 'b.webp', false);
set local role anon;
do $$ begin assert (select count(*) from portafolio) = 1, 'portafolio público solo activo'; end $$;
reset role;

-- Anticipos: el que no se paga a tiempo libera el horario; el pagado no se toca.
insert into citas (id, barbero_id, servicio_id, cliente_id, inicio, fin, precio, estado) values
  ('88888888-8888-4888-8888-888888888881', '11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '77777777-7777-4777-8777-777777777777', now() + interval '3 days', now() + interval '3 days 45 minutes', 150, 'pendiente'),
  ('88888888-8888-4888-8888-888888888882', '11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000101', '77777777-7777-4777-8777-777777777777', now() + interval '4 days', now() + interval '4 days 45 minutes', 150, 'pendiente');
insert into pagos (tipo, cita_id, monto, estado, vence) values
  ('anticipo', '88888888-8888-4888-8888-888888888881', 75, 'pendiente', now() - interval '1 minute'),
  ('anticipo', '88888888-8888-4888-8888-888888888882', 75, 'pendiente', now() + interval '10 minutes');
do $$ begin
  assert public.liberar_anticipos_vencidos() = 1, 'libera solo el vencido';
  assert (select estado from citas where id = '88888888-8888-4888-8888-888888888881') = 'cancelada', 'cita vencida cancelada';
  assert (select estado from citas where id = '88888888-8888-4888-8888-888888888882') = 'pendiente', 'cita a tiempo sigue';
  assert (select estado from pagos where cita_id = '88888888-8888-4888-8888-888888888881') = 'vencido', 'pago vencido';
  assert (select valor->>'activo' from ajustes where clave = 'anticipo') = 'false', 'anticipo apagado de inicio';
  assert (select valor->>'para' from ajustes where clave = 'anticipo') = 'reglas', 'por defecto, solo por reglas';
end $$;
insert into cobros (cita_id, concepto, monto, metodo) values ('88888888-8888-4888-8888-888888888882', 'Anticipo · Corte', 75, 'Mercado Pago');
do $$ begin
  begin
    insert into cobros (concepto, monto, metodo) values ('x', 1, 'Bitcoin');
    assert false, 'método de cobro inválido aceptado';
  exception when check_violation then null;
  end;
end $$;
update clientes set anticipo = 'nunca' where id = '77777777-7777-4777-8777-777777777777';
do $$ begin
  begin
    update clientes set anticipo = 'a veces' where id = '77777777-7777-4777-8777-777777777777';
    assert false, 'marca de anticipo inválida aceptada';
  exception when check_violation then null;
  end;
end $$;
set local role anon;
do $$ begin assert (select count(*) from pagos) = 0, 'el público no ve pagos'; end $$;
reset role;

-- Visitas: suma por día y página; el público no lee ni suma.
select sumar_visita('2026-12-22', 'catalogo', true);
select sumar_visita('2026-12-22', 'catalogo', false);
do $$ begin
  assert (select visitas = 2 and personas = 1 from visitas where dia = '2026-12-22' and pagina = 'catalogo'), 'dos visitas de una persona';
  assert not has_function_privilege('anon', 'public.sumar_visita(date, text, boolean)', 'execute'), 'el público no suma directo';
  assert not has_table_privilege('anon', 'public.visitas', 'select'), 'el público no ve visitas';
end $$;

rollback;
\echo 'OK: comportamiento del esquema'
