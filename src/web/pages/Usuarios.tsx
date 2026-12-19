import { useEffect, useState } from 'preact/hooks';
import { api, perfil } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Icono } from '../components/Icono';
import { Confirmar, Hoja } from '../components/Hoja';
import { toast } from '../components/toast';
import type { Rol } from '../../shared/tipos';

interface Usuario {
  id: string;
  nombre: string;
  email: string | null;
  rol: Rol;
  punto_venta: string;
  activo: boolean;
  permisos: string[];
}

const ROLES: [Rol, string][] = [
  ['vendedor', 'Vendedor'],
  ['barbero', 'Barbero'],
  ['admin', 'Admin'],
];
const nombreRol = (r: Rol) => ROLES.find((x) => x[0] === r)?.[1] ?? r;

/** Cuentas creadas fuera de la app guardan el correo como nombre: se tratan como "sin nombre". */
const sinNombre = (u: Usuario) => !u.nombre.trim() || u.nombre.includes('@');
const mostrarNombre = (u: Usuario) => (sinNombre(u) ? 'Sin nombre' : u.nombre);
const iniciales = (u: Usuario) =>
  sinNombre(u) ? (u.email?.[0] ?? '?').toUpperCase() : u.nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const atiende = (u: Usuario) => u.rol === 'barbero' || u.permisos.includes('barbero');
const inventario = (u: Usuario) => u.rol === 'admin' || u.permisos.includes('inventario');

