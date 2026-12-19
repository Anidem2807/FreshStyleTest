import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { prepararFoto, subirImagen } from '../components/foto';
import { Barra, Cargando } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { dinero, numero } from '../formato';
import { buscarPerfumes } from '../../shared/busqueda';
import { precioEn } from '../../shared/precios';
import { cargarCatalogo, presentaciones, tabla } from '../pos/cola';
import { EtiquetaCatalogo } from '../pos/Etiquetas';
import { imprimirEtiquetas, soportaEtiquetas } from '../pos/etiquetas';
import { CatalogoArchivo } from './CatalogoArchivo';

// Catálogo de perfumes para el administrador: agregar, editar todo, foto desde el celular y quitar de la venta.
interface PerfumeAdmin {
  id: string; codigo: number; nombre: string; descripcion: string; genero: 'Hombre' | 'Mujer' | 'Unisex'; familias: string[];
  imagen: string | null; mas_vendido: boolean; precio_base: number; precios: Record<number, number>; activo: boolean;
}
type Filtro = 'venta' | 'fuera' | 'todos';

const precioDe = (p: Pick<PerfumeAdmin, 'precio_base' | 'precios'>, ml: number) => precioEn({ precioBase: p.precio_base, precios: p.precios }, ml, tabla.value);

const subirFoto = (id: string, foto: Blob) =>
  subirImagen<{ imagen: string }>(`/api/admin/perfumes/${encodeURIComponent(id)}/foto`, foto).then((d) => d.imagen);

export function CatalogoAdmin() {
  const [lista, setLista] = useState<PerfumeAdmin[] | null>(null);
  const [familias, setFamilias] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('venta');
  const [editando, setEditando] = useState<PerfumeAdmin | 'nuevo' | null>(null);
  const [error, setError] = useState('');
  const [archivo, setArchivo] = useState(false);

  const cargar = () =>
    api<{ perfumes: PerfumeAdmin[]; familias: string[] }>('/api/admin/perfumes')
      .then((r) => { setLista(r.perfumes); setFamilias(r.familias); })
      .catch((e) => setError(e.message));
  useEffect(() => { cargar(); void cargarCatalogo(); }, []);

  const visibles = useMemo(() => {
    const base = (lista ?? []).filter((p) => (filtro === 'todos' ? true : filtro === 'venta' ? p.activo : !p.activo));
    return buscarPerfumes(base as never[], q) as unknown as PerfumeAdmin[];
  }, [lista, q, filtro]);

  async function alternar(p: PerfumeAdmin) {
    const activo = !p.activo;
    setLista((l) => l!.map((x) => (x.id === p.id ? { ...x, activo } : x)));
    try {
      await api(`/api/admin/perfumes/${encodeURIComponent(p.id)}`, { method: 'PATCH', json: { activo } });
      toast(activo ? `#${p.codigo} vuelve a la venta` : `#${p.codigo} fuera de venta`, {
        texto: 'Deshacer', fn: () => alternar({ ...p, activo }),
      });
      void cargarCatalogo();
    } catch (e) {
      setLista((l) => l!.map((x) => (x.id === p.id ? { ...x, activo: p.activo } : x)));
      toast((e as Error).message);
    }
  }

  const cuenta = (f: Filtro) => (lista ?? []).filter((p) => (f === 'todos' ? true : f === 'venta' ? p.activo : !p.activo)).length;

  return (
    <main class="pantalla">
      <Barra titulo="Catálogo" atras="/equipo">
        <button type="button" class="icon-btn tocable" aria-label="Importar o exportar catálogo" title="Importar o exportar" onClick={() => setArchivo(true)}><Icono n="sync" /></button>
      </Barra>
      <div class="contenido">
        <div class="cabecera-pos" style="top:calc(64px + var(--safe-t));padding-top:8px">
          <search>
            <form class="busqueda" role="search" onSubmit={(e) => e.preventDefault()}>
              <Icono n="buscar" />
              <label class="sr" for="qa">Buscar perfume</label>
              <input id="qa" type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Número o nombre"
                autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} enterKeyHint="search" />
              {q && <button type="button" class="icon-btn tocable" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icono n="x" /></button>}
            </form>
          </search>
          <div class="segmentado compacto" role="group" aria-label="Mostrar">
            {([['venta', 'En venta'], ['fuera', 'Fuera'], ['todos', 'Todos']] as const).map(([f, t]) => (
              <button key={f} type="button" class="tocable" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
                <Icono n="check" class="check" />{t} {lista ? `(${cuenta(f)})` : ''}
              </button>
            ))}
          </div>
        </div>
        {error && <p class="aviso error">{error}</p>}
        {!lista && !error && <Cargando />}
        <div class="lista" style="margin-top:8px">
          {visibles.map((p) => (
            <div key={p.id} class={`item fila-perfume ${p.activo ? '' : 'apagado'}`}>
              <button type="button" class="tocable abrir" onClick={() => setEditando(p)} aria-label={`Editar ${p.nombre}`}>
                <img src={p.imagen || '/icon-192.png'} alt="" loading="lazy" decoding="async" width="48" height="60" />
                <span class="txt">
                  <b>#{p.codigo} {p.nombre}</b>
                  <small>{p.genero} · 35 ml {dinero(p.precio_base)}{p.mas_vendido ? ' · Top' : ''}</small>
                </span>
              </button>
              <label class="switch" title={p.activo ? 'A la venta' : 'Fuera de venta'}>
                <input type="checkbox" role="switch" checked={p.activo} onChange={() => alternar(p)} aria-label={`${p.nombre} a la venta`} />
                <span class="pista" />
              </label>
            </div>
          ))}
        </div>
        {lista && !visibles.length && <p class="vacio">{q ? `Ningún perfume coincide con “${q}”.` : 'No hay perfumes aquí.'}</p>}
      </div>

      <button type="button" class="fab primario fab-fijo tocable" onClick={() => setEditando('nuevo')}>
        <Icono n="mas" /> Agregar perfume
      </button>

      <Hoja abierta={archivo} onCerrar={() => setArchivo(false)} titulo="Importar o exportar">
        {archivo && <CatalogoArchivo onListo={() => { setArchivo(false); cargar(); void cargarCatalogo(); }} />}
      </Hoja>

      <Hoja abierta={!!editando} onCerrar={() => setEditando(null)} titulo={editando === 'nuevo' ? 'Nuevo perfume' : editando ? `#${editando.codigo} ${editando.nombre}` : ''}>
        {editando && (
          <Editor
            key={editando === 'nuevo' ? 'nuevo' : editando.id}
            p={editando === 'nuevo' ? null : editando}
            familias={familias}
            onListo={(msg, nuevo) => {
              // Al dar de alta se ofrece imprimir su etiqueta; el perfume ya quedó guardado pase lo que pase.
              if (nuevo && soportaEtiquetas)
                toast(`${msg}: #${nuevo.codigo}`, {
                  texto: 'Imprimir etiqueta',
                  fn: () => void imprimirEtiquetas([{ ...nuevo, ml: null, estilo: 'codigo' }], { folio: `cat-${nuevo.codigo}`, elegir: true }),
                });
              else toast(nuevo ? `${msg}: #${nuevo.codigo}` : msg);
              setEditando(null); cargar(); void cargarCatalogo();
            }}
          />
        )}
      </Hoja>
    </main>
  );
}

