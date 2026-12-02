import { useEffect, useState } from 'preact/hooks';
import { api, perfil } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { toast } from '../components/toast';
import type { Rol } from '../../shared/tipos';

interface Usuario {
  id: string;
  nombre: string;
  email: string | null;
  rol: Rol;
  punto_venta: string;
  activo: boolean;
}

const ROLES: [Rol, string][] = [
  ['vendedor', 'Vendedor'],
  ['barbero', 'Barbero'],
  ['admin', 'Admin'],
];

export function Usuarios() {
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [rol, setRol] = useState<Rol>('vendedor');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargar = () => api<Usuario[]>('/api/usuarios').then(setLista).catch((e) => setError(e.message));
  useEffect(() => void cargar(), []);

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
      cargar();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function alternar(u: Usuario) {
    try {
      await api(`/api/usuarios/${u.id}`, { method: 'PATCH', json: { activo: !u.activo } });
      toast(u.activo ? 'Acceso pausado' : 'Acceso activado');
      cargar();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <main class="pagina entrar-anim">
      <Barra titulo="Equipo" atras="/equipo" />
      {!lista ? (
        <Cargando />
      ) : (
        <div class="lista" style="margin-bottom:24px">
          {lista.map((u) => (
            <div class="fila" key={u.id}>
              <div class="txt">
                <b>{u.nombre}</b>
                <small>{u.email} · {ROLES.find((r) => r[0] === u.rol)?.[1]}</small>
              </div>
              {u.id !== perfil.value?.id && (
                <button class={`chip ${u.activo ? '' : 'off'}`} onClick={() => alternar(u)}>
                  {u.activo ? 'Activo' : 'Pausado'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <h2 style="font-size:17px">Agregar persona</h2>
      <form class="form tarjeta" onSubmit={crear}>
        <label class="campo">
          <span>Nombre</span>
          <input name="nombre" autocomplete="off" required />
        </label>
        <label class="campo">
          <span>Correo</span>
          <input name="email" type="email" inputMode="email" autocomplete="off" required />
        </label>
        <label class="campo">
          <span>Contraseña inicial (mínimo 8)</span>
          <input name="password" type="text" autocomplete="new-password" minLength={8} required />
        </label>
        <div class="segmentos" role="radiogroup" aria-label="Rol">
          {ROLES.map(([v, t]) => (
            <button type="button" key={v} role="radio" aria-checked={rol === v} class={rol === v ? 'on' : ''} onClick={() => setRol(v)}>
              {t}
            </button>
          ))}
        </div>
        {error && <p class="aviso error" role="alert">{error}</p>}
        <button class="btn primario ancho" disabled={enviando}>
          {enviando ? 'Creando…' : 'Crear cuenta'}
        </button>
      </form>
    </main>
  );
}
