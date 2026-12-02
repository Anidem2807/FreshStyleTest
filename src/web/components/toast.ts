let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add('ver');
  clearTimeout(timer);
  timer = setTimeout(() => el!.classList.remove('ver'), 2400);
}
