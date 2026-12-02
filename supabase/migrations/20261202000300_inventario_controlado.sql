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
