// Teléfonos de México: se guardan como 10 dígitos para reconocer al cliente que vuelve.
export function normalizarTelefono(entrada: string): string | null {
  let d = String(entrada).replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d.length === 10 ? d : null;
}

export const telefonoWhatsApp = (diezDigitos: string) => `52${diezDigitos}`;

export const formatoTelefono = (d: string) => (d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}` : d);
