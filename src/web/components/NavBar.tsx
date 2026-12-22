import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { Icono } from './Icono';
import { Hoja } from './Hoja';
import { Marca } from './Marca';
import { pendientes } from '../pos/cola';
import { perfil } from '../api';
import { permisosDe } from '../../shared/tipos';

interface Destino { href: string; icono: string; texto: string; tecla: string; badge?: number; extra?: boolean }

/**
 * Navegación del equipo. En el teléfono es la barra inferior (4 destinos); en laptop se vuelve
 * barra lateral con todos los módulos y atajos de teclado (una letra, o ? para verlos).
 */
export function NavBar() {
  const { path, route } = useLocation();
  const [ayuda, setAyuda] = useState(false);
  const p = perfil.value;
  const puede = p ? permisosDe(p) : [];
  const n = pendientes.value;
  const destinos = ([
    { href: '/equipo', icono: 'inicio', texto: 'Inicio', tecla: 'h' },
    puede.includes('pos') && { href: '/equipo/vender', icono: 'bolsa', texto: 'Vender', tecla: 'v' },
    puede.includes('pos') && { href: '/equipo/ventas', icono: 'recibo', texto: 'Ventas', tecla: 's', badge: n },
    puede.includes('agenda') && { href: '/equipo/agenda', icono: 'calendario', texto: 'Agenda', tecla: 'a' },
    puede.includes('agenda') && { href: '/equipo/clientes', icono: 'clientes', texto: 'Clientes', tecla: 'l', extra: true },
    puede.includes('admin') && { href: '/equipo/catalogo', icono: 'frasco', texto: 'Catálogo', tecla: 'c', extra: true },
    puede.includes('inventario') && { href: '/equipo/inventario', icono: 'caja', texto: 'Inventario', tecla: 'i', extra: true },
    puede.includes('admin') && { href: '/equipo/finanzas', icono: 'grafica', texto: 'Finanzas', tecla: 'f', extra: true },
    puede.includes('admin') && { href: '/equipo/supervision', icono: 'ojo', texto: 'Supervisión', tecla: 'u', extra: true },
    puede.includes('admin') && { href: '/equipo/usuarios', icono: 'usuarios', texto: 'Equipo', tecla: 'e', extra: true },
    { href: '/equipo/cuenta', icono: 'candado', texto: 'Mi cuenta', tecla: 'm', extra: true },
  ].filter(Boolean) as Destino[]);

  // Atajos: una letra lleva a cada módulo, "/" enfoca la búsqueda y "?" muestra la lista.
  useEffect(() => {
    if (!p) return;
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
      if (e.key === '?') { e.preventDefault(); setAyuda(true); return; }
      if (e.key === '/') {
        const q = document.querySelector<HTMLInputElement>('main input[type="search"], main .busqueda input');
        if (q) { e.preventDefault(); q.focus(); }
        return;
      }
      const d = destinos.find((x) => x.tecla === e.key.toLowerCase());
      if (d && d.href !== path) { e.preventDefault(); route(d.href); }
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [p?.id, path, destinos.length]);

  if (!p) return null;
  const actual = (href: string) => path === href || (href !== '/equipo' && path.startsWith(href));
  return (
    <>
      <nav class="nav-bar" aria-label="Secciones">
        <a href="/equipo" class="nav-marca" aria-label="Somos Style, inicio"><Marca v="somos" tam="chica" giro={false} /></a>
        {destinos.map((d) => (
          <a key={d.href} href={d.href} class={`tocable ${d.extra ? 'extra' : ''}`} aria-current={actual(d.href) ? 'page' : undefined} aria-keyshortcuts={d.tecla}>
            <span class="ind">
              <Icono n={d.icono} />
              {!!d.badge && <span class="badge" aria-label={`${d.badge} por enviar`}>{d.badge}</span>}
            </span>
            <span class="txt">{d.href === '/equipo' ? <><span class="solo-tel">Más</span><span class="solo-esc">Inicio</span></> : d.texto}</span>
            <kbd>{d.tecla.toUpperCase()}</kbd>
          </a>
        ))}
        <button type="button" class="nav-atajos tocable" onClick={() => setAyuda(true)} aria-keyshortcuts="?"><Icono n="teclado" /><span class="txt">Atajos</span><kbd>?</kbd></button>
      </nav>
      <Hoja abierta={ayuda} onCerrar={() => setAyuda(false)} titulo="Atajos de teclado">
        <ul class="lista-atajos">
          {destinos.map((d) => <li key={d.href}><kbd>{d.tecla.toUpperCase()}</kbd><span>{d.texto}</span></li>)}
          <li><kbd>/</kbd><span>Buscar en la pantalla</span></li>
          <li><kbd>Esc</kbd><span>Cerrar ventana</span></li>
          <li><kbd>?</kbd><span>Ver esta lista</span></li>
        </ul>
      </Hoja>
    </>
  );
}
