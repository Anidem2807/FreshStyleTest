// Snackbar M3: un mensaje a la vez, con acción opcional.
// Va en la capa superior (popover) para verse también encima de hojas y diálogos abiertos.
let timer: ReturnType<typeof setTimeout> | undefined;
const conPopover = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;

function elemento() {
  let el = document.getElementById('snackbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'snackbar';
    el.className = 'snackbar';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    if (conPopover) el.popover = 'manual';
    document.body.append(el);
  }
  return el;
}

export function toast(msg: string, accion?: { texto: string; fn: () => void }) {
  const el = elemento();
  el.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg }));
  if (accion) {
    const b = Object.assign(document.createElement('button'), { textContent: accion.texto, className: 'btn' });
    b.style.cssText = 'min-height:36px;padding:0 8px;color:var(--inverse-primary)';
    b.onclick = () => { accion.fn(); ocultar(el); };
    el.append(b);
  }
  // Volver a abrirlo lo pone encima de la hoja que se haya abierto después.
  if (conPopover) {
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  }
  el.classList.remove('ver');
  void el.offsetWidth; // reinicia la animación de entrada aunque ya estuviera visible
  el.classList.add('ver');
  clearTimeout(timer);
  timer = setTimeout(() => ocultar(el), accion ? 5000 : 2800);
}

function ocultar(el: HTMLElement) {
  el.classList.remove('ver');
  setTimeout(() => { if (!el.classList.contains('ver') && conPopover && el.matches(':popover-open')) el.hidePopover(); }, 300);
}
