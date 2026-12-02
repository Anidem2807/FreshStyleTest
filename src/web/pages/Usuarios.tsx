import { useEffect, useState } from 'preact/hooks';
import { api, perfil } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Icono } from '../components/Icono';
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

  async function permisoInventario(u: Usuario) {
    const tiene = u.permisos.includes('inventario');
    try {
      await api(`/api/usuarios/${u.id}`, { method: 'PATCH', json: { permisos: tiene ? u.permisos.filter((x) => x !== 'inventario') : [...u.permisos, 'inventario'] } });
      toast(tiene ? `${u.nombre} ya no hace inventario` : `${u.nombre} ahora puede hacer inventario`);
      cargar();
    } catch (err) {
      toast((err as Error).message);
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
    <main class="pantalla">
      <Barra titulo="Equipo" atras="/equipo" />
      <div class="contenido entra">
      {!lista ? (
        <Cargando />
      ) : (
        <div class="lista" style="margin-bottom:24px">
          {lista.map((u) => (
            <div class="item" key={u.id}>
              <div class="txt">
                <b>{u.nombre}</b>
                <small>{u.email} · {ROLES.find((r) => r[0] === u.rol)?.[1]}</small>
              </div>
              {u.rol !== 'admin' && (
                <button class="chip tocable" aria-pressed={u.permisos.includes('inventario')} onClick={() => permisoInventario(u)}
                  title="Permiso extra: contar inventario" aria-label={`Inventario para ${u.nombre}`}>
                  {u.permisos.includes('inventario') && <Icono n="check" />}Inventario
                </button>
              )}
              {u.id !== perfil.value?.id && (
                <button class="chip tocable" aria-pressed={u.activo} onClick={() => alternar(u)}>
                  {u.activo ? 'Activo' : 'Pausado'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <h2 class="title-m">Agregar persona</h2>
      <form class="form card" onSubmit={crear}>
        <label class="campo">
          <span>Nombre</span>
          <input name="nombre" autocomplete="off" autocapitalize="words" required />
        </label>
        <label class="campo">
          <span>Correo</span>
          <input name="email" type="email" inputMode="email" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} required />
        </label>
        <label class="campo">
          <span>Contraseña inicial (mínimo 8)</span>
          <input name="password" type="text" autocomplete="new-password" minLength={8} required />
        </label>
        <div class="segmentado" role="group" aria-label="Rol">
          {ROLES.map(([v, t]) => (
            <button type="button" key={v} class="tocable" aria-pressed={rol === v} onClick={() => setRol(v)}>
              {t}
            </button>
          ))}
        </div>
        {error && <p class="aviso error" role="alert">{error}</p>}
        <button class="btn filled grande ancho tocable" disabled={enviando}>
          {enviando ? 'Creando…' : 'Crear cuenta'}
        </button>
      </form>
      </div>
    </main>
  );
}
