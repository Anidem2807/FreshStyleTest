import { effect } from '@preact/signals';
import { api, sesion } from './api';
import { diaEn } from '../shared/fechas';

const ULTIMA = 'ss.visita-catalogo';

/** Cuenta una visita al catálogo. El equipo con sesión abierta no cuenta. Si falla, el cliente no se entera. */
export function contarVisita(): () => void {
  let listo = false;
  // `sesion` es undefined mientras se revisa si hay sesión: se espera para no contar al equipo.
  return effect(() => {
    if (listo || sesion.value === undefined) return;
    listo = true;
    if (sesion.value) return;
    const hoy = diaEn(new Date());
    let nueva = false;
    try {
      nueva = localStorage.getItem(ULTIMA) !== hoy;
      if (nueva) localStorage.setItem(ULTIMA, hoy);
    } catch { /* sin almacenamiento: cuenta como visita, no como persona nueva */ }
    api('/api/visitas', { method: 'POST', json: { pagina: 'catalogo', nueva } }).catch(() => {});
  });
}
