import { useState } from 'preact/hooks';
import { Hoja, cerrarConAnimacion } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { pistasDe, preguntasDe } from './textosAyuda';
import type { ContextoAyuda, PasoAyuda } from './textosAyuda';

/** Botón "Ayuda" de la reserva. Nunca se abre solo: únicamente cuando el cliente lo toca. */
export function BotonAyuda({ paso, titulo, contexto }: { paso: PasoAyuda; titulo: string; contexto: ContextoAyuda }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <button type="button" class="btn tocable btn-ayuda" aria-haspopup="dialog" onClick={() => setAbierta(true)}><Icono n="ayuda" />Ayuda</button>
      <Hoja abierta={abierta} onCerrar={() => setAbierta(false)} titulo={titulo}
        pie={<button type="button" class="btn filled grande ancho tocable" onClick={(e) => cerrarConAnimacion(e.currentTarget.closest('dialog')!)}>Entendido</button>}>
        <ul class="ayuda-pistas">
          {pistasDe(paso, contexto).map((x) => <li key={x.texto}><Icono n={x.icono} /><span>{x.texto}</span></li>)}
        </ul>
        <section class="ayuda-dudas" aria-labelledby="ayuda-dudas-t">
          <h2 id="ayuda-dudas-t" class="title-s">Dudas comunes</h2>
          {preguntasDe(contexto).map((x) => (
            <details key={x.p} name="ayuda-dudas">
              <summary>{x.p}<Icono n="siguiente" /></summary>
              <p>{x.r}</p>
            </details>
          ))}
        </section>
      </Hoja>
    </>
  );
}