function Editor({ p, familias, onListo }: { p: PerfumeAdmin | null; familias: string[]; onListo: (msg: string, nuevo?: { codigo: number; nombre: string }) => void }) {
  const pres = presentaciones.value;
  const [genero, setGenero] = useState(p?.genero ?? 'Hombre');
  const [fams, setFams] = useState<string[]>(p?.familias ?? []);
  const [precios, setPrecios] = useState<Record<number, string>>(() =>
    Object.fromEntries(pres.map((pr) => [pr.ml, p ? String(precioDe(p, pr.ml)) : ''])),
  );
  const [foto, setFoto] = useState<Blob | null>(null);
  const [vista, setVista] = useState<string | null>(p?.imagen ?? null);
  const [guardando, setGuardando] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (vista?.startsWith('blob:')) URL.revokeObjectURL(vista); }, [vista]);

  // Al escribir el precio de 35 ml en un perfume nuevo, se sugieren los otros tamaños con la tabla general.
  function cambiarPrecio(ml: number, v: string) {
    setPrecios((prev) => {
      const sig = { ...prev, [ml]: v };
      if (ml === 35 && numero(v) > 0)
        for (const pr of pres) if (pr.ml !== 35 && (!p || prev[pr.ml] === '' || Number(prev[pr.ml]) === precioDe({ precio_base: numero(prev[35]), precios: {} }, pr.ml)))
          sig[pr.ml] = String(precioDe({ precio_base: numero(v), precios: {} }, pr.ml));
      return sig;
    });
  }

  async function elegirFoto(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const b = await prepararFoto(f);
      setFoto(b);
      setVista(URL.createObjectURL(b));
    } catch {
      toast('No se pudo leer esa imagen');
    }
  }

  async function guardar(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    const datos = {
      nombre: String(f.get('nombre')),
      descripcion: String(f.get('descripcion') ?? ''),
      genero,
      familias: fams,
      mas_vendido: f.get('top') === 'on',
      precios: Object.fromEntries(Object.entries(precios).map(([ml, v]) => [ml, numero(v)])),
      ...(p ? { codigo: Number(f.get('codigo')) } : {}),
    };
    setGuardando(true);
    try {
      let id = p?.id;
      let nuevo: { codigo: number; nombre: string } | undefined;
      if (p) await api(`/api/admin/perfumes/${encodeURIComponent(p.id)}`, { method: 'PATCH', json: datos });
      else {
        const r = await api<{ id: string; codigo: number }>('/api/admin/perfumes', { method: 'POST', json: datos });
        id = r.id;
        if (r.codigo) nuevo = { codigo: r.codigo, nombre: datos.nombre };
      }
      if (foto && id) await subirFoto(id, foto);
      onListo(p ? 'Cambios guardados' : 'Perfume agregado', nuevo);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form class="form" onSubmit={guardar}>
      <div class="foto-editor">
        <img src={vista || '/icon-192.png'} alt="" />
        <input ref={archivo} type="file" accept="image/*" class="sr" id="foto" onChange={elegirFoto} />
        <label for="foto" class="btn tonal tocable"><Icono n="compartir" /> {vista ? 'Cambiar foto' : 'Subir foto'}</label>
      </div>
      <div class={p ? 'fila-num' : ''}>
        {p && (
          <label class="campo">
            <span>Número</span>
            <input name="codigo" required inputMode="numeric" pattern="[0-9]+" defaultValue={String(p.codigo)} autocomplete="off" />
          </label>
        )}
        <label class="campo">
          <span>Nombre</span>
          <input name="nombre" required minLength={2} maxLength={100} defaultValue={p?.nombre} placeholder="Sauvage Elixir (Dior)" autocomplete="off" autoFocus={!p} />
        </label>
      </div>
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Para</legend>
        <div class="segmentado compacto" role="group">
          {(['Hombre', 'Mujer', 'Unisex'] as const).map((g) => (
            <button key={g} type="button" class="tocable" aria-pressed={genero === g} onClick={() => setGenero(g)}><Icono n="check" class="check" />{g}</button>
          ))}
        </div>
      </fieldset>
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Familias</legend>
        <div class="chips" style="flex-wrap:wrap;overflow:visible;margin:0;padding:0">
          {[...new Set([...familias, ...fams])].map((fa) => (
            <button key={fa} type="button" class="chip tocable" aria-pressed={fams.includes(fa)}
              onClick={() => setFams((l) => (l.includes(fa) ? l.filter((x) => x !== fa) : [...l, fa]))}>
              {fams.includes(fa) && <Icono n="check" />}{fa}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="campo" style="border:0;padding:0;margin:0">
        <legend class="label-l muted" style="margin-bottom:8px">Precios</legend>
        <div class="precios-editor">
          {pres.map((pr) => (
            <label class="campo" key={pr.ml}>
              <span>{pr.ml} ml</span>
              <input inputMode="decimal" required={pr.ml === 35} value={precios[pr.ml]} placeholder="$" autocomplete="off"
                onInput={(e) => cambiarPrecio(pr.ml, e.currentTarget.value)} />
            </label>
          ))}
        </div>
        <small class="ayuda">Al poner el de 35 ml se sugieren los demás con tu tabla de precios. Puedes cambiarlos.</small>
      </fieldset>
      <label class="campo">
        <span>Descripción</span>
        <textarea name="descripcion" maxLength={600} defaultValue={p?.descripcion} placeholder="Notas, para qué ocasión, duración…" />
      </label>
      <label class="relleno">
        <span class="switch"><input type="checkbox" role="switch" name="top" defaultChecked={p?.mas_vendido} /><span class="pista" /></span>
        <span>Más vendido<small style="color:var(--on-surface-variant);font-weight:400">Sale primero en el filtro “Más vendidos”</small></span>
      </label>
      {p && <EtiquetaCatalogo codigo={p.codigo} nombre={p.nombre} />}
      <button class="btn filled grande ancho tocable" disabled={guardando}>{guardando ? 'Guardando…' : p ? 'Guardar cambios' : 'Agregar al catálogo'}</button>
    </form>
  );
}
