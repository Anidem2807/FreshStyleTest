import { useLocation } from 'preact-iso';
import { Icono } from './Icono';
import { pendientes } from '../pos/cola';
import { perfil } from '../api';
import { PERMISOS } from '../../shared/tipos';

/** Barra de navegación inferior M3 para el equipo. */
export function NavBar() {
  const { path } = useLocation();
  const p = perfil.value;
  if (!p) return null;
  const puede = PERMISOS[p.rol];
  const n = pendientes.value;
  const destinos = [
    puede.includes('pos') && { href: '/equipo/vender', icono: 'bolsa', texto: 'Vender' },
    puede.includes('pos') && { href: '/equipo/ventas', icono: 'recibo', texto: 'Ventas', badge: n },
    puede.includes('agenda') && { href: '/equipo/agenda', icono: 'calendario', texto: 'Agenda' },
    { href: '/equipo', icono: 'inicio', texto: 'Más' },
  ].filter(Boolean) as { href: string; icono: string; texto: string; badge?: number }[];
  return (
    <nav class="nav-bar" aria-label="Secciones">
      {destinos.map((d) => (
        <a key={d.href} href={d.href} class="tocable" aria-current={path === d.href ? 'page' : undefined}>
          <span class="ind">
            <Icono n={d.icono} />
            {!!d.badge && <span class="badge" aria-label={`${d.badge} por enviar`}>{d.badge}</span>}
          </span>
          {d.texto}
        </a>
      ))}
    </nav>
  );
}
