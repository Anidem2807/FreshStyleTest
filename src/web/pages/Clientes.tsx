import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, sesion } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { FichaCliente } from '../agenda/Panel';
import { diaLargoDe } from '../agenda/util';
import { formatoTelefono, telefonoWhatsApp } from '../../shared/telefono';

// Directorio de clientes de la barbería: buscar, ver ficha (historial, notas, lealtad, anticipo), alta, edición y exportar.
interface Cliente {
  id: string; nombre: string; telefono: string; email: string | null; anticipo: 'siempre' | 'nunca' | null; sin_correos: boolean; creado: string;
  visitas: number; faltas: number; gastado: number; ultima: string | null; proxima: string | null;
}

type Filtro = 'todos' | 'frecuentes' | 'nuevos' | 'faltas' | 'proxima';
const FILTROS: [Filtro, string][] = [['todos', 'Todos'], ['frecuentes', 'Frecuentes'], ['nuevos', 'Nuevos'], ['faltas', 'Con faltas'], ['proxima', 'Con cita']];
const pasa: Record<Filtro, (c: Cliente) => boolean> = {
  todos: () => true,
  frecuentes: (c) => c.visitas >= 3,
  nuevos: (c) => c.visitas === 0,
  faltas: (c) => c.faltas > 0,
  proxima: (c) => !!c.proxima,
};
type Orden = 'nombre' | 'reciente' | 'visitas' | 'gastado';
const ORDEN: Record<Orden, string> = { nombre: 'A–Z', reciente: 'Última visita', visitas: 'Más visitas', gastado: 'Más gasto' };

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const iniciales = (n: string) => n.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const haceCuanto = (iso: string) => {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return d < 1 ? 'hoy' : d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : d < 365 ? `hace ${Math.round(d / 30)} ${Math.round(d / 30) === 1 ? 'mes' : 'meses'}` : 'hace más de un año';
};

export function Clientes() {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [orden, setOrden] = useState<Orden>('nombre');
  const [abierto, setAbierto] = useState<Cliente | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [editando, setEditando] = useState(false);
  const [bajando, setBajando] = useState(false);

  const cargar = () => api<{ clientes: Cliente[] }>('/api/agenda/clientes').then((r) => { setLista(r.clientes); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);

  const visibles = useMemo(() => {
    if (!lista) return [];
    const t = sinAcentos(q.trim());
    const dig = q.replace(/\D/g, '');
    const l = lista.filter((c) => (t ? sinAcentos(c.nombre).includes(t) || (dig.length >= 3 && c.telefono.includes(dig)) || (c.email ?? '').includes(t) : pasa[filtro](c)));
    const cmp: Record<Orden, (a: Cliente, b: Cliente) => number> = {
      nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
      reciente: (a, b) => (b.ultima ?? '').localeCompare(a.ultima ?? ''),
      visitas: (a, b) => b.visitas - a.visitas,
      gastado: (a, b) => b.gastado - a.gastado,
    };
    return l.sort(cmp[orden]);
  }, [lista, q, filtro, orden]);

  async function exportar() {
    setBajando(true);
    try {
      const r = await fetch('/api/agenda/clientes/exportar', { headers: { Authorization: `Bearer ${sesion.value?.access_token ?? ''}` } });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || 'No se pudo exportar');
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: 'snoopstyle-clientes.csv' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Archivo descargado. Ábrelo en Google Sheets con Archivo → Importar.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBajando(false);
    }
  }

  const cuenta = (f: Filtro) => lista?.filter(pasa[f]).length ?? 0;

  return (
    <main class="pantalla clientes">
      <Barra titulo="Clientes" atras="/equipo">
        <button type="button" class="icon-btn tocable" aria-label="Exportar clientes a Sheets" disabled={bajando} onClick={exportar}><Icono n="descargar" /></button>
      </Barra>
      <div class="contenido">
        <div class="cabecera-pos" style="top:calc(64px + var(--safe-t));padding-top:8px">
          <search>
            <form class="busqueda" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); }}>
              <Icono n="buscar" />
              <label class="sr" for="qc">Buscar cliente</label>
              <input id="qc" type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Nombre, teléfono o correo"
                autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} enterKeyHint="search" />
              {q && <button type="button" class="icon-btn tocable" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icono n="x" /></button>}
            </form>
          </search>
          <div class="chips" role="group" aria-label="Mostrar">
            {FILTROS.map(([f, t]) => (
              <button key={f} type="button" class="chip tocable" aria-pressed={filtro === f && !q} onClick={() => { setFiltro(f); setQ(''); }}>
                {filtro === f && !q && <Icono n="check" />}{t}{lista ? ` (${cuenta(f)})` : ''}
              </button>
            ))}
          </div>
        </div>

        {error && <p class="aviso error">{error}</p>}
        {!lista && !error && <Cargando />}
        {lista && (
          <div class="clientes-cab">
            <span class="muted">{visibles.length} {visibles.length === 1 ? 'cliente' : 'clientes'}</span>
            <label class="orden">
              <span class="sr">Ordenar por</span>
              <select value={orden} onChange={(e) => setOrden(e.currentTarget.value as Orden)}>
                {Object.entries(ORDEN).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
            </label>
          </div>
        )}
        <div class="lista">
          {visibles.map((c) => (
            <button key={c.id} type="button" class="item cliente tocable" onClick={() => { setAbierto(c); setEditando(false); }}>
              <i class="avatar-cliente" aria-hidden="true">{iniciales(c.nombre)}</i>
              <span class="txt">
                <b>{c.nombre}</b>
                <small>
                  {formatoTelefono(c.telefono)}
                  {c.proxima ? ` · cita ${diaLargoDe(c.proxima).split(',')[0].toLowerCase()}` : c.ultima ? ` · vino ${haceCuanto(c.ultima)}` : ' · aún sin visitas'}
                </small>
              </span>
              <span class="meta-cliente">
                <b>{c.visitas}</b><small>{c.visitas === 1 ? 'visita' : 'visitas'}</small>
                {c.faltas > 0 && <em class="falta">{c.faltas} {c.faltas === 1 ? 'falta' : 'faltas'}</em>}
                {c.anticipo === 'siempre' && <em class="marca-ant">anticipo</em>}
              </span>
            </button>
          ))}
        </div>
        {lista && !visibles.length && (
          <p class="vacio">{q ? `Nadie coincide con “${q}”.` : lista.length ? 'Nadie en este filtro.' : 'Aún no hay clientes. Llegan solos con cada reserva, o agrégalos con el botón +.'}</p>
        )}
      </div>

      <button type="button" class="fab primario fab-fijo tocable" onClick={() => setNuevo(true)}><Icono n="mas" /> Cliente</button>

      <Hoja abierta={!!abierto} onCerrar={() => { setAbierto(null); setEditando(false); }} titulo={abierto?.nombre ?? ''}>
        {abierto && (editando ? (
          <FormCliente c={abierto} onListo={(x) => { setEditando(false); setAbierto({ ...abierto, ...x }); cargar(); }} />
        ) : (
          <>
            <div class="contacto-cliente">
              <a class="btn tonal tocable" href={`https://wa.me/${telefonoWhatsApp(abierto.telefono)}`} target="_blank" rel="noopener"><Icono n="wa" /> WhatsApp</a>
              <a class="btn tonal tocable" href={`tel:${abierto.telefono}`}><Icono n="telefono" /> Llamar</a>
              <button type="button" class="btn tonal tocable" onClick={() => setEditando(true)}><Icono n="editar" /> Editar</button>
            </div>
            <small class="muted">
              {formatoTelefono(abierto.telefono)}{abierto.email ? ` · ${abierto.email}` : ''}{abierto.sin_correos ? ' · no quiere correos' : ''}
              {` · cliente desde ${diaLargoDe(abierto.creado).split(',').slice(1).join(',').trim() || diaLargoDe(abierto.creado)}`}
            </small>
            {abierto.proxima && <p class="aviso info" style="margin:0"><Icono n="calendario" /> Próxima cita: {diaLargoDe(abierto.proxima)}</p>}
            <FichaCliente key={abierto.id} id={abierto.id} />
          </>
        ))}
      </Hoja>

      <Hoja abierta={nuevo} onCerrar={() => setNuevo(false)} titulo="Nuevo cliente">
        {nuevo && <FormCliente onListo={() => { setNuevo(false); cargar(); }} />}
      </Hoja>
    </main>
  );
}

