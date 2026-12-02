// Ripple M3 para cualquier elemento con la clase .tocable. Un solo listener para toda la app.
export function activarRipple() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element).closest?.('.tocable') as HTMLElement | null;
      if (!el || (el as HTMLButtonElement).disabled) return;
      const r = el.getBoundingClientRect();
      const d = Math.hypot(r.width, r.height) * 2;
      const s = document.createElement('span');
      s.className = 'ripple';
      s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left}px;top:${e.clientY - r.top}px`;
      el.append(s);
      s.addEventListener('animationend', () => s.remove(), { once: true });
    },
    { passive: true },
  );
}

export const vibrar = (ms = 10) => navigator.vibrate?.(ms);
