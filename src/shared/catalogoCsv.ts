// Exportar e importar el catálogo de perfumes en CSV (Google Sheets o Excel).
// La importación se planea primero (vista previa) y el Worker vuelve a planear con el mismo archivo al aplicar.
import { ML_BASE, precioEn, type TablaPrecios } from './precios';

export type Genero = 'Hombre' | 'Mujer' | 'Unisex';

/** Un perfume como lo tiene hoy la base de datos. `precios` son solo los precios propios; `ml` es la existencia (null = sin control). */
export interface PerfumeCatalogo {
  id: string; codigo: number; nombre: string; descripcion: string; genero: Genero; familias: string[];
  mas_vendido: boolean; activo: boolean; precio_base: number; precios: Record<number, number>; ml: number | null;
}

/** Campos que cambia una fila (solo los que vienen en el archivo y son distintos). */
export interface CamposPerfume {
  codigo?: number; nombre?: string; descripcion?: string; genero?: Genero; familias?: string[]; mas_vendido?: boolean; activo?: boolean;
}

export interface Cambio { fila: number; id: string; codigo: number; nombre: string; campos: CamposPerfume; precios?: Record<number, number>; detalles: string[] }
export interface Alta { fila: number; codigo?: number; nombre: string; campos: CamposPerfume & { nombre: string; genero: Genero }; precios: Record<number, number>; ml?: number }
export interface ConteoPlan { fila: number; id: string; codigo: number; nombre: string; esperado: number | null; contado: number }
export interface ErrorFila { fila: number; mensaje: string }
export interface PlanImportacion { altas: Alta[]; cambios: Cambio[]; conteos: ConteoPlan[]; errores: ErrorFila[]; sinCambios: number; filas: number }

export const MOTIVO_IMPORTACION = 'Importación de catálogo';

// ---------------------------------------------------------------- Exportar

export function encabezados(mls: number[]) {
  return ['Número', 'Nombre', 'Para', 'Familias', ...mls.map((ml) => `Precio ${ml} ml`), 'En venta', 'Más vendido', 'Existencia ml', 'Descripción', 'ID'];
}

export function filasCatalogo(perfumes: PerfumeCatalogo[], mls: number[], tabla: TablaPrecios): (string | number | null)[][] {
  return [
    encabezados(mls),
    ...[...perfumes].sort((a, z) => a.codigo - z.codigo).map((p) => [
      p.codigo, p.nombre, p.genero, p.familias.join('; '),
      ...mls.map((ml) => precioEn({ precioBase: p.precio_base, precios: p.precios }, ml, tabla)),
      p.activo ? 'Sí' : 'No', p.mas_vendido ? 'Sí' : 'No', p.ml, p.descripcion, p.id,
    ]),
  ];
}

// ---------------------------------------------------------------- Leer CSV

