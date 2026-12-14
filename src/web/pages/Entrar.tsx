import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { entrar, supabase } from '../api';
import { MarcaSoft, avisar } from '../components/ui';

export function Entrar() {
  const { route } = useLocation();
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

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
    await sb.auth.resetPasswordForEmail(correo.trim(), { redirectTo: `${location.origin}/entrar` });
    avisar('Si el correo existe, te llegará un enlace para cambiar tu contraseña');
  };

  return (
    <>
      <header class="barra-sup"><MarcaSoft /></header>
      <main class="pagina angosta">
        <h1 tabIndex={-1}>Entrar</h1>
        <p class="tenue">Para dueños y equipo de cada negocio.</p>
        <form class="columna mt" onSubmit={enviar}>
          <label class="campo">Correo<input type="email" autocomplete="username" value={correo} onInput={(e) => setCorreo((e.target as HTMLInputElement).value)} required /></label>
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
