/** Calendario por mes (L a D). Cada día muestra cuántos lugares quedan, "Lleno" o se ve apagado si no se puede. */
export function Calendario({ dias, info, elegido, alElegir }: { dias: string[]; info: (d: string) => { libres: number; lleno?: boolean } | null; elegido?: string | null; alElegir: (d: string) => void }) {
  if (!dias.length) return null;
  const meses = new Map<string, string[]>();
  for (const d of dias) meses.set(d.slice(0, 7), [...(meses.get(d.slice(0, 7)) ?? []), d]);
  return (
    <div class="calendario">
      {[...meses.entries()].map(([mes, ds]) => {
        const primero = new Date(`${ds[0]}T12:00:00Z`);
        const hueco = (primero.getUTCDay() + 6) % 7; // lunes = 0
        const nombre = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(primero);
        return (
          <section aria-label={nombre}>
            <h3 class="cal-mes">{nombre}</h3>
            <div class="cal-rejilla" role="group">
              {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => <span class="cal-dia-sem" aria-hidden="true">{x}</span>)}
              {Array.from({ length: hueco }, () => <span />)}
              {ds.map((d) => {
                const i = info(d);
                const n = new Date(`${d}T12:00:00Z`).getUTCDate();
                const puede = !!i && (i.libres > 0 || !!i.lleno);
                return (
                  <button type="button" class={`cal-dia${i?.lleno && !i.libres ? ' lleno' : ''}`} disabled={!puede} aria-pressed={elegido === d} onClick={() => alElegir(d)}
                    aria-label={`${n}${i ? (i.libres ? `, ${i.libres} horarios` : i.lleno ? ', lleno' : '') : ', cerrado'}`}>
                    <b>{n}</b>
                    <small>{i ? (i.libres ? i.libres : i.lleno ? 'Lleno' : '') : ''}</small>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
