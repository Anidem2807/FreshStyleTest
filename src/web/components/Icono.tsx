// Íconos de trazo 24×24 (estilo Material Symbols Rounded). Heredan el color del texto.
const P: Record<string, string> = {
  camara: 'M4 8h3l2-3h6l2 3h3v11H4V8ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  regalo: 'M4 11h16v9H4v-9ZM3 7h18v4H3V7ZM12 7v13M12 7c-1.5-3-5-3.5-5-1.5S10 7 12 7Zm0 0c1.5-3 5-3.5 5-1.5S14 7 12 7Z',
  espera: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.5 2.5M9 2h6',
  descargar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  ojo: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  alerta: 'M12 4 2 20h20L12 4ZM12 10v4M12 17h.01',
  tijeras: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.1 8.1 20 20M8.1 15.9 20 4',
  frasco: 'M9 3h6M10 3v3M14 3v3M8 6h8l1 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l1-3Z',
  relleno: 'M9 3h6M10 3v3M14 3v3M8 6h8l1 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l1-3ZM10 14.5a2 2 0 1 0 4 0c0-1.3-2-3.5-2-3.5s-2 2.2-2 3.5Z',
  calendario: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  bolsa: 'M6 7h12l1 13H5L6 7ZM9 7a3 3 0 0 1 6 0',
  recibo: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6M9 16h3',
  grafica: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  usuarios: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6',
  caja: 'M3 7l9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10',
  buscar: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-3.5-3.5',
  atras: 'M15 5l-7 7 7 7',
  salir: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  mas: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7.5v.5',
  wa: 'M4 20l1.3-3.9A8 8 0 1 1 8 18.8L4 20ZM9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2L9 9.5Z',
  sync: 'M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4',
  nube: 'M7 18a5 5 0 0 1-.5-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9H7Z',
  sinred: 'M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.2-1.6M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.7 5M12 20h.01',
  teclado: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  numeros: 'M5 9h14M5 15h14M10 3 8 21M16 3l-2 18',
  basura: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  editar: 'M4 20h4L19 9l-4-4L4 16v4ZM14 6l4 4',
  inicio: 'M3 11l9-8 9 8M5 9.5V21h14V9.5',
  etiqueta: 'M3 12V4h8l10 10-8 8L3 12ZM7.5 8.5h.01',
  reloj: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  telefono: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  candado: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  mapa: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  correo: 'M3 6h18v12H3zM3 7l9 6 9-6',
  estrella: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3.5Z',
  compartir: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8',
};

export function Icono({ n, class: cls = '' }: { n: string; class?: string }) {
  return (
    <svg class={`i ${cls}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={P[n] ?? ''} />
    </svg>
  );
}
