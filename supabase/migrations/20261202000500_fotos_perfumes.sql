-- Fotos de perfumes nuevos: bucket público de Supabase Storage (solo el Worker sube, con la llave secreta).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('perfumes', 'perfumes', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
