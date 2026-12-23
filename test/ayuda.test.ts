import { describe, expect, it } from 'vitest';
import { pistasDe, preguntasDe } from '../src/web/agenda/textosAyuda';

const texto = (l: { texto: string }[]) => l.map((x) => x.texto).join(' ');
const pago = (c: Parameters<typeof preguntasDe>[0]) => preguntasDe(c).find((x) => x.p === '¿Cuándo pago?')!.r;

describe('ayuda de la reserva', () => {
  it('solo explica lo que el cliente ve en el paso', () => {
    expect(texto(pistasDe(2))).not.toMatch(/con quién|“\$”/);
    expect(texto(pistasDe(2, { variosBarberos: true, precioEspecial: true }))).toMatch(/con quién.*“\$”/);
  });
  it('con el día lleno explica la lista de espera, no las horas', () => {
    expect(texto(pistasDe(3, { lleno: true }))).toMatch(/te avisamos/);
    expect(texto(pistasDe(3))).toMatch(/Toca la hora/);
  });
  it('el pago coincide con el anticipo configurado', () => {
    expect(pago({ anticipo: 'no' })).toMatch(/no tiene costo/);
    expect(pago({ anticipo: 'posible', montoAnticipo: 50 })).toMatch(/algunos casos.*50/);
    expect(pago({ anticipo: 'seguro', montoAnticipo: 50 })).toMatch(/anticipo de .*50/);
    expect(texto(pistasDe(4, { anticipo: 'seguro' }))).toMatch(/“Pagar”/);
  });
});
