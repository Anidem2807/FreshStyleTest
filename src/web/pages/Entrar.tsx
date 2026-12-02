import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase, cargarPerfil, sesion } from '../api';
import { Barra } from '../components/Barra';

export function Entrar() {
  const { route } = useLocation();
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: Event) {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    setEnviando(true);
    setError('');
    try {
      const sb = await supabase();
      const { data, error } = await sb.auth.signInWithPassword({
        email: String(f.get('email')).trim(),
        password: String(f.get('password')),
      });
      if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos' : error.message);
      sesion.value = data.session;
      await cargarPerfil();
      route('/equipo');
    } catch (err) {
      setError((err as Error).message || 'No se pudo entrar');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main class="pagina entrar-anim" style="max-width:440px">
      <Barra titulo="Acceso del equipo" atras="/" />
      <form class="form tarjeta" onSubmit={enviar}>
        <label class="campo">
          <span>Correo</span>
          <input name="email" type="email" autocomplete="username" inputMode="email" required />
        </label>
        <label class="campo">
          <span>Contraseña</span>
          <input name="password" type="password" autocomplete="current-password" required minLength={8} />
        </label>
        {error && <p class="aviso error" role="alert">{error}</p>}
        <button class="btn primario ancho" disabled={enviando}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
