import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase, cargarPerfil, sesion } from '../api';
import { Barra } from '../components/Barra';
import { Icono } from '../components/Icono';
import { Marca } from '../components/Marca';
import { Captcha, MENSAJE_CAPTCHA, tokenCaptcha } from '../components/Captcha';
import { dispositivoConHuella, explicarFalla, huellaEncendida } from '../huella';

export function Entrar() {
  const { route } = useLocation();
  const [error, setError] = useState('');
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState<'' | 'clave' | 'huella'>('');
  const [conHuella, setConHuella] = useState(false);
  useEffect(() => {
    Promise.all([huellaEncendida(), dispositivoConHuella()]).then(([a, b]) => setConHuella(a && b));
  }, []);

  async function entrarConHuella() {
    setEnviando('huella');
    setError('');
    setNota('');
    try {
      const sb = await supabase();
      const pedir = async () => sb.auth.signInWithPasskey({ options: { captchaToken: (await tokenCaptcha()) || undefined } });
      let { data, error } = await pedir();
      if (error && /captcha/i.test(error.message)) ({ data, error } = await pedir());
      if (error || !data?.session) {
        const f = explicarFalla(error ?? {}, 'entrar');
        if (f.cancelado) setNota(f.mensaje);
        else setError(/captcha/i.test(error?.message ?? '') ? MENSAJE_CAPTCHA : f.mensaje);
        setEnviando('');
        return;
      }
      sesion.value = data.session;
      await cargarPerfil();
      route('/equipo');
    } catch {
      setError('No se pudo entrar con huella. Usa tu contraseña.');
      setEnviando('');
    }
  }

  async function enviar(e: Event) {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    setEnviando('clave');
    setError('');
    setNota('');
    try {
      const sb = await supabase();
      const entrar = async () => sb.auth.signInWithPassword({
        email: String(f.get('email')).trim(),
        password: String(f.get('password')),
        options: { captchaToken: (await tokenCaptcha()) || undefined },
      });
      let { data, error } = await entrar();
      // Token vencido o ya usado: se pide otro y se reintenta una vez sin que la persona haga nada.
      if (error && /captcha/i.test(error.message)) ({ data, error } = await entrar());
      if (error) throw new Error(
        error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos'
          : /captcha/i.test(error.message) ? MENSAJE_CAPTCHA
            : /rate limit|too many/i.test(error.message) ? 'Demasiados intentos. Espera unos minutos e intenta de nuevo.'
              : 'No se pudo entrar. Intenta de nuevo.');
      sesion.value = data.session;
      await cargarPerfil();
      route('/equipo');
    } catch (err) {
      setError((err as Error).message || 'No se pudo entrar');
      setEnviando('');
    }
  }

  return (
    <main class="pantalla sin-nav">
      <Barra titulo="Acceso del equipo" atras="/" />
      <div class="contenido entra" style="max-width:440px">
        <p style="text-align:center;margin:8px 0 24px"><Marca v="somos" /></p>
        <form class="form" onSubmit={enviar} aria-describedby={error ? 'err' : undefined}>
          <label class="campo">
            <span>Correo</span>
            <input name="email" type="email" autocomplete="username" inputMode="email" autocorrect="off" autocapitalize="none" spellcheck={false} enterKeyHint="next" required />
          </label>
          <label class="campo">
            <span>Contraseña</span>
            <input name="password" type="password" autocomplete="current-password" enterKeyHint="go" required minLength={8} />
          </label>
          <Captcha para="entrar" />
          {error && <p id="err" class="aviso error" role="alert">{error}</p>}
          <button class="btn filled grande ancho tocable" disabled={!!enviando}>
            {enviando === 'clave' ? 'Entrando…' : 'Entrar'}
          </button>
          {conHuella && (
            <button type="button" class="btn outlined grande ancho tocable" disabled={!!enviando} onClick={entrarConHuella}>
              <Icono n="huella" /> {enviando === 'huella' ? 'Entrando…' : 'Entrar con huella o Face ID'}
            </button>
          )}
          {nota && <p class="muted" role="status" style="margin:0">{nota}</p>}
        </form>
      </div>
    </main>
  );
}
