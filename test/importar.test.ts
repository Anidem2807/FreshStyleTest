import { describe, expect, it } from 'vitest';
// @ts-expect-error script .mjs sin tipos
import { convertir, dinero, leerCsv, presentacion, vendedor } from '../scripts/importar-sheets.mjs';

const VENTAS = `Folio,Fecha,Hora,Vendedor,Punto de venta,Productos,Piezas,Subtotal,Descuento,Total,Método de pago,Recibido,Cambio,Notas,Estado,Dispositivo,Registrado
,,,,,,,,,,,,,,,,
1 al 7 ene,,,,,,,,,,,,,,,,
FS270101-AAA-001,2027-01-01,9:05,BARBER,Otro,"1× Prueba 60 ml (rellenado)",1,"$230,00","$10,00","$220,00",Efectivo,S,,,Pagada,AAA,01/01/2027
`;
const DETALLE = `Folio,Fecha,Vendedor,Punto de venta,ID producto,Producto,Cantidad,Precio unitario,Importe,Estado,Presentación (ml),Envase rellenado,Desc. rellenado
FS270101-AAA-001,2027-01-01,BARBER,Otro,prueba,"Prueba 60 ml (rellenado)",1,"$230,00","$230,00",Pagada,,,
FS261231-BBB-001,2026-12-31,Cheje,Tianguis,1,"Estuche, regalo",2,"$50,00","$100,00",Pagada,,,
`;

describe('importar historial de Sheets', () => {
  it('limpia los datos sucios', () => {
    expect(dinero('$1.234,50')).toBe(1234.5);
    expect(dinero('$160,00')).toBe(160);
    expect(vendedor('BARBER')).toBe('Snoop');
    expect(vendedor('Cheje')).toBe('Cheke');
    expect(presentacion('Bharara King 35 ml (rellenado)')).toEqual({ ml: 35, rellenado: true });
  });

  it('omite encabezados de semana y une Ventas con Detalle', () => {
    const r = convertir(leerCsv(VENTAS), leerCsv(DETALLE));
    expect(r.ventas).toBe(2);
    expect(r.total).toBe(320);
    expect(r.porVendedor).toEqual({ Snoop: 220, Cheke: 100 });
    expect(r.sql).toContain("'2027-01-01T09:05:00-06:00'");
    expect(r.sql).not.toContain('1 al 7 ene');
    expect(r.sql).toMatch(/'Estuche, regalo', null::int/); // artículo libre
    expect(r.sql).toContain('null, null'); // "S" en Recibido no es monto
  });
});