export function Usuarios() {
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [error, setError] = useState('');
  const [editarId, setEditarId] = useState<string | null>(null);
  const [nueva, setNueva] = useState(false);

  const cargar = () => api<Usuario[]>('/api/usuarios').then(setLista).catch((e) => setError(e.message));
  useEffect(() => void cargar(), []);
  const editar = lista?.find((u) => u.id === editarId) ?? null;

  return (
    <main class="pantalla">
      <Barra titulo="Equipo" atras="/equipo" />
      <div class="contenido entra">
        <p class="muted equipo-intro">Toca a una persona para cambiar su nombre, correo, rol, permisos o contraseña.</p>
        {error && !lista && <p class="aviso error" role="alert">{error}</p>}
        {!lista ? (
          !error && <Cargando />
        ) : (
          <ul class="lista equipo-lista">
            {lista.map((u) => (
              <li key={u.id}>
                <button type="button" class={`item persona tocable ${u.activo ? '' : 'pausada'}`} onClick={() => setEditarId(u.id)}>
                  <span class="lead" aria-hidden="true">{iniciales(u)}</span>
                  <span class="txt">
                    <b class={sinNombre(u) ? 'sin-nombre' : ''}>
                      {mostrarNombre(u)}
                      {u.id === perfil.value?.id && <span class="tu"> (tú)</span>}
                    </b>
                    <small class="correo">{u.email ?? 'Sin correo'}</small>
                    <span class="insignias">
                      <span class="insignia">{nombreRol(u.rol)}</span>
                      {u.rol !== 'barbero' && atiende(u) && <span class="insignia">Atiende citas</span>}
                      {u.rol !== 'admin' && u.permisos.includes('inventario') && <span class="insignia">Inventario</span>}
                      {!u.activo && <span class="insignia alerta">Pausado</span>}
                    </span>
                  </span>
                  <Icono n="siguiente" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div class="fab-fijo">
        <button type="button" class="fab primario tocable" onClick={() => setNueva(true)}>
          <Icono n="mas" /> Agregar persona
        </button>
      </div>

      <Hoja abierta={!!editar} titulo="Editar persona" onCerrar={() => setEditarId(null)}>
        {editar && <EditarPersona key={editar.id} u={editar} alCambiar={cargar} alBorrar={() => { setEditarId(null); cargar(); }} />}
      </Hoja>
      <Hoja abierta={nueva} titulo="Agregar persona" onCerrar={() => setNueva(false)}>
        <NuevaPersona alCrear={() => { setNueva(false); cargar(); }} />
      </Hoja>
    </main>
  );
}

function EditarPersona({ u, alCambiar, alBorrar }: { u: Usuario; alCambiar: () => void; alBorrar: () => void }) {
  const yo = u.id === perfil.value?.id;
  const [nombre, setNombre] = useState(sinNombre(u) ? '' : u.nombre);
  const [email, setEmail] = useState(u.email ?? '');
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [ascender, setAscender] = useState(false);
  const [borrar, setBorrar] = useState(false);

  async function cambiar(json: Record<string, unknown>, ok: string, que = 'x') {
    setOcupado(que);
    try {
      await api(`/api/usuarios/${u.id}`, { method: 'PATCH', json });
      toast(ok);
      alCambiar();
      return true;
    } catch (err) {
      toast((err as Error).message);
      return false;
    } finally {
      setOcupado('');
    }
  }

  const n = nombre.trim();
  const e = email.trim().toLowerCase();
  const datosCambiaron = (n && n !== u.nombre) || (e && e !== (u.email ?? ''));

  async function guardarDatos(ev: Event) {
    ev.preventDefault();
    const json: Record<string, unknown> = {};
    if (n && n !== u.nombre) json.nombre = n;
    if (e && e !== (u.email ?? '')) json.email = e;
    const ok = await cambiar(json, yo && json.email ? `Listo. Desde ahora entras con ${e}` : 'Datos guardados', 'datos');
    if (ok && json.nombre && yo && perfil.value) perfil.value = { ...perfil.value, nombre: n };
  }

  async function guardarClave(ev: Event) {
    ev.preventDefault();
    if (await cambiar({ password: clave }, `Contraseña cambiada. Dísela a ${n || 'la persona'}`, 'clave')) setClave('');
  }

  function elegirRol(r: Rol) {
    if (r === u.rol) return;
    if (u.rol === 'barbero' && r === 'admin') return setAscender(true);
    cambiar({ rol: r }, `Ahora es ${nombreRol(r).toLowerCase()}`, 'rol');
  }

  function alternarPermiso(p: 'barbero' | 'inventario') {
    const tiene = u.permisos.includes(p);
    const permisos = tiene ? u.permisos.filter((x) => x !== p) : [...u.permisos, p];
    const txt = p === 'barbero' ? (tiene ? 'Ya no recibe citas' : 'Ahora también atiende citas') : tiene ? 'Ya no hace inventario' : 'Ahora puede hacer inventario';
    cambiar({ permisos }, txt, p);
  }

  async function borrarCuenta() {
    setOcupado('borrar');
    try {
      await api(`/api/usuarios/${u.id}`, { method: 'DELETE' });
      toast('Cuenta borrada');
      alBorrar();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setOcupado('');
    }
  }

  return (
    <>
      <form class="grupo-edicion" onSubmit={guardarDatos}>
        <label class="campo">
          <span>Nombre</span>
          <input value={nombre} onInput={(ev) => setNombre(ev.currentTarget.value)} autocomplete="off" autocapitalize="words" placeholder="Cómo se llama" required />
        </label>
        <label class="campo">
          <span>Correo para entrar</span>
          <input value={email} onInput={(ev) => setEmail(ev.currentTarget.value)} type="email" inputMode="email" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} required />
        </label>
        {e !== (u.email ?? '') && e && <p class="muted nota">Entrará con el correo nuevo y la misma contraseña. No se manda correo de confirmación.</p>}
        <button class="btn filled ancho tocable" disabled={!datosCambiaron || !!ocupado}>{ocupado === 'datos' ? 'Guardando…' : 'Guardar nombre y correo'}</button>
      </form>

      <section class="grupo-edicion" aria-labelledby="rol-t">
        <h2 id="rol-t" class="title-s">Rol</h2>
        <div class="segmentado" role="group" aria-label="Rol">
          {ROLES.map(([v, t]) => (
            <button type="button" key={v} class="tocable" aria-pressed={u.rol === v} disabled={(yo && v !== 'admin') || !!ocupado} onClick={() => elegirRol(v)}>
              <Icono n="check" class="check" />{t}
            </button>
          ))}
        </div>
        {yo && <p class="muted nota">No puedes quitarte tu propio rol de administrador.</p>}
        {u.rol !== 'barbero' && (
          <label class="relleno">
            <span class="switch"><input type="checkbox" role="switch" checked={atiende(u)} disabled={!!ocupado} onChange={() => alternarPermiso('barbero')} /><span class="pista" /></span>
            <span>Atiende citas<small>Tiene horario y aparece al reservar</small></span>
          </label>
        )}
        {u.rol !== 'admin' && (
          <label class="relleno">
            <span class="switch"><input type="checkbox" role="switch" checked={inventario(u)} disabled={!!ocupado} onChange={() => alternarPermiso('inventario')} /><span class="pista" /></span>
            <span>Hace inventario<small>Puede contar y registrar entradas</small></span>
          </label>
        )}
      </section>

      <form class="grupo-edicion" onSubmit={guardarClave}>
        <h2 class="title-s">Contraseña</h2>
        <label class="campo">
          <span>Contraseña nueva (mínimo 8)</span>
          <input value={clave} onInput={(ev) => setClave(ev.currentTarget.value)} type="text" autocomplete="new-password" minLength={8} required />
        </label>
        <button class="btn outlined ancho tocable" disabled={clave.length < 8 || !!ocupado}>{ocupado === 'clave' ? 'Cambiando…' : 'Cambiar contraseña'}</button>
      </form>

      {!yo && (
        <section class="grupo-edicion" aria-labelledby="acc-t">
          <h2 id="acc-t" class="title-s">Acceso</h2>
          <label class="relleno">
            <span class="switch"><input type="checkbox" role="switch" checked={u.activo} disabled={!!ocupado} onChange={() => cambiar({ activo: !u.activo }, u.activo ? 'Acceso pausado' : 'Acceso activado', 'activo')} /><span class="pista" /></span>
            <span>Puede entrar<small>Al pausar, conserva su historial pero ya no entra</small></span>
          </label>
          <button type="button" class="btn ancho tocable peligro-texto" disabled={!!ocupado} onClick={() => setBorrar(true)}>
            <Icono n="basura" /> {ocupado === 'borrar' ? 'Borrando…' : 'Borrar cuenta'}
          </button>
        </section>
      )}

      <Confirmar abierta={ascender} titulo={`¿Hacer administrador a ${mostrarNombre(u)}?`} si="Hacer administrador" no="Cancelar"
        texto="Podrá ver finanzas, inventario y el equipo. Sigue siendo barbero: conserva su horario, sus citas y sus ventas."
        onRespuesta={(ok) => { setAscender(false); if (ok) cambiar({ rol: 'admin' }, 'Ahora es administrador y barbero', 'rol'); }} />
      <Confirmar abierta={borrar} peligro titulo={`¿Borrar la cuenta de ${mostrarNombre(u)}?`} si="Borrar" no="Cancelar"
        texto="Solo se puede si nunca vendió ni tuvo citas. Si ya tiene historial, mejor pausa su acceso."
        onRespuesta={(ok) => { setBorrar(false); if (ok) borrarCuenta(); }} />
    </>
  );
}

function NuevaPersona({ alCrear }: { alCrear: () => void }) {
  const [rol, setRol] = useState<Rol>('vendedor');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function crear(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    setEnviando(true);
    setError('');
    try {
      await api('/api/usuarios', {
        method: 'POST',
        json: { nombre: f.get('nombre'), email: f.get('email'), password: f.get('password'), rol },
      });
      form.reset();
      toast('Cuenta creada');
      alCrear();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form class="form" onSubmit={crear}>
      <label class="campo">
        <span>Nombre</span>
        <input name="nombre" autocomplete="off" autocapitalize="words" placeholder="Cómo se llama" required />
      </label>
      <label class="campo">
        <span>Correo para entrar</span>
        <input name="email" type="email" inputMode="email" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} placeholder="nombre@somosstyle.com" required />
      </label>
      <label class="campo">
        <span>Contraseña inicial (mínimo 8)</span>
        <input name="password" type="text" autocomplete="new-password" minLength={8} required />
      </label>
      <div class="segmentado" role="group" aria-label="Rol">
        {ROLES.map(([v, t]) => (
          <button type="button" key={v} class="tocable" aria-pressed={rol === v} onClick={() => setRol(v)}>
            <Icono n="check" class="check" />{t}
          </button>
        ))}
      </div>
      {error && <p class="aviso error" role="alert">{error}</p>}
      <button class="btn filled grande ancho tocable" disabled={enviando}>
        {enviando ? 'Creando…' : 'Crear cuenta'}
      </button>
    </form>
  );
}
