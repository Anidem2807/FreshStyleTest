// Pista de desplazamiento horizontal (guía scrollability-affordance-hints): marca con clases qué
// borde tiene más contenido. Se usa en todos los navegadores: la versión con animación por scroll
// no interpolaba en Chromium y dejaba ambos desvanecidos siempre visibles.
const SELECTOR = '.chips, .dias';

export function activarPistasDeDesborde() {
  if (!('IntersectionObserver' in window)) return;
  const vistos = new WeakMap<Element, IntersectionObserver>();

  const observar = (fila: Element) => {
    vistos.get(fila)?.disconnect();
    const [primero, ultimo] = [fila.firstElementChild, fila.lastElementChild];
    if (!primero || !ultimo) return;
    const io = new IntersectionObserver(
      (entradas) => {
        for (const { target, intersectionRatio } of entradas) {
          if (target === primero) fila.classList.toggle('mas-inicio', intersectionRatio < 1);
          if (target === ultimo) fila.classList.toggle('mas-fin', intersectionRatio < 1);
        }
      },
      { root: fila, threshold: 1, rootMargin: '1px' },
    );
    io.observe(primero);
    if (ultimo !== primero) io.observe(ultimo);
    vistos.set(fila, io);
  };

  // Las filas aparecen y cambian con la navegación: se vuelven a observar al cambiar sus hijos.
  let pendiente = false;
  new MutationObserver(() => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => {
      pendiente = false;
      document.querySelectorAll(SELECTOR).forEach(observar);
    });
  }).observe(document.body, { childList: true, subtree: true });
}
