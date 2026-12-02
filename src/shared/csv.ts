/** CSV compatible con Google Sheets y Excel: comas, comillas cuando hace falta y BOM para los acentos. */
export function aCsv(filas: (string | number | null | undefined)[][]) {
  const celda = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    // Evita que una celda que empieza con = + - @ se interprete como fórmula (inyección en hojas de cálculo).
    const seguro = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  };
  return '﻿' + filas.map((f) => f.map(celda).join(',')).join('\r\n') + '\r\n';
}

/** '2026-12' → '2027-01' */
export function mesSiguiente(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}