/** Lee CSV o TSV (lo que exporta Sheets, Excel en español con ; o pegado con tabuladores). */
export function leerCsv(texto: string): string[][] {
  const t = texto.replace(/^\uFEFF/, '');
  const primera = t.slice(0, Math.max(0, t.search(/\r?\n/)) || t.length);
  const cuenta = (c: string) => primera.split(c).length - 1;
  const sep = [',', ';', '\t'].reduce((a, b) => (cuenta(b) > cuenta(a) ? b : a), ',');
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"' && t[i + 1] === '"') { celda += '"'; i++; }
      else if (ch === '"') comillas = false;
      else celda += ch;
    } else if (ch === '"' && celda === '') comillas = true;
    else if (ch === sep) { fila.push(celda); celda = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda); filas.push(fila); fila = []; celda = '';
    } else celda += ch;
  }
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  // Quita el apóstrofo con que aCsv protege las celdas que parecen fórmula.
  return filas.map((f) => f.map((c) => (/^'[=+\-@]/.test(c) ? c.slice(1) : c).trim()));
}

/** "$1,234.50", "1.234,50", "$160,00", "180" → número. '' → null. Texto inválido → NaN. */
export function numeroFlexible(v: string): number | null {
  let s = v.replace(/[$\s]/g, '').replace(/ml$/i, '');
  if (s === '') return null;
  const coma = s.lastIndexOf(',');
  const punto = s.lastIndexOf('.');
  if (coma > -1 && punto > -1) s = coma > punto ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (coma > -1) s = /,\d{1,2}$/.test(s) && s.split(',').length === 2 ? s.replace(',', '.') : s.replace(/,/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

const normal = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function siNo(v: string): boolean | null | 'error' {
  const s = normal(v);
  if (s === '') return null;
  if (['si', 's', '1', 'true', 'verdadero', 'x', 'yes', 'y', 'activo', 'enventa'].includes(s)) return true;
  if (['no', 'n', '0', 'false', 'falso', 'inactivo', 'fuera', 'baja'].includes(s)) return false;
  return 'error';
}

function genero(v: string): Genero | null | 'error' {
  const s = normal(v);
  if (s === '') return null;
  if (['hombre', 'h', 'masculino', 'caballero', 'el'].includes(s)) return 'Hombre';
  if (['mujer', 'm', 'femenino', 'dama', 'ella'].includes(s)) return 'Mujer';
  if (['unisex', 'u', 'ambos', 'mixto'].includes(s)) return 'Unisex';
  return 'error';
}

type Columna = 'codigo' | 'nombre' | 'genero' | 'familias' | 'activo' | 'top' | 'ml' | 'descripcion' | 'id' | number;

function columna(titulo: string): Columna | null {
  const s = normal(titulo);
  const precio = /^(?:precio)?(\d+)ml$/.exec(s);
  if (precio) return Number(precio[1]);
  const mapa: Record<string, Columna> = {
    numero: 'codigo', codigo: 'codigo', no: 'codigo', num: 'codigo',
    nombre: 'nombre', perfume: 'nombre', para: 'genero', genero: 'genero', familias: 'familias', familia: 'familias',
    enventa: 'activo', activo: 'activo', masvendido: 'top', top: 'top',
    existenciaml: 'ml', existencia: 'ml', inventarioml: 'ml', contadoml: 'ml', descripcion: 'descripcion', id: 'id',
  };
  return titulo.trim() === '#' ? 'codigo' : (mapa[s] ?? null);
}

const igualesListas = (a: string[], b: string[]) => [...a].sort().join('|').toLowerCase() === [...b].sort().join('|').toLowerCase();
const pesos = (n: number) => `$${n.toLocaleString('es-MX')}`;

// ---------------------------------------------------------------- Planear la importación

/**
 * Compara el archivo contra el catálogo actual. Las filas se buscan por ID y, si no traen ID, por número.
 * Una celda vacía no cambia nada. Un perfume que no viene en el archivo se queda como está.
 */
export function planearImportacion(texto: string, actuales: PerfumeCatalogo[], mls: number[], tabla: TablaPrecios): PlanImportacion {
  const plan: PlanImportacion = { altas: [], cambios: [], conteos: [], errores: [], sinCambios: 0, filas: 0 };
  const filas = leerCsv(texto);
  const ie = filas.findIndex((f) => f.some((c) => c !== ''));
  if (ie < 0) return { ...plan, errores: [{ fila: 0, mensaje: 'El archivo está vacío' }] };
  const cols = filas[ie].map(columna);
  if (!cols.includes('nombre') && !cols.includes('codigo') && !cols.includes('id'))
    return { ...plan, errores: [{ fila: ie + 1, mensaje: 'No reconozco las columnas. Usa la primera fila con Número, Nombre, Precio 35 ml…, como en el archivo exportado' }] };
  const desconocidas = cols.flatMap((c, i) => (typeof c === 'number' && !mls.includes(c) ? [`${filas[ie][i]}`] : []));
  if (desconocidas.length) plan.errores.push({ fila: ie + 1, mensaje: `No hay presentación de ${desconocidas.join(', ')}; esa columna se ignora` });

  const porId = new Map(actuales.map((p) => [p.id, p]));
  const porCodigo = new Map(actuales.map((p) => [p.codigo, p]));
  const vistos = new Map<string, number>();
  const precioActual = (p: PerfumeCatalogo, ml: number) => precioEn({ precioBase: p.precio_base, precios: p.precios }, ml, tabla);

  for (let r = ie + 1; r < filas.length; r++) {
    const celdas = filas[r];
    if (!celdas.some((c) => c !== '')) continue;
    plan.filas++;
    const fila = r + 1;
    const val = (k: Columna) => { const i = cols.indexOf(k); return i < 0 ? '' : (celdas[i] ?? ''); };
    const error = (mensaje: string) => plan.errores.push({ fila, mensaje });

    const id = val('id');
    const codigoTxt = val('codigo').replace(/^#/, '');
    const codigo = codigoTxt === '' ? null : Number(codigoTxt);
    if (codigo !== null && (!Number.isInteger(codigo) || codigo < 1 || codigo > 99999)) { error(`Número inválido: “${codigoTxt}”`); continue; }
    let actual: PerfumeCatalogo | undefined;
    if (id) {
      actual = porId.get(id);
      if (!actual) { error(`No existe un perfume con ID “${id}”. Para uno nuevo deja el ID vacío`); continue; }
    } else if (codigo !== null) actual = porCodigo.get(codigo);

    const g = genero(val('genero'));
    if (g === 'error') { error(`“Para” debe ser Hombre, Mujer o Unisex (dice “${val('genero')}”)`); continue; }
    const activo = siNo(val('activo'));
    const top = siNo(val('top'));
    if (activo === 'error' || top === 'error') { error('“En venta” y “Más vendido” van con Sí o No'); continue; }
    const precios: Record<number, number> = {};
    let malo = '';
    for (const ml of mls) {
      const n = numeroFlexible(val(ml));
      if (n === null) continue;
      if (!(n >= 0 && n < 100000)) malo = `Revisa el precio de ${ml} ml (“${val(ml)}”)`;
      else precios[ml] = n;
    }
    if (malo) { error(malo); continue; }
    const existencia = numeroFlexible(val('ml'));
    if (existencia !== null && !(existencia >= 0 && existencia < 1e6)) { error(`Revisa la existencia (“${val('ml')}”)`); continue; }
    const nombre = val('nombre').replace(/\s+/g, ' ').slice(0, 100);
    const familiasTxt = val('familias');
    const familias = familiasTxt ? [...new Set(familiasTxt.split(/[;|/,]/).map((f) => f.trim()).filter(Boolean))].slice(0, 6) : null;
    const descripcion = val('descripcion').slice(0, 600);

    const clave = actual?.id ?? (codigo !== null ? `#${codigo}` : `fila${fila}`);
    if (vistos.has(clave)) { error(`Este perfume ya venía en la fila ${vistos.get(clave)}`); continue; }
    vistos.set(clave, fila);

    if (!actual) {
      if (nombre.length < 2) { error('Falta el nombre del perfume nuevo'); continue; }
      if (!(precios[ML_BASE] > 0)) { error(`Falta el precio de ${ML_BASE} ml de “${nombre}”`); continue; }
      const completos = Object.fromEntries(mls.map((ml) => [ml, precios[ml] ?? precioEn({ precioBase: precios[ML_BASE], precios: {} }, ml, tabla)]));
      plan.altas.push({
        fila, nombre, precios: completos, ...(codigo !== null ? { codigo } : {}), ...(existencia !== null ? { ml: existencia } : {}),
        campos: { nombre, genero: g ?? 'Unisex', familias: familias ?? [], descripcion, mas_vendido: top ?? false, activo: activo ?? true },
      });
      continue;
    }

    const campos: CamposPerfume = {};
    const detalles: string[] = [];
    if (codigo !== null && codigo !== actual.codigo) { campos.codigo = codigo; detalles.push(`Número: #${actual.codigo} → #${codigo}`); }
    if (nombre && nombre !== actual.nombre) {
      if (nombre.length < 2) { error('El nombre es muy corto'); continue; }
      campos.nombre = nombre; detalles.push(`Nombre: ${actual.nombre} → ${nombre}`);
    }
    if (g && g !== actual.genero) { campos.genero = g; detalles.push(`Para: ${actual.genero} → ${g}`); }
    if (familias && !igualesListas(familias, actual.familias)) { campos.familias = familias; detalles.push(`Familias: ${familias.join(', ')}`); }
    if (descripcion && descripcion !== actual.descripcion) { campos.descripcion = descripcion; detalles.push('Descripción nueva'); }
    if (activo !== null && activo !== actual.activo) { campos.activo = activo; detalles.push(activo ? 'Vuelve a la venta' : 'Sale de la venta'); }
    if (top !== null && top !== actual.mas_vendido) { campos.mas_vendido = top; detalles.push(top ? 'Marcado como más vendido' : 'Ya no es más vendido'); }
    let preciosNuevos: Record<number, number> | undefined;
    const cambiados = mls.filter((ml) => precios[ml] !== undefined && precios[ml] !== precioActual(actual!, ml));
    if (cambiados.length) {
      preciosNuevos = Object.fromEntries(mls.map((ml) => [ml, precios[ml] ?? precioActual(actual!, ml)]));
      if (!(preciosNuevos[ML_BASE] > 0)) { error(`El precio de ${ML_BASE} ml no puede ser $0`); continue; }
      for (const ml of cambiados) detalles.push(`${ml} ml: ${pesos(precioActual(actual, ml))} → ${pesos(preciosNuevos[ml])}`);
    }
    if (existencia !== null && existencia !== actual.ml)
      plan.conteos.push({ fila, id: actual.id, codigo: campos.codigo ?? actual.codigo, nombre: campos.nombre ?? actual.nombre, esperado: actual.ml, contado: existencia });
    if (detalles.length) plan.cambios.push({ fila, id: actual.id, codigo: actual.codigo, nombre: actual.nombre, campos, detalles, ...(preciosNuevos ? { precios: preciosNuevos } : {}) });
    else if (!(existencia !== null && existencia !== actual.ml)) plan.sinCambios++;
  }

  // Números repetidos: contra otra fila del archivo o contra un perfume que se queda con ese número.
  const tomados = new Map<number, string[]>();
  const nuevoCodigo = new Map(plan.cambios.map((x) => [x.id, x.campos.codigo]));
  for (const p of actuales) {
    const final = nuevoCodigo.get(p.id) ?? p.codigo;
    tomados.set(final, [...(tomados.get(final) ?? []), p.id]);
  }
  const quitar = new Set<number>();
  const vistosCodigo = new Map<number, number>();
  for (const x of [...plan.cambios.filter((c) => c.campos.codigo !== undefined).map((c) => ({ fila: c.fila, codigo: c.campos.codigo!, id: c.id as string | undefined })),
    ...plan.altas.filter((a) => a.codigo !== undefined).map((a) => ({ fila: a.fila, codigo: a.codigo!, id: undefined }))]) {
    const dueño = (tomados.get(x.codigo) ?? []).find((id) => id !== x.id);
    const otraFila = vistosCodigo.get(x.codigo);
    if (otraFila !== undefined) { quitar.add(x.fila); plan.errores.push({ fila: x.fila, mensaje: `El número #${x.codigo} también está en la fila ${otraFila}` }); }
    else if (dueño) { quitar.add(x.fila); const o = porId.get(dueño); plan.errores.push({ fila: x.fila, mensaje: `El número #${x.codigo} ya lo tiene ${o ? o.nombre : 'otro perfume'}` }); }
    vistosCodigo.set(x.codigo, x.fila);
  }
  if (quitar.size) {
    plan.cambios = plan.cambios.filter((c) => !quitar.has(c.fila));
    plan.altas = plan.altas.filter((a) => !quitar.has(a.fila));
    plan.conteos = plan.conteos.filter((c) => !quitar.has(c.fila));
  }
  plan.errores.sort((a, z) => a.fila - z.fila);
  return plan;
}
