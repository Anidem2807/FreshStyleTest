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
