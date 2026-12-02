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
