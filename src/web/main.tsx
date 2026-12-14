import { render } from 'preact';
import { LocationProvider, Router, Route, useLocation } from 'preact-iso';
import { useEffect } from 'preact/hooks';
import './estilos.css';
import { iniciarSesion } from './api';
import { activarRipple } from './components/ripple';
import { Toast } from './components/ui';
import { Portada } from './pages/Portada';
import { Registro } from './pages/Registro';
import { Entrar } from './pages/Entrar';
import { Reservar } from './pages/Reservar';
import { CitaCliente } from './pages/CitaCliente';
import { Ayuda } from './pages/Ayuda';
import { Terminos, Privacidad } from './pages/Legal';
import { Panel } from './panel/Panel';
import { prepararInstalacion } from './components/InstalarApp';
import { Admin } from './pages/Admin';

activarRipple();
iniciarSesion();

/** Lleva el foco al título al cambiar de pantalla (lectores de pantalla y teclado). */
function FocoAlCambiar() {
  const { path } = useLocation();
  useEffect(() => {
    scrollTo({ top: 0 });
    requestAnimationFrame(() => (document.querySelector('main h1') as HTMLElement | null)?.focus?.({ preventScroll: true }));
  }, [path]);
  return null;
}

const NoEncontrada = () => (
  <main class="pagina angosta vacio">
    <h1 tabIndex={-1}>Página no encontrada</h1>
    <a class="boton" href="/">Ir al inicio</a>
  </main>
);

// En el subdominio de un negocio (barberia.softservice.mx) la raíz es su página de reservas.
const base = document.querySelector<HTMLMetaElement>('meta[name="dominio-base"]')?.content;
const sub = base && location.hostname.endsWith(`.${base}`) ? location.hostname.slice(0, -base.length - 1) : null;

function App() {
  return (
    <LocationProvider>
      <FocoAlCambiar />
      <Router>
        {sub ? <Route path="/" component={() => <Reservar slugFijo={sub} />} /> : <Route path="/" component={Portada} />}
        <Route path="/registro" component={Registro} />
        <Route path="/entrar" component={Entrar} />
        <Route path="/ayuda" component={Ayuda} />
        <Route path="/terminos" component={Terminos} />
        <Route path="/privacidad" component={Privacidad} />
        <Route path="/n/:slug" component={Reservar} />
        <Route path="/n/:slug/:miembro" component={Reservar} />
        <Route path="/c/:token" component={CitaCliente} />
        <Route path="/admin" component={Admin} />
        <Route path="/panel" component={() => <Panel />} />
        <Route path="/panel/:seccion" component={({ seccion }: { seccion: string }) => <Panel seccion={seccion} />} />
        <Route default component={NoEncontrada} />
      </Router>
      <Toast />
    </LocationProvider>
  );
}

prepararInstalacion();
render(<App />, document.getElementById('app')!);
