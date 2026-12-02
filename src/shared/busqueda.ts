// Búsqueda de perfumes pensada para el vendedor con prisa:
// - un número busca primero por código exacto ("12" → el perfume 12, luego los que empiezan con 12);
// - el texto ignora acentos y mayúsculas, y busca cada palabra en nombre, aroma, familia y género.

export const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

interface Buscable {
  codigo: number;
  nombre: string;
  descripcion: string;
  familias: string[];
  genero: string;
  mas_vendido?: boolean;
}

export function buscarPerfumes<T extends Buscable>(lista: T[], consulta: string): T[] {
  const q = normalizar(consulta.replace(/^#/, ''));
  if (!q) return lista;
  if (/^\d+$/.test(q)) {
    const exacto = lista.filter((p) => String(p.codigo) === q);
    const prefijo = lista.filter((p) => String(p.codigo) !== q && String(p.codigo).startsWith(q));
    return [...exacto, ...prefijo];
  }
  const palabras = q.split(/\s+/);
  const puntuados = lista
    .map((p) => {
      const nombre = normalizar(p.nombre);
      const resto = normalizar(`${p.familias.join(' ')} ${p.genero} ${p.descripcion}`);
      let puntos = 0;
      for (const w of palabras) {
        if (nombre.startsWith(w)) puntos += 4;
        else if (nombre.includes(w)) puntos += 3;
        else if (resto.includes(w)) puntos += 1;
        else return null;
      }
      return { p, puntos: puntos + (p.mas_vendido ? 0.5 : 0) };
    })
    .filter((x): x is { p: T; puntos: number } => x !== null);
  return puntuados.sort((a, b) => b.puntos - a.puntos || a.p.codigo - b.p.codigo).map((x) => x.p);
}
