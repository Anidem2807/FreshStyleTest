import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { cargarYo, entrar, iniciarSesion, salir, sesion, supabase, yo } from '../api';
import { MarcaSoft, avisar, leerEnlaceAcceso } from '../components/ui';
import { AccesoRapido } from '../components/AccesoRapido';

export function Entrar() {
  const { route, query } = useLocation();
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [sinNegocio, setSinNegocio] = useState<string | null>(null);
  // Enlace de acceso compartido desde Equipo: /entrar#acceso=…
  const [enlace] = useState(leerEnlaceAcceso);
  const [otraSesion, setOtraSesion] = useState<string | null>(null);

  const entrarConEnlace = async () => {
    if (!enlace) return;
    setCargando(true);
    setError('');
    try {
      if (sesion.value) await salir();
      await entrar(enlace.c, enlace.p);
      history.replaceState(null, '', '/entrar');
      route('/panel', true);
    } catch (err) {
      setCorreo(enlace.c);
      setPassword(enlace.p);
      setOtraSesion(null);
      setError((err as Error).message);
      history.replaceState(null, '', '/entrar');
    } finally {
      setCargando(false);
    }
  };

  // Al volver de Google (o si ya hay sesión): al panel, o a crear negocio si la cuenta no tiene uno.
  useEffect(() => {
    iniciarSesion().then(async () => {
      if (enlace) {
        const actual = sesion.value?.user.email;
        if (actual && actual.toLowerCase() !== enlace.c.toLowerCase()) {
          if (!yo.value) await cargarYo();
          setOtraSesion(yo.value?.miembro.nombre ?? actual);
        } else if (actual) route('/panel', true);
        else entrarConEnlace();
        return;
      }
      if (!sesion.value) return;
      if (!yo.value) await cargarYo();
      if (yo.value) route('/panel', true);
      else setSinNegocio(sesion.value.user.email ?? 'tu cuenta');
    });
  }, [query.oauth]);

  const enviar = async (e: Event) => {
    e.preventDefault();
    setError('');
    setCargando(true);
    try {
      await entrar(correo.trim(), password);
      route('/panel');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCargando(false);
    }
  };

  const olvide = async () => {
    if (!/\S+@\S+\.\S+/.test(correo)) return setError('Escribe tu correo primero');
    const sb = await supabase();
    await sb.auth.resetPasswordForEmail(correo.trim(), { redirectTo: `${location.origin}/panel/ajustes` });
    avisar('Si el correo existe, te llegará un enlace para entrar y cambiar tu contraseña');
  };

  if (otraSesion && enlace)
    return (
      <>
        <header class="barra-sup"><MarcaSoft /></header>
        <main class="pagina angosta columna">
          <h1 tabIndex={-1}>Ya tienes una sesión abierta</h1>
          <p class="tenue">En este navegador entraste como <b>{otraSesion}</b>. Si sigues con el enlace, esa sesión se cierra y entras con la cuenta del enlace.</p>
          <button class="boton grande" disabled={cargando} onClick={entrarConEnlace}>{cargando ? 'Entrando…' : 'Entrar con el enlace'}</button>
          <button class="boton texto" onClick={() => { history.replaceState(null, '', '/entrar'); route('/panel', true); }}>Seguir como {otraSesion}</button>
          <p class="chico tenue">Tip: para probar el acceso de alguien de tu equipo sin perder tu sesión, abre el enlace en una ventana de incógnito.</p>
        </main>
      </>
    );

  if (sinNegocio)
    return (
      <>
        <header class="barra-sup"><MarcaSoft /></header>
        <main class="pagina angosta columna">
          <h1 tabIndex={-1}>Aún no tienes negocio</h1>
          <p class="tenue">Entraste como <b>{sinNegocio}</b>, pero esta cuenta no está en ningún negocio. Si te invitaron a un equipo, pide a quien administra que te dé acceso con este correo.</p>
          <a class="boton grande" href="/registro?google=1">Crear mi negocio con esta cuenta</a>
          <button class="boton texto" onClick={async () => { await salir(); setSinNegocio(null); }}>Usar otra cuenta</button>
        </main>
      </>
    );

  return (
    <>
      <header class="barra-sup"><MarcaSoft /></header>
      <main class="pagina angosta">
        <h1 tabIndex={-1}>Entrar</h1>
        <p class="tenue">Para dueños y equipo de cada negocio.</p>
        <div class="mt"><AccesoRapido alEntrar={() => route(yo.value ? '/panel' : '/entrar?oauth=1')} /></div>
        <form class="columna" onSubmit={enviar}>
          <label class="campo">Correo<input type="email" autocomplete="username webauthn" value={correo} onInput={(e) => setCorreo((e.target as HTMLInputElement).value)} required /></label>
          <label class="campo">Contraseña<input type="password" autocomplete="current-password" value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} required /></label>
          {error && <p class="error" role="alert">{error}</p>}
          <button class="boton grande tocable" disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
          <button type="button" class="boton texto" onClick={olvide}>Olvidé mi contraseña</button>
        </form>
        <p class="centro mt tenue">¿Aún no tienes cuenta? <a href="/registro">Crea tu negocio</a></p>
      </main>
    </>
  );
}
