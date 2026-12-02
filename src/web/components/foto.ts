import { sesion } from '../api';

/** Reduce la foto en el teléfono (máx. `lado` px) antes de subirla: WebP si el navegador puede, si no JPEG. */
export async function prepararFoto(archivo: File, lado = 900): Promise<Blob> {
  const img = await createImageBitmap(archivo);
  const escala = Math.min(1, lado / Math.max(img.width, img.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext('2d')!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  img.close();
  const blob = (tipo: string, q: number) => new Promise<Blob | null>((r) => lienzo.toBlob(r, tipo, q));
  const webp = await blob('image/webp', 0.82);
  if (webp && webp.type === 'image/webp') return webp;
  return (await blob('image/jpeg', 0.85))!;
}

/** Sube la imagen tal cual (cuerpo binario) a una ruta de la API con la sesión del equipo. */
export async function subirImagen<T>(ruta: string, foto: Blob): Promise<T> {
  const r = await fetch(ruta, {
    method: 'POST',
    headers: { 'Content-Type': foto.type, Authorization: `Bearer ${sesion.value?.access_token ?? ''}` },
    body: foto,
  });
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(d.error || 'No se pudo subir la foto');
  return d;
}
