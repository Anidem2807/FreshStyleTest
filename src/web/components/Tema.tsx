import { useState } from 'preact/hooks';
import { Icono } from './Icono';

// Interruptor discreto de tema: automático (sigue al celular) → claro → oscuro. Se guarda en el dispositivo.
export type Tema = 'auto' | 'claro' | 'oscuro';
const SIGUIENTE: Record<Tema, Tema> = { auto: 'claro', claro: 'oscuro', oscuro: 'auto' };
const TEXTO: Record<Tema, string> = { auto: 'Automático', claro: 'Claro', oscuro: 'Oscuro' };
const ICONO: Record<Tema, string> = { auto: 'tema', claro: 'tarde', oscuro: 'noche' };

function leer(): Tema {
  const t = document.documentElement.dataset.tema;
  return t === 'claro' || t === 'oscuro' ? t : 'auto';
}

export function aplicarTema(t: Tema) {
  const raiz = document.documentElement;
  if (t === 'auto') delete raiz.dataset.tema;
  else raiz.dataset.tema = t;
  try {
    if (t === 'auto') localStorage.removeItem('tema');
    else localStorage.setItem('tema', t);
  } catch { /* modo privado: solo para esta visita */ }
  // Color de la barra del navegador acorde al tema elegido.
  const oscuro = t === 'oscuro' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    if (t === 'auto') m.content = m.media.includes('dark') ? '#09090b' : '#ffffff';
    else m.content = oscuro ? '#09090b' : '#ffffff';
  });
}

export function TemaToggle({ conTexto = false }: { conTexto?: boolean }) {
  const [t, setT] = useState<Tema>(leer);
  const cambiar = () => {
    const n = SIGUIENTE[t];
    const ir = () => { aplicarTema(n); setT(n); };
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(ir);
    else ir();
  };
  return (
    <button type="button" class={`${conTexto ? '' : 'icon-btn '}tema-toggle tocable`} onClick={cambiar}
      aria-label={`Tema: ${TEXTO[t]}. Cambiar a ${TEXTO[SIGUIENTE[t]].toLowerCase()}`} title={`Tema: ${TEXTO[t]}`}>
      <Icono n={ICONO[t]} />{conTexto && <span>Tema: {TEXTO[t]}</span>}
    </button>
  );
}
