import { render } from 'preact';
import { LocationProvider, Router, Route, useLocation } from 'preact-iso';
import { useEffect } from 'preact/hooks';
import './estilos.css';
import { iniciarSesion, perfil, sesion } from './api';
import { Cargando } from './components/Barra';
import { Inicio } from './pages/Inicio';
import { Entrar } from './pages/Entrar';
import { Equipo } from './pages/Equipo';
import { Usuarios } from './pages/Usuarios';
import { CatalogoPublico } from './pages/Catalogo';
import { Pronto } from './pages/Pronto';
import type { Rol } from '../shared/tipos';

iniciarSesion();

/** Pantalla del equipo: exige sesión y, si se indica, rol. */
function Protegida({ roles, children }: { roles?: Rol[]; children: preact.ComponentChildren }) {
  const { route } = useLocation();
  const s = sesion.value;
  const p = perfil.value;
  useEffect(() => {
    if (s === null) route('/entrar', true);
  }, [s]);
  if (s === undefined || (s && !p)) return <Cargando />;
  if (!s || !p) return null;
  if (roles && !roles.includes(p.rol) && p.rol !== 'admin')
    return <Pronto titulo="Sin acceso" fase="cuenta de otro rol" atras="/equipo" />;
  return <>{children}</>;
}

const P = (props: { roles?: Rol[]; children: preact.ComponentChildren; path?: string }) => <Protegida roles={props.roles}>{props.children}</Protegida>;

function App() {
  return (
    <LocationProvider>
      <Router>
        <Route path="/" component={Inicio} />
        <Route path="/catalogo" component={CatalogoPublico} />
        <Route path="/reservar" component={() => <Pronto titulo="Reserva tu cita" fase="Fase 2" />} />
        <Route path="/entrar" component={Entrar} />
        <Route path="/equipo" component={() => <P><Equipo /></P>} />
        <Route path="/equipo/usuarios" component={() => <P roles={['admin']}><Usuarios /></P>} />
        <Route path="/equipo/vender" component={() => <P roles={['vendedor']}><Pronto titulo="Vender perfumes" fase="Fase 1" atras="/equipo" /></P>} />
        <Route path="/equipo/agenda" component={() => <P roles={['barbero']}><Pronto titulo="Agenda" fase="Fase 2" atras="/equipo" /></P>} />
        <Route path="/equipo/inventario" component={() => <P roles={['admin']}><Pronto titulo="Inventario" fase="Fase 3" atras="/equipo" /></P>} />
        <Route path="/equipo/finanzas" component={() => <P roles={['admin']}><Pronto titulo="Finanzas" fase="Fase 3" atras="/equipo" /></P>} />
        <Route default component={() => <Pronto titulo="Página no encontrada" fase="—" />} />
      </Router>
    </LocationProvider>
  );
}

render(<App />, document.getElementById('app')!);
