// Snackbar M3: un mensaje a la vez, con acción opcional.
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string, accion?: { texto: string; fn: () => void }) {
  let el = document.getElementById('snackbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'snackbar';
    el.className = 'snackbar';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg }));
  if (accion) {
    const b = Object.assign(document.createElement('button'), { textContent: accion.texto, className: 'btn' });
    b.style.cssText = 'min-height:36px;padding:0 8px;color:var(--inverse-primary)';
    b.onclick = () => { accion.fn(); el!.classList.remove('ver'); };
    el.append(b);
  }
  el.classList.add('ver');
  clearTimeout(timer);
  timer = setTimeout(() => el!.classList.remove('ver'), accion ? 5000 : 2800);
}
