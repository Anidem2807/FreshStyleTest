// Íconos de trazo, 24×24. Heredan el color del texto.
const P: Record<string, string> = {
  tijeras: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.1 8.1 20 20M8.1 15.9 20 4',
  frasco: 'M9 3h6M10 3v3M14 3v3M8 6h8l1 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l1-3Z',
  calendario: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  bolsa: 'M6 7h12l1 13H5L6 7ZM9 7a3 3 0 0 1 6 0',
  grafica: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  usuarios: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6',
  caja: 'M3 7l9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10',
  buscar: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-3.5-3.5',
  atras: 'M15 5l-7 7 7 7',
  salir: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  mas: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  etiqueta: 'M3 12V4h8l10 10-8 8L3 12ZM7.5 8.5h.01',
};

export function Icono({ n, class: cls = '' }: { n: keyof typeof P | string; class?: string }) {
  return (
    <svg class={`i ${cls}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={P[n] ?? ''} />
    </svg>
  );
}