/** Alta (sin c) o edición de nombre, teléfono y correo. */
function FormCliente({ c, onListo }: { c?: Cliente; onListo: (x: Partial<Cliente>) => void }) {
  const [guardando, setGuardando] = useState(false);
  async function guardar(e: Event) {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const datos = { nombre: String(f.get('nombre') ?? ''), telefono: String(f.get('telefono') ?? ''), email: String(f.get('email') ?? ''), ...(c ? {} : { notas: String(f.get('notas') ?? '') }) };
    setGuardando(true);
    try {
      if (c) await api(`/api/agenda/clientes/${c.id}`, { method: 'PATCH', json: datos });
      else await api('/api/agenda/clientes', { method: 'POST', json: datos });
      toast(c ? 'Cliente actualizado' : 'Cliente agregado');
      onListo({ nombre: datos.nombre.trim(), telefono: datos.telefono.replace(/\D/g, '').slice(-10), email: datos.email.trim() || null });
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <form class="form" onSubmit={guardar}>
      <label class="campo"><span>Nombre</span><input name="nombre" required minLength={2} maxLength={80} defaultValue={c?.nombre} autocomplete="off" /></label>
      <label class="campo"><span>WhatsApp (10 dígitos)</span><input name="telefono" required type="tel" inputMode="tel" defaultValue={c?.telefono} placeholder="33 1234 5678" autocomplete="off" /></label>
      <label class="campo"><span>Correo (opcional)</span><input name="email" type="email" inputMode="email" defaultValue={c?.email ?? ''} autocomplete="off" /></label>
      {!c && <label class="campo"><span>Notas (opcional)</span><textarea name="notas" maxLength={1000} placeholder="Corte, degradado, alergias, cómo le gusta…" style="min-height:72px" /></label>}
      <button class="btn filled grande tocable" disabled={guardando}>{guardando ? 'Guardando…' : c ? 'Guardar cambios' : 'Agregar cliente'}</button>
    </form>
  );
}
