import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { cargarYo, entrar, iniciarSesion, salir, sesion, supabase, yo } from '../api';
import { MarcaSoft, avisar } from '../components/ui';
import { AccesoRapido } from '../components/AccesoRapido';

export function Entrar() {
  const { route, query } = useLocation();
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [sinNegocio, setSinNegocio] = useState<string | null>(null);

  // Al volver de Google (o si ya hay sesión): al panel, o a crear negocio si la cuenta no tiene uno.
  useEffect(() => {
    iniciarSesion().then(async () => {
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
