import { hora } from '../formato';

const FRANJAS = [
  { id: 'manana', nombre: 'Mañana', hasta: 12 },
  { id: 'tarde', nombre: 'Tarde', hasta: 18 },
  { id: 'noche', nombre: 'Noche', hasta: 24 },
] as const;

const horaLocal = (iso: string, zona: string) => Number(new Intl.DateTimeFormat('en-US', { timeZone: zona, hour: 'numeric', hourCycle: 'h23' }).format(new Date(iso)));

/** Horarios libres agrupados en Mañana / Tarde / Noche, con la primera hora destacada. */
export function HorasAgrupadas({ libres, zona, elegida, alElegir, destacarPrimera = true }: { libres: string[]; zona: string; elegida?: string | null; alElegir: (iso: string) => void; destacarPrimera?: boolean }) {
  if (!libres.length) return null;
  const grupos = FRANJAS.map((f, i) => ({ ...f, horas: libres.filter((iso) => { const h = horaLocal(iso, zona); return h < f.hasta && h >= (i ? FRANJAS[i - 1].hasta : 0); }) })).filter((g) => g.horas.length);
  return (
    <div class="columna horas-agrupadas">
      {destacarPrimera && (
        <button type="button" class="opcion primera-hora" aria-pressed={elegida === libres[0]} onClick={() => alElegir(libres[0])}>
          <span class="icono" aria-hidden="true">bolt</span>
          <span class="crece">La más próxima<br /><b>{hora(libres[0], zona)}</b></span>
        </button>
      )}
      {grupos.map((g) => (
        <section class="franja" aria-label={g.nombre}>
          <h3 class="franja-titulo">{g.nombre} <small class="tenue">{g.horas.length}</small></h3>
          <div class="horas" role="group" aria-label={`Horas de la ${g.nombre.toLowerCase()}`}>
            {g.horas.map((iso) => <button type="button" class="hora" aria-pressed={elegida === iso} onClick={() => alElegir(iso)}>{hora(iso, zona)}</button>)}
          </div>
        </section>
      ))}
    </div>
  );
}
