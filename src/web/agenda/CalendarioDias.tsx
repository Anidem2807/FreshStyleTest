import { useMemo } from 'preact/hooks';
import { diaSemana } from '../../shared/agenda';
import { dinero } from '../formato';
import { capital, diaLargo, numDia, sePuedeElegir } from './util';
import type { DiaReserva } from './util';

// Calendario de la reserva por mes, semanas de lunes a domingo. Se usa como paso y en la hoja "Ver mes".
const SEMANA_CORTA = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const fMes = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' });

export function CalendarioDias({ dias, dia, nombre, onDia }: { dias: DiaReserva[]; dia: string; nombre: string; onDia: (dia: string) => void }) {
  const meses = useMemo(() => {
    const m = new Map<string, (DiaReserva | null)[]>();
    for (const d of dias) {
      const k = d.dia.slice(0, 7);
      if (!m.has(k)) m.set(k, Array.from({ length: (diaSemana(d.dia) + 6) % 7 }, () => null));
      m.get(k)!.push(d);
    }
    return [...m.entries()].map(([k, celdas]) => ({ k, titulo: capital(fMes.format(new Date(`${k}-15T12:00:00Z`))), celdas }));
  }, [dias]);

  return (
    <>
      {meses.map(({ k, titulo, celdas }) => (
        <section key={k} class="mes" aria-label={titulo}>
          <h2 class="title-s">{titulo}</h2>
          <div class="calendario" role="radiogroup" aria-label={titulo}>
            {SEMANA_CORTA.map((s, i) => <span key={i} class="cab" aria-hidden="true">{s}</span>)}
            {celdas.map((d, i) =>
              d ? (
                <label key={d.dia} class={`celda opcion tocable ${d.lleno ? 'lleno' : ''} ${d.libres ? 'con-lugar' : ''}`}>
                  <input type="radio" name={nombre} value={d.dia} disabled={!sePuedeElegir(d)} checked={dia === d.dia} onClick={() => onDia(d.dia)}
                    aria-label={`${diaLargo(d.dia)}${d.libres ? `, ${d.libres} horarios` : d.lleno ? ', lleno, lista de espera' : ', sin lugar'}${d.precio !== undefined ? `, precio especial ${dinero(d.precio)}` : ''}`} />
                  {d.precio !== undefined && sePuedeElegir(d) && <span class="marca-precio" aria-hidden="true">$</span>}
                  <b>{numDia(d.dia)}</b>
                  <small>{d.lleno ? 'Lleno' : d.libres ? `${d.libres}` : ''}</small>
                </label>
              ) : <span key={`v${i}`} />,
            )}
          </div>
        </section>
      ))}
      <p class="muted leyenda-cal">El número es cuántos horarios quedan. “Lleno” te deja anotarte en la lista de espera.{dias.some((d) => d.precio !== undefined && sePuedeElegir(d)) ? ' “$” marca un día con precio especial.' : ''}</p>
    </>
  );
}
