import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, perfil } from '../api';
import { Barra, Cargando } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
const enteros = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });

// Inventario en ml: quién tiene permiso cuenta físicamente; el administrador también registra entradas.
interface Fila { id: string; codigo: number; nombre: string; imagen: string | null; ml: number | null; contado: string | null }
interface Conteo { id: string; perfume_id: string; esperado_ml: number | null; contado_ml: number; diferencia_ml: number; motivo: string; usuario_nombre: string; creado: string }
interface Datos { minimo: number; perfumes: Fila[]; conteos: Conteo[] }
type Filtro = 'bajos' | 'ciclo' | 'control' | 'sin' | 'todos';

// Conteo cíclico: cada perfume se cuenta al menos una vez en este periodo; el que lleva más tiempo sin contarse va primero.
const CICLO_DIAS = 30;
const DIA_MS = 86_400_000;
const diasDesde = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / DIA_MS) : null);
const tocaContar = (f: Fila) => { const d = diasDesde(f.contado); return d === null || d >= CICLO_DIAS; };
const haceCuanto = (f: Fila) => { const d = diasDesde(f.contado); return d === null ? 'Nunca contado' : d === 0 ? 'Contado hoy' : d === 1 ? 'Contado ayer' : `Contado hace ${d} días`; };

const MOTIVOS = ['Derrame', 'Muestras o regalos', 'Evaporación', 'Error de captura', 'Compra sin registrar', 'Venta sin registrar'];
const ml = (n: number) => `${enteros.format(n)} ml`;
const fechaCorta = (iso: string) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

export function Inventario() {
  const esAdmin = perfil.value?.rol === 'admin';
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('control');
  const [abierto, setAbierto] = useState<Fila | null>(null);
  const [historial, setHistorial] = useState(false);

  const cargar = () => api<Datos>('/api/inventario').then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);

  const bajo = (f: Fila) => f.ml !== null && d !== null && f.ml <= d.minimo;
  const pasa = (f: Fila, t: Filtro) => (t === 'bajos' ? bajo(f) : t === 'ciclo' ? tocaContar(f) : t === 'control' ? f.ml !== null : t === 'sin' ? f.ml === null : true);
  const cuenta = (t: Filtro) => d?.perfumes.filter((f) => pasa(f, t)).length ?? 0;
  useEffect(() => { if (d && cuenta('bajos')) setFiltro('bajos'); }, [!!d]);

  const visibles = useMemo(() => {
    if (!d) return [];
    const t = q.trim().toLowerCase();
    return d.perfumes
      .filter((f) => (t ? String(f.codigo) === t || f.nombre.toLowerCase().includes(t) : pasa(f, filtro)))
      .sort((a, z) => (filtro === 'ciclo' && !t ? (a.contado ?? '').localeCompare(z.contado ?? '') || a.codigo - z.codigo
        : filtro === 'bajos' || filtro === 'control' ? (a.ml ?? 1e9) - (z.ml ?? 1e9) : a.codigo - z.codigo));
  }, [d, q, filtro]);

  return (
    <main class="pantalla">
      <Barra titulo="Inventario" atras="/equipo">
        <button type="button" class="icon-btn tocable" aria-label="Historial de conteos" onClick={() => setHistorial(true)}><Icono n="recibo" /></button>
      </Barra>
      <div class="contenido">
        <div class="cabecera-pos" style="top:calc(64px + var(--safe-t));padding-top:8px">
          <search>
            <form class="busqueda" role="search" onSubmit={(e) => e.preventDefault()}>
              <Icono n="buscar" />
              <label class="sr" for="qi">Buscar perfume</label>
              <input id="qi" type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Número o nombre"
                autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} enterKeyHint="search" />
              {q && <button type="button" class="icon-btn tocable" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icono n="x" /></button>}
            </form>
          </search>
          <div class="chips" role="group" aria-label="Mostrar">
            {([['bajos', 'Por agotarse'], ['ciclo', 'Toca contar'], ['control', 'Con control'], ['sin', 'Sin contar'], ['todos', 'Todos']] as const).map(([f, t]) => (
              <button key={f} type="button" class={`chip tocable ${f === 'bajos' && cuenta('bajos') ? 'alerta' : ''}`} aria-pressed={filtro === f && !q} onClick={() => { setFiltro(f); setQ(''); }}>
                {filtro === f && !q && <Icono n="check" />}{t}{d ? ` (${cuenta(f)})` : ''}
              </button>
            ))}
          </div>
        </div>
        {error && <p class="aviso error">{error}</p>}
        {!d && !error && <Cargando />}
        {d && filtro === 'sin' && !q && (
          <p class="aviso info">Estos perfumes aún no tienen control: se venden sin descontar ml. Al contarlos por primera vez (o registrar una entrada) empiezan a llevar existencia.</p>
        )}
        {d && filtro === 'ciclo' && !q && (
          <p class="aviso info">
            Conteo cíclico: cuenta unos cuantos cada semana y en {CICLO_DIAS} días habrás revisado todo. Van {d.perfumes.length - cuenta('ciclo')} de {d.perfumes.length} contados.
            Salen primero los que llevan más tiempo sin contarse y al guardar pasa solo al siguiente.
          </p>
        )}
        <div class="lista" style="margin-top:8px">
          {visibles.map((f) => (
            <button key={f.id} type="button" class={`item fila-perfume tocable ${bajo(f) ? 'bajo' : ''}`} onClick={() => setAbierto(f)}>
              <img src={f.imagen || '/icon-192.png'} alt="" loading="lazy" decoding="async" width="48" height="60" />
              <span class="txt">
                <b>#{f.codigo} {f.nombre}</b>
                <small>{f.ml === null ? 'Sin control' : bajo(f) ? `Por agotarse · mínimo ${ml(d!.minimo)}` : 'Existencia'} · {haceCuanto(f)}</small>
              </span>
              <b class="num">{f.ml === null ? '—' : ml(f.ml)}</b>
            </button>
          ))}
        </div>
        {d && !visibles.length && <p class="vacio">{q ? `Ningún perfume coincide con “${q}”.` : filtro === 'bajos' ? 'Nada por agotarse. 👌' : filtro === 'ciclo' ? `Todo está contado en los últimos ${CICLO_DIAS} días. 👌` : 'No hay perfumes aquí.'}</p>}
        {d && esAdmin && <Minimo actual={d.minimo} onListo={cargar} />}
      </div>

      <Hoja abierta={!!abierto} onCerrar={() => setAbierto(null)} titulo={abierto ? `#${abierto.codigo} ${abierto.nombre}` : ''}>
        {abierto && d && <Movimiento key={abierto.id} f={abierto} esAdmin={esAdmin} conteos={d.conteos.filter((k) => k.perfume_id === abierto.id)} onListo={(m, conteo) => {
          toast(m);
          // En el conteo cíclico abre el siguiente perfume de la lista para seguir contando sin regresar.
          const i = visibles.findIndex((f) => f.id === abierto.id);
          setAbierto(conteo && filtro === 'ciclo' && !q ? (visibles[i + 1] ?? null) : null);
          cargar();
        }} />}
      </Hoja>

      <Hoja abierta={historial} onCerrar={() => setHistorial(false)} titulo="Conteos recientes">
        {historial && d && <Conteos conteos={d.conteos} perfumes={d.perfumes} />}
      </Hoja>
    </main>
  );
}

