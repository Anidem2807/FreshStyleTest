import { useState } from 'preact/hooks';
import { api, cargarYo, supabase, yo } from '../api';
import { BotonInstalar } from '../components/InstalarApp';
import { BotonPasskey } from '../components/BotonPasskey';
import { Icono, Qr, avisar, compartir } from '../components/ui';
import { PreferenciasAvisos } from './Equipo';

export function MiPerfil() {
  const { negocio, miembro } = yo.value!;
  const [f, setF] = useState(miembro);
  const url = `${location.origin}/n/${negocio.slug}${f.slug ? `/${f.slug}` : ''}`;
  const guardar = async () => {
    try {
      await api(`/api/p/equipo/${miembro.id}`, { method: 'PUT', json: { nombre: f.nombre, bio: f.bio, telefono: f.telefono, correo: f.correo, slug: f.slug, avisos: f.avisos } });
      await cargarYo();
      avisar('Guardado');
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  return (
    <div class="columna">
      <h1 tabIndex={-1}>Mi perfil</h1>
      <div class="secciones">
      <section class="tarjeta columna" style={{ justifyItems: 'start' }} data-tour="mi-enlace">
        <h3>Mi enlace personal</h3>
        <p class="tenue chico" style={{ margin: 0 }}>Tus clientes ven solo tus horarios. Si estás lleno, les mostramos a tus compañeros con lugar.</p>
        <code class="chico" style={{ wordBreak: 'break-all' }}>{url}</code>
        <button class="boton tocable" onClick={() => compartir(url, f.nombre)}><Icono n="share" /> Compartir</button>
        <Qr texto={url} />
      </section>
      <section class="tarjeta columna">
        <label class="campo">Nombre<input value={f.nombre} onInput={set('nombre')} /></label>
        <label class="campo">Enlace<input value={f.slug ?? ''} onInput={set('slug')} /></label>
        <label class="campo">Presentación<textarea value={f.bio ?? ''} onInput={set('bio')} maxLength={300} /></label>
        <div class="fila" style={{ flexWrap: 'nowrap' }}>
          <label class="campo crece">Teléfono<input type="tel" inputMode="tel" placeholder="10 dígitos" value={f.telefono ?? ''} onInput={set('telefono')} /></label>
          <label class="campo crece">Correo para avisos<input type="email" value={f.correo ?? ''} onInput={set('correo')} /></label>
        </div>
      </section>
      <section class="tarjeta columna" data-tour="mis-avisos">
        <h3>Qué avisos quiero recibir</h3>
        <PreferenciasAvisos valor={f.avisos} alCambiar={(a) => setF({ ...f, avisos: a })} />
      </section>
      <button class="boton grande" onClick={guardar}>Guardar</button>
      </div>
      <section class="tarjeta columna">
        <BotonPasskey />
        <BotonInstalar />
        <label class="campo">Nueva contraseña<input id="nueva-pass" type="password" autocomplete="new-password" minLength={8} /></label>
        <button class="boton tonal" onClick={async () => { const p = (document.getElementById('nueva-pass') as HTMLInputElement).value; if (p.length < 8) return avisar('Mínimo 8 caracteres'); const { error } = await (await supabase()).auth.updateUser({ password: p }); avisar(error ? 'No se pudo cambiar' : 'Contraseña cambiada'); }}>Cambiar contraseña</button>
      </section>
    </div>
  );
}
