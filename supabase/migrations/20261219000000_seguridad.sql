-- Revisión de seguridad (19 dic 2026).
-- La extensión http solo se usó para cargar el seed inicial; nada la necesita y permite peticiones salientes.
drop extension if exists http;
-- Funciones de trigger con SECURITY DEFINER: nadie debe poder llamarlas por la API. Los triggers siguen
-- funcionando (Postgres no revisa EXECUTE al dispararlos).
revoke execute on function public.crear_perfil() from public, anon, authenticated;
revoke execute on function public.inventario_por_venta() from public, anon, authenticated;
revoke execute on function public.inventario_por_cancelacion() from public, anon, authenticated;
