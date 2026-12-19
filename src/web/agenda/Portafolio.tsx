import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { Cargando } from '../components/Barra';
import { Confirmar } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { prepararFoto, subirImagen } from '../components/foto';
import { toast } from '../components/toast';
import type { Servicio } from '../../shared/tipos';

// Portafolio de Snoop: sube fotos de sus cortes desde el celular; se ven en la página para reservar.
export interface FotoPortafolio { id: string; imagen: string; servicio_id: string | null; descripcion: string; activo: boolean; creado: string }

export function Portafolio() {
  const [fotos, setFotos] = useState<FotoPortafolio[] | null>(null);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [subiendo, setSubiendo] = useState<{ hechas: number; total: number } | null>(null);
  const [editar, setEditar] = useState<FotoPortafolio | null>(null);
  const [borrar, setBorrar] = useState<FotoPortafolio | null>(null);

  const cargar = () => api<FotoPortafolio[]>('/api/agenda/portafolio').then(setFotos).catch((e) => toast(e.message));
  useEffect(() => {
    cargar();
    api<Servicio[]>('/api/servicios').then(setServicios).catch(() => {});
  }, []);

  async function subir(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const archivos = [...(input.files ?? [])].slice(0, 12);
    input.value = '';
    if (!archivos.length) return;
    setSubiendo({ hechas: 0, total: archivos.length });
    let ok = 0;
    for (const [i, a] of archivos.entries()) {
      try {
        const nueva = await subirImagen<FotoPortafolio>('/api/agenda/portafolio', await prepararFoto(a, 1200));
        setFotos((l) => [nueva, ...(l ?? [])]);
        ok++;
      } catch (err) {
        toast((err as Error).message);
      }
      setSubiendo({ hechas: i + 1, total: archivos.length });
    }
    setSubiendo(null);
    if (ok) toast(ok === 1 ? 'Foto agregada' : `${ok} fotos agregadas`);
  }

  async function guardar(f: FotoPortafolio, cambios: Partial<FotoPortafolio>) {
    try {
      await api(`/api/agenda/portafolio/${f.id}`, { method: 'PATCH', json: cambios });
      setFotos((l) => l?.map((x) => (x.id === f.id ? { ...x, ...cambios } : x)) ?? null);
      setEditar((x) => (x && x.id === f.id ? { ...x, ...cambios } : x));
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function quitar(f: FotoPortafolio) {
    try {
      await api(`/api/agenda/portafolio/${f.id}`, { method: 'DELETE' });
      setFotos((l) => l?.filter((x) => x.id !== f.id) ?? null);
      setEditar(null);
      toast('Foto eliminada');
    } catch (e) {
      toast((e as Error).message);
    }
  }

  if (editar) {
    return (
      <div class="form">
        <img class="foto-editar" src={editar.imagen} alt={editar.descripcion || 'Foto de tu trabajo'} />
        <div class="campo">
          <span>Servicio</span>
          <div class="chips envolver">
            <button type="button" class="chip tocable" aria-pressed={!editar.servicio_id} onClick={() => guardar(editar, { servicio_id: null })}>
              {!editar.servicio_id && <Icono n="check" />}Ninguno
            </button>
            {servicios.map((s) => (
              <button key={s.id} type="button" class="chip tocable" aria-pressed={editar.servicio_id === s.id} onClick={() => guardar(editar, { servicio_id: s.id })}>
                {editar.servicio_id === s.id && <Icono n="check" />}{s.nombre}
              </button>
            ))}
          </div>
        </div>
        <label class="campo">
          <span>Descripción (opcional)</span>
          <input defaultValue={editar.descripcion} maxLength={140} placeholder="Degradado bajo con diseño" autocomplete="off"
            onBlur={(e) => e.currentTarget.value !== editar.descripcion && guardar(editar, { descripcion: e.currentTarget.value })} />
        </label>
        <label class="relleno">
          <span class="switch"><input type="checkbox" role="switch" checked={editar.activo} onChange={(e) => guardar(editar, { activo: e.currentTarget.checked })} /><span class="pista" /></span>
          <span>Se ve en la página de reservas</span>
        </label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button type="button" class="btn tocable" style="color:var(--error)" onClick={() => setBorrar(editar)}><Icono n="basura" /> Eliminar</button>
          <button type="button" class="btn filled tocable" onClick={() => setEditar(null)}>Listo</button>
        </div>
        <Confirmar abierta={!!borrar} titulo="¿Eliminar esta foto?" texto="Se quita del portafolio y de la página." peligro si="Eliminar" no="Conservar"
          onRespuesta={(ok) => { const f = borrar; setBorrar(null); if (ok && f) quitar(f); }} />
      </div>
    );
  }

  return (
    <>
      <p class="muted" style="margin:0">Tus clientes ven estas fotos al reservar. Tócala para ligarla a un servicio o quitarla.</p>
      <label class={`btn filled grande ancho tocable ${subiendo ? 'deshabilitado' : ''}`}>
        <Icono n="camara" /> {subiendo ? `Subiendo ${subiendo.hechas + 1 > subiendo.total ? subiendo.total : subiendo.hechas + 1} de ${subiendo.total}…` : 'Subir fotos'}
        <input type="file" accept="image/*" multiple class="sr" disabled={!!subiendo} onChange={subir} />
      </label>
      {!fotos && <Cargando />}
      {fotos && !fotos.length && <p class="vacio">Aún no hay fotos. Sube tus mejores cortes para que tus clientes se den un quemón.</p>}
      <div class="galeria">
        {fotos?.map((f) => (
          <button key={f.id} type="button" class={`tocable ${f.activo ? '' : 'oculta'}`} onClick={() => setEditar(f)}
            aria-label={`${f.descripcion || 'Foto'}${f.servicio_id ? `, ${servicios.find((s) => s.id === f.servicio_id)?.nombre ?? ''}` : ''}${f.activo ? '' : ', oculta'}`}>
            <img src={f.imagen} alt="" loading="lazy" decoding="async" />
            {!f.activo && <span class="marca"><Icono n="ojo" /></span>}
          </button>
        ))}
      </div>
    </>
  );
}
