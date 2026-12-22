import { Fragment } from 'preact';
import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { Icono } from '../components/Icono';
import { useDeslizar, useSeguirDia } from '../components/deslizar';
import { dinero } from '../formato';
import { capital, diaCorto, diaLargo, diasVecinos, mesCorto, numDia, sePuedeElegir } from './util';
import type { DiaReserva } from './util';

// Reserva pública: tira de días arriba y, debajo, los horarios del día elegido (igual que la agenda del panel).
interface Props { dias: DiaReserva[]; dia: string; onDia: (dia: string) => void }

export function TiraDias({ dias, dia, onDia, onMes }: Props & { onMes: () => void }) {
  const tira = useRef<HTMLDivElement>(null);
  useSeguirDia(tira, [dia]);
  return (
    <section class="elegir-dia" aria-labelledby="elegir-dia-t">
      <div class="elegir-dia-cab">
        <h2 id="elegir-dia-t" class="title-s">Día</h2>
        <button type="button" class="btn tocable" onClick={onMes}><Icono n="calendario" />Ver mes</button>
      </div>
      <div class="dias dias-reserva" role="radiogroup" aria-labelledby="elegir-dia-t" ref={tira}>
        {dias.map((d, i) => (
          <Fragment key={d.dia}>
            {i > 0 && d.dia.endsWith('-01') && <span class="mes-dias" aria-hidden="true">{capital(mesCorto(d.dia))}</span>}
            <label class={`dia opcion tocable ${i === 0 ? 'hoy' : ''} ${d.lleno ? 'lleno' : ''}`}>
              <input type="radio" name="dia-tira" value={d.dia} disabled={!sePuedeElegir(d)} checked={dia === d.dia} onChange={() => onDia(d.dia)}
                aria-label={`${diaLargo(d.dia)}${d.libres ? `, ${d.libres} ${d.libres === 1 ? 'horario' : 'horarios'}` : d.lleno ? ', lleno, lista de espera' : ', sin lugar'}${d.precio !== undefined ? `, precio especial ${dinero(d.precio)}` : ''}`} />
              {d.precio !== undefined && sePuedeElegir(d) && <span class="marca-precio" aria-hidden="true">$</span>}
              <small>{i === 0 ? 'Hoy' : diaCorto(d.dia)}</small>
              <b>{numDia(d.dia)}</b>
              <span class="quedan">{d.lleno ? 'Lleno' : d.libres ? `${d.libres} ${d.libres === 1 ? 'libre' : 'libres'}` : ''}</span>
            </label>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

/** Lo del día elegido. Deslizar a los lados (o las flechas) pasa al día anterior o siguiente con lugar. */
export function ZonaDia({ dias, dia, onDia, detalle, children }: Props & { detalle: string; children: ComponentChildren }) {
  const zona = useRef<HTMLDivElement>(null);
  const { anterior, siguiente } = diasVecinos(dias, dia);
  useDeslizar(zona, { anterior: anterior ? () => onDia(anterior) : undefined, siguiente: siguiente ? () => onDia(siguiente) : undefined });
  return (
    <div class="deslizable zona-dia" ref={zona}>
      <div class="dia-elegido">
        <button type="button" class="icon-btn tocable" aria-label="Día anterior con lugar" disabled={!anterior} onClick={() => anterior && onDia(anterior)}><Icono n="siguiente" class="voltear" /></button>
        <div aria-live="polite">
          <h2 class="title-m">{diaLargo(dia)}</h2>
          <small class="muted">{detalle || '\u00a0'}</small>
        </div>
        <button type="button" class="icon-btn tocable" aria-label="Día siguiente con lugar" disabled={!siguiente} onClick={() => siguiente && onDia(siguiente)}><Icono n="siguiente" /></button>
      </div>
      {children}
      <p class="muted solo-tacto">Desliza a los lados para cambiar de día.</p>
    </div>
  );
}
