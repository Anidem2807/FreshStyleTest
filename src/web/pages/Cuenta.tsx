import { useRef, useState } from 'preact/hooks';
import { perfil, salir, sesion, supabase } from '../api';
import { cambiarClave, ErrorClave } from '../clave';
import { Barra } from '../components/Barra';
import { Captcha, MENSAJE_CAPTCHA, tokenCaptcha } from '../components/Captcha';
import { HuellaAcceso } from '../components/HuellaAcceso';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { NOMBRE_ROL } from '../../shared/tipos';

/** Mi cuenta: cada persona del equipo cambia su contraseña y administra su huella. */
export function Cuenta() {
  const p = perfil.value!;
  const correo = sesion.value?.user.email ?? '';
  return (
    <main class="pantalla">
      <Barra titulo="Mi cuenta" atras="/equipo" />
      <div class="contenido entra cuenta">
        <section class="cuenta-quien" aria-label="Tus datos">
          <span class="lead" aria-hidden="true"><Icono n="clientes" /></span>
          <span class="txt">
            <b>{p.nombre}</b>
            {correo && correo !== p.nombre && <small>{correo}</small>}
            <span class="insignias"><span class="insignia">{NOMBRE_ROL[p.rol]}</span></span>
          </span>
        </section>
        <CambiarClave correo={correo} admin={p.rol === 'admin'} />
        <HuellaAcceso />
        <section class="cuenta-salir">
          <button type="button" class="btn outlined ancho tocable" onClick={salir}><Icono n="salir" /> Cerrar sesión</button>
          <p class="muted nota">Se cierra en todos tus dispositivos.</p>
        </section>
      </div>
    </main>
  );
}

function CambiarClave({ correo, admin }: { correo: string; admin: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const [ver, setVer] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [falla, setFalla] = useState<ErrorClave | null>(null);
  const [lista, setLista] = useState('');
  const tipo = ver ? 'text' : 'password';

  async function enviar(e: Event) {
    e.preventDefault();
    if (ocupado) return;
    const f = e.currentTarget as HTMLFormElement;
    const d = new FormData(f);
    setOcupado(true);
    setFalla(null);
    setLista('');
    try {
      const { otrasCerradas } = await cambiarClave(await supabase(), String(d.get('actual')), String(d.get('nueva')), tokenCaptcha, MENSAJE_CAPTCHA);
      f.reset();
      setVer(false);
      setLista(otrasCerradas ? 'Contraseña cambiada. Se cerró tu sesión en tus otros dispositivos.' : 'Contraseña cambiada.');
      toast('Contraseña cambiada');
    } catch (err) {
      const x = err instanceof ErrorClave ? err : new ErrorClave('No se pudo cambiar tu contraseña. Revisa tu señal e intenta de nuevo.');
      setFalla(x);
      if (x.campo) form.current?.querySelector<HTMLInputElement>(`[name="${x.campo}"]`)?.focus();
    } finally {
      setOcupado(false);
    }
  }
  const alEscribir = () => { if (falla) setFalla(null); if (lista) setLista(''); };
  const mal = (campo: 'actual' | 'nueva') => (falla?.campo === campo ? { 'aria-invalid': true as const, 'aria-describedby': 'clave-error' } : campo === 'nueva' ? { 'aria-describedby': 'clave-ayuda' } : {});

  return (
    <form ref={form} class="form cuenta-clave" method="post" aria-labelledby="clave-t" onSubmit={enviar} onInput={alEscribir}>
      <h2 id="clave-t" class="title-s">Cambiar contraseña</h2>
      {/* Para que el administrador de contraseñas del celular actualice la cuenta correcta. */}
      <input type="email" name="email" autocomplete="username" value={correo} readOnly hidden />
      <label class="campo">
        <span>Contraseña actual</span>
        <input name="actual" type={tipo} autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck={false} enterKeyHint="next" required {...mal('actual')} />
      </label>
      <label class="campo">
        <span>Contraseña nueva</span>
        <input name="nueva" type={tipo} autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck={false} enterKeyHint="done" minLength={8} required {...mal('nueva')} />
        <small id="clave-ayuda" class="ayuda">Mínimo 8 caracteres.</small>
      </label>
      <button type="button" class="btn tocable cuenta-ver" aria-pressed={ver} onClick={() => setVer(!ver)}>
        <Icono n="ojo" /> {ver ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
      </button>
      <Captcha para="entrar" />
      {falla && <p id="clave-error" class="aviso error" role="alert">{falla.message}</p>}
      <p class="cuenta-listo" role="status">{lista}</p>
      <button class="btn filled grande ancho tocable" disabled={ocupado}>{ocupado ? 'Cambiando…' : 'Cambiar contraseña'}</button>
      <p class="muted nota">
        {admin ? <>¿No recuerdas la actual? Ponte una nueva desde <a href="/equipo/usuarios">Equipo</a>.</> : '¿No recuerdas la actual? Pídele al administrador que te ponga una nueva.'}
      </p>
    </form>
  );
}
