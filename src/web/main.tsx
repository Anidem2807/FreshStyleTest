import { render } from 'preact';
import { LocationProvider, Router, Route, useLocation } from 'preact-iso';
import { useEffect } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import './estilos.css';
import './pos.css';
import './agenda.css';
import './sobrio.css';
import './marca.css';
import './movimiento.css';
import { iniciarSesion, perfil, sesion } from './api';
import { Cargando } from './components/Barra';
import { NavBar } from './components/NavBar';
import { activarRipple } from './components/ripple';
import { activarPistasDeDesborde } from './components/desborde';
import { Inicio } from './pages/Inicio';
import { Entrar } from './pages/Entrar';
import { Equipo } from './pages/Equipo';
import { Cuenta } from './pages/Cuenta';
import { Usuarios } from './pages/Usuarios';
import { CatalogoAdmin } from './pages/CatalogoAdmin';
import { Reservar } from './agenda/Reservar';
import { Cita } from './agenda/Cita';
import { Lugar } from './agenda/Lugar';
import { AgendaPanel } from './agenda/Panel';
import { Clientes } from './pages/Clientes';
import { CatalogoPublico } from './pages/Catalogo';
import { Pronto } from './pages/Pronto';
import { Inventario } from './pages/Inventario';
import { Finanzas } from './pages/Finanzas';
import { Supervision } from './pages/Supervision';
import { Vender } from './pos/Vender';
import { Ventas } from './pos/Ventas';
import { iniciarSincronizacion } from './pos/cola';
import { atiendeCitas, type Rol } from '../shared/tipos';

activarRipple();
activarPistasDeDesborde();
iniciarSesion().then(() => iniciarSincronizacion());

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

/** Navegación con View Transitions: un fundido corto entre pantallas (si el navegador lo soporta). */
function TransicionesDeVista() {
  const { route } = useLocation();
  useEffect(() => {
    const alClic = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search) return;
      e.preventDefault();
      e.stopPropagation();
      const ir = () => {
        route(a.pathname + a.search);
        return new Promise((r) => setTimeout(r, 0)); // Preact pinta en una microtarea; esperamos a que termine.
      };
      if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        ir();
        return;
      }
      const t = document.startViewTransition(ir);
      // Mover el foco al título de la nueva pantalla para lectores de pantalla y teclado.
      t.finished.finally(() => (document.querySelector('main h1') as HTMLElement | null)?.focus?.({ preventScroll: true }));
      scrollTo({ top: 0 });
    };
    addEventListener('click', alClic, true);
    return () => removeEventListener('click', alClic, true);
  }, []);
  return null;
}

/** Pantalla del equipo: exige sesión y, si se indica, rol. Lleva la barra de navegación. */
function Protegida({ roles, permiso, children }: { roles?: Rol[]; permiso?: string; children: ComponentChildren }) {
  const { route } = useLocation();
  const s = sesion.value;
  const p = perfil.value;
  useEffect(() => {
    if (s === null) route('/entrar', true);
  }, [s]);
  if (s === undefined || (s && !p)) return <Cargando />;
  if (!s || !p) return null;
  const porPermiso = (!!permiso && !!p.permisos?.includes(permiso)) || (!!roles?.includes('barbero') && atiendeCitas(p));
  if (roles && !roles.includes(p.rol) && p.rol !== 'admin' && !porPermiso) return <Pronto titulo="Sin acceso" aviso="Esta sección no es para tu cuenta" texto="Si la necesitas, pídele acceso al administrador." atras="/equipo" />;
  return (
    <>
      {children}
      <NavBar />
    </>
  );
}

const equipo = (roles: Rol[] | undefined, el: () => preact.JSX.Element) => () => <Protegida roles={roles}>{el()}</Protegida>;

const REquipo = equipo(undefined, () => <Equipo />);
const RCuenta = equipo(undefined, () => <Cuenta />);
const RVender = equipo(['vendedor'], () => <Vender />);
const RVentas = equipo(['vendedor'], () => <Ventas />);
const RUsuarios = equipo(['admin'], () => <Usuarios />);
const RCatalogo = equipo(['admin'], () => <CatalogoAdmin />);
const RAgenda = equipo(['barbero'], () => <AgendaPanel />);
const RClientes = equipo(['barbero'], () => <Clientes />);
const RInventario = () => <Protegida roles={['admin']} permiso="inventario"><Inventario /></Protegida>;
const RFinanzas = equipo(['admin'], () => <Finanzas />);
const RSupervision = equipo(['admin'], () => <Supervision />);
const RNoEncontrada = () => <Pronto titulo="Página no encontrada" aviso="No encontramos esta página" texto="Revisa el enlace o vuelve al inicio." />;

function App() {
  return (
    <LocationProvider>
      <TransicionesDeVista />
      <Router>
        <Route path="/" component={Inicio} />
        <Route path="/catalogo" component={CatalogoPublico} />
        <Route path="/reservar" component={Reservar} />
        <Route path="/cita/:token" component={Cita} />
        <Route path="/lugar/:token" component={Lugar} />
        <Route path="/entrar" component={Entrar} />
        <Route path="/equipo" component={REquipo} />
        <Route path="/equipo/cuenta" component={RCuenta} />
        <Route path="/equipo/vender" component={RVender} />
        <Route path="/equipo/ventas" component={RVentas} />
        <Route path="/equipo/usuarios" component={RUsuarios} />
        <Route path="/equipo/catalogo" component={RCatalogo} />
        <Route path="/equipo/agenda" component={RAgenda} />
        <Route path="/equipo/clientes" component={RClientes} />
        <Route path="/equipo/inventario" component={RInventario} />
        <Route path="/equipo/finanzas" component={RFinanzas} />
        <Route path="/equipo/supervision" component={RSupervision} />
        <Route default component={RNoEncontrada} />
      </Router>
    </LocationProvider>
  );
}

render(<App />, document.getElementById('app')!);
