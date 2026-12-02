-- Horario inicial de un barbero, igual al de Weibook: lunes a viernes 10:00 a 19:00, sábado 10:00 a 17:00,
-- domingo cerrado, y comida de 14:00 a 15:00 (ajústala desde el panel). Seguro de repetir.
create function public.horario_inicial(barbero uuid) returns void
language sql security definer set search_path = public as $$
  insert into horario_semanal (barbero_id, dia, abre, cierra) values
    (barbero, 1, '10:00', '19:00'), (barbero, 2, '10:00', '19:00'), (barbero, 3, '10:00', '19:00'),
    (barbero, 4, '10:00', '19:00'), (barbero, 5, '10:00', '19:00'), (barbero, 6, '10:00', '17:00')
  on conflict do nothing;
  insert into descansos (barbero_id, dia, inicio, fin, motivo)
  select barbero, null, '14:00', '15:00', 'Comida'
  where not exists (select 1 from descansos where barbero_id = barbero and motivo = 'Comida');
$$;

revoke execute on function public.horario_inicial(uuid) from public, anon, authenticated;
grant execute on function public.horario_inicial(uuid) to service_role;