function Movimiento({ f, esAdmin, conteos, onListo }: { f: Fila; esAdmin: boolean; conteos: Conteo[]; onListo: (m: string, conteo?: boolean) => void }) {
  const [modo, setModo] = useState<'contar' | 'entrada'>('contar');
  const [valor, setValor] = useState('');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const contado = Number(valor.replace(',', '.'));
  const diferencia = valor !== '' && f.ml !== null && Number.isFinite(contado) ? contado - f.ml : null;

  async function guardar(e: Event) {
    e.preventDefault();
    if (!(contado >= 0) || valor === '') return toast('Escribe los ml');
    if (modo === 'contar' && diferencia && !motivo) return toast('Elige o escribe por qué no cuadra');
    setGuardando(true);
    try {
      if (modo === 'contar') {
        await api('/api/inventario/conteos', { method: 'POST', json: { perfume_id: f.id, contado_ml: contado, motivo } });
        onListo(diferencia ? `Conteo guardado. Ajuste de ${diferencia > 0 ? '+' : ''}${ml(diferencia)}` : 'Conteo guardado. Todo cuadra.', true);
      } else {
        await api('/api/inventario/entradas', { method: 'POST', json: { perfume_id: f.id, ml: contado, nota: motivo } });
        onListo(`Entrada de ${ml(contado)} registrada`);
      }
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form class="form" onSubmit={guardar}>
      <div class="boleto">
        <span class="muted">Según el sistema</span>
        <span class="title-m">{f.ml === null ? 'Sin contar todavía' : ml(f.ml)}</span>
      </div>
      {esAdmin && (
        <div class="segmentado" role="group" aria-label="Qué vas a registrar">
          <button type="button" class="tocable" aria-pressed={modo === 'contar'} onClick={() => { setModo('contar'); setMotivo(''); }}><Icono n="check" class="check" />Conteo</button>
          <button type="button" class="tocable" aria-pressed={modo === 'entrada'} onClick={() => { setModo('entrada'); setMotivo(''); }}><Icono n="check" class="check" />Entrada</button>
        </div>
      )}
      <label class="campo">
        <span>{modo === 'contar' ? 'ml que contaste' : 'ml que entraron'}</span>
        <input inputMode="decimal" required value={valor} onInput={(e) => setValor(e.currentTarget.value)} autocomplete="off" enterKeyHint="done" placeholder="0" />
      </label>
      {modo === 'contar' && diferencia !== null && (
        <p class={`aviso ${diferencia === 0 ? 'info' : 'error'}`} role="status">
          {diferencia === 0 ? 'Cuadra con el sistema.' : `${diferencia > 0 ? 'Sobran' : 'Faltan'} ${ml(Math.abs(diferencia))}. Se guardará como ajuste.`}
        </p>
      )}
      {(modo === 'entrada' || diferencia) ? (
        <div class="campo">
          <span>{modo === 'contar' ? '¿Por qué no cuadra?' : 'Nota (opcional)'}</span>
          {modo === 'contar' && (
            <div class="chips envolver">
              {MOTIVOS.map((m) => (
                <button key={m} type="button" class="chip tocable" aria-pressed={motivo === m} onClick={() => setMotivo(m)}>{motivo === m && <Icono n="check" />}{m}</button>
              ))}
            </div>
          )}
          <input value={MOTIVOS.includes(motivo) ? '' : motivo} onInput={(e) => setMotivo(e.currentTarget.value)} maxLength={120} autocomplete="off"
            placeholder={modo === 'contar' ? 'Otro motivo' : 'Proveedor, factura…'} aria-label={modo === 'contar' ? 'Otro motivo' : 'Nota'} />
        </div>
      ) : null}
      <button class="btn filled grande tocable" disabled={guardando}>{guardando ? 'Guardando…' : modo === 'contar' ? 'Guardar conteo' : 'Registrar entrada'}</button>
      {conteos.length > 0 && (
        <div class="lista">
          {conteos.slice(0, 5).map((k) => <FilaConteo key={k.id} k={k} />)}
        </div>
      )}
    </form>
  );
}

function FilaConteo({ k, nombre }: { k: Conteo; nombre?: string }) {
  return (
    <div class="item">
      <span class="txt">
        <b>{nombre ? `${nombre} · ` : ''}{ml(k.contado_ml)}</b>
        <small>{fechaCorta(k.creado)} · {k.usuario_nombre}{k.motivo ? ` · ${k.motivo}` : ''}</small>
      </span>
      <b class="num" style={k.diferencia_ml < 0 ? 'color:var(--error)' : ''}>{k.esperado_ml === null ? 'Inicio' : `${k.diferencia_ml > 0 ? '+' : ''}${ml(k.diferencia_ml)}`}</b>
    </div>
  );
}

function Conteos({ conteos, perfumes }: { conteos: Conteo[]; perfumes: Fila[] }) {
  if (!conteos.length) return <p class="vacio">Aún no hay conteos. Toca un perfume para contarlo.</p>;
  const nombre = new Map(perfumes.map((p) => [p.id, `#${p.codigo} ${p.nombre}`]));
  return <div class="lista">{conteos.map((k) => <FilaConteo key={k.id} k={k} nombre={nombre.get(k.perfume_id) ?? k.perfume_id} />)}</div>;
}

function Minimo({ actual, onListo }: { actual: number; onListo: () => void }) {
  async function guardar(e: Event) {
    e.preventDefault();
    const n = Number(new FormData(e.currentTarget as HTMLFormElement).get('minimo'));
    try {
      await api('/api/inventario/minimo', { method: 'PUT', json: { ml: n } });
      toast('Alerta actualizada');
      onListo();
    } catch (err) {
      toast((err as Error).message);
    }
  }
  return (
    <form class="form card" onSubmit={guardar} style="margin-top:16px">
      <b style="display:flex;gap:8px;align-items:center"><Icono n="alerta" /> Alerta de existencia baja</b>
      <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:end">
        <label class="campo"><span>Avisar al quedar en o menos de (ml)</span><input name="minimo" inputMode="numeric" pattern="[0-9]+" required defaultValue={String(actual)} autocomplete="off" /></label>
        <button class="btn tonal tocable">Guardar</button>
      </div>
    </form>
  );
}
