import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { Canal, Evento, Horario, Servicio } from '../../shared/tipos';
import { ETIQUETA_EVENTO } from '../../shared/tipos';
import { giroPorId } from '../../shared/giros';
import { planPorId } from '../../shared/planes';
import { api, cargarYo, yo } from '../api';
import { dinero, duracion } from '../formato';
import { Cargando, Dialogo, Icono, Interruptor, avisar, compartir, enlaceAcceso } from '../components/ui';
import { TarjetaQr } from '../components/QrBonito';
import { Avatar, olvidarEquipo, useEquipo, type MiembroConServicios } from './Agenda';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export function EditorHorario({ valor, alCambiar }: { valor: Horario; alCambiar: (h: Horario) => void }) {
  return (
    <div class="columna">
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const k = String(d) as keyof Horario;
        const h = valor[k];
        return (
          <div class="dia-horario">
            <label class="dia-horario-nombre">
              <Interruptor checked={!!h} etiqueta={`Abre el ${DIAS[d]}`} onChange={(v) => { const n = { ...valor }; if (v) n[k] = { abre: '10:00', cierra: '19:00' }; else delete n[k]; alCambiar(n); }} />
              <span>{DIAS[d]}</span>
            </label>
            {h ? (
              <div class="dia-horario-horas">
                <input type="time" step={900} aria-label={`${DIAS[d]} abre`} value={h.abre.slice(0, 5)} onInput={(e) => alCambiar({ ...valor, [k]: { ...h, abre: (e.target as HTMLInputElement).value } })} />
                <span class="tenue" aria-hidden="true">a</span>
                <input type="time" step={900} aria-label={`${DIAS[d]} cierra`} value={h.cierra.slice(0, 5)} onInput={(e) => alCambiar({ ...valor, [k]: { ...h, cierra: (e.target as HTMLInputElement).value } })} />
              </div>
            ) : <span class="tenue chico">Cerrado</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Qué avisos recibe una persona y por dónde. */
export function PreferenciasAvisos({ valor, alCambiar }: { valor: Record<Evento, Record<Canal, boolean>>; alCambiar: (v: Record<Evento, Record<Canal, boolean>>) => void }) {
  const wa = planPorId(yo.value!.negocio.plan).limites.whatsapp;
  return (
    <table class="tabla">
      <thead><tr><th>Avisarme…</th><th class="num">Correo</th><th class="num">WhatsApp</th></tr></thead>
      <tbody>
        {(Object.keys(ETIQUETA_EVENTO) as Evento[]).map((ev) => (
          <tr>
            <td>{ETIQUETA_EVENTO[ev]}</td>
            {(['correo', 'whatsapp'] as Canal[]).map((c) => (
              <td class="num">
                <input type="checkbox" aria-label={`${ETIQUETA_EVENTO[ev]} por ${c}`} disabled={c === 'whatsapp' && !wa} checked={!!valor?.[ev]?.[c]} onChange={(e) => alCambiar({ ...valor, [ev]: { ...valor?.[ev], [c]: (e.target as HTMLInputElement).checked } })} />
              </td>
            ))}
          </tr>
        ))}
        {!wa && <tr><td colSpan={3} class="chico tenue">WhatsApp viene en el plan Profesional.</td></tr>}
      </tbody>
    </table>
  );
}

function EditarMiembro({ m, servicios, alCerrar, alGuardar }: { m: MiembroConServicios | null; servicios: Servicio[]; alCerrar: () => void; alGuardar: () => void }) {
  const neg = yo.value!.negocio;
  const [f, setF] = useState<MiembroConServicios | null>(m);
  const [propio, setPropio] = useState(!!m?.horario);
  const [acceso, setAcceso] = useState<{ correo: string; password: string } | null>(null);
  useEffect(() => { setF(m); setPropio(!!m?.horario); setAcceso(null); }, [m?.id]);
  if (!f) return <Dialogo abierto={false} alCerrar={alCerrar} titulo="">{null}</Dialogo>;
  const esYo = f.id === yo.value!.miembro.id;
  const guardar = async () => {
    try {
      await api(`/api/p/equipo/${f.id}`, { method: 'PUT', json: { nombre: f.nombre, correo: f.correo, telefono: f.telefono, color: f.color, slug: f.slug, bio: f.bio, atiende: f.atiende, rol: f.rol, activo: f.activo, servicios: f.servicios, horario: propio ? f.horario ?? neg.horario : null, avisos: f.avisos } });
      avisar('Guardado');
      if (esYo) cargarYo();
      alGuardar();
      alCerrar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const darAcceso = async () => {
    await api(`/api/p/equipo/${f.id}`, { method: 'PUT', json: { correo: f.correo } }).catch(() => {});
    try {
      setAcceso(await api(`/api/p/equipo/${f.id}/acceso`, { method: 'POST' }));
      alGuardar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const set = (k: keyof MiembroConServicios) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const url = `${location.origin}/n/${neg.slug}/${f.slug ?? ''}`;
  return (
    <Dialogo abierto={!!m} alCerrar={alCerrar} titulo={f.nombre}>
      <label class="campo">Nombre<input value={f.nombre} onInput={set('nombre')} /></label>
      <div class="fila" style={{ flexWrap: 'nowrap' }}>
        <label class="campo crece">Correo<input type="email" value={f.correo ?? ''} onInput={set('correo')} /></label>
        <label class="campo crece">Teléfono<input type="tel" inputMode="tel" placeholder="10 dígitos" value={f.telefono ?? ''} onInput={set('telefono')} /></label>
      </div>
      <div class="fila" style={{ flexWrap: 'nowrap' }}>
        <label class="campo crece">Su enlace personal<input value={f.slug ?? ''} onInput={set('slug')} placeholder={url} /></label>
        <label class="campo">Color<input type="color" value={f.color} onInput={set('color')} /></label>
      </div>
      <label class="campo">Presentación<textarea placeholder="Se ve en su enlace personal" value={f.bio ?? ''} onInput={set('bio')} maxLength={300} /></label>
      {!esYo && (
        <div class="fila">
          <label class="fila"><input type="radio" checked={f.rol === 'profesional'} onChange={() => setF({ ...f, rol: 'profesional' })} /> Profesional (ve su agenda)</label>
          <label class="fila"><input type="radio" checked={f.rol === 'admin'} onChange={() => setF({ ...f, rol: 'admin' })} /> Administrador (ve todo)</label>
        </div>
      )}
      <label class="fila"><Interruptor checked={f.atiende} onChange={(v) => setF({ ...f, atiende: v })} etiqueta="Atiende clientes" /> Atiende clientes (aparece para reservar)</label>
      {f.atiende && (
        <fieldset class="tarjeta plana columna">
          <legend><b>Servicios que hace</b></legend>
          {servicios.map((s) => (
            <label class="fila"><input type="checkbox" checked={f.servicios.includes(s.id)} onChange={(e) => setF({ ...f, servicios: (e.target as HTMLInputElement).checked ? [...f.servicios, s.id] : f.servicios.filter((x) => x !== s.id) })} /> {s.nombre} <small class="tenue">{s.categoria}</small></label>
          ))}
        </fieldset>
      )}
      {f.atiende && (
        <fieldset class="tarjeta plana columna">
          <legend><b>Horario</b></legend>
          <label class="fila"><Interruptor checked={propio} onChange={setPropio} etiqueta="Horario propio" /> {propio ? 'Horario propio' : 'Igual que el negocio'}</label>
          {propio && <EditorHorario valor={f.horario ?? neg.horario} alCambiar={(h) => setF({ ...f, horario: h })} />}
        </fieldset>
      )}
      <fieldset class="tarjeta plana columna">
        <legend><b>Avisos que recibe</b></legend>
        <PreferenciasAvisos valor={f.avisos} alCambiar={(a) => setF({ ...f, avisos: a })} />
      </fieldset>
      <fieldset class="tarjeta plana columna">
        <legend><b>Acceso a la app</b></legend>
        {f.user_id ? <p class="chico" style={{ margin: 0 }}><Icono n="verified_user" /> Ya tiene cuenta ({f.correo}).</p> : acceso ? (
          <div class="aviso columna">
            <b>Pásale estos datos (se muestran una sola vez):</b>
            <span>Entra en {location.origin}/entrar</span>
            <span>Correo: <code>{acceso.correo}</code></span>
            <span>Contraseña: <code>{acceso.password}</code></span>
            <button class="boton tonal" onClick={() => compartir(enlaceAcceso(acceso.correo, acceso.password), `Acceso a ${neg.nombre}`, `${f.nombre}, este es tu acceso a ${neg.nombre}. Toca el enlace para entrar (correo ${acceso.correo}, contraseña ${acceso.password}):`)}><Icono n="share" /> Compartir enlace de acceso</button>
            <small class="tenue">El enlace entra directo con su cuenta. Si quieres probarlo tú, ábrelo en otro celular o en una ventana de incógnito para no cerrar tu sesión.</small>
          </div>
        ) : (
          <>
            <p class="chico tenue" style={{ margin: 0 }}>Con su cuenta verá {f.rol === 'admin' ? 'todo el negocio' : 'su propia agenda'}, su enlace y su QR.</p>
            <button class="boton tonal" onClick={darAcceso} disabled={!neg.demo && !f.correo}>Crear su acceso</button>
          </>
        )}
      </fieldset>
      {f.slug && f.atiende && <fieldset class="tarjeta plana columna"><legend><b>Su enlace y QR</b></legend><TarjetaQr url={url} titulo={f.nombre} nombre={f.nombre} /></fieldset>}
      <div class="dialogo-acciones">
        {!esYo && <button class="boton peligro" onClick={() => setF({ ...f, activo: !f.activo })}>{f.activo ? 'Dar de baja' : 'Reactivar'}</button>}
        <button class="boton" onClick={guardar}>Guardar</button>
      </div>
    </Dialogo>
  );
}

function EditarServicio({ s, equipo, alCerrar, alGuardar }: { s: Partial<Servicio> | null; equipo: MiembroConServicios[]; alCerrar: () => void; alGuardar: () => void }) {
  const [f, setF] = useState<Partial<Servicio>>(s ?? {});
  useEffect(() => setF(s ?? {}), [s]);
  const nuevo = !f.id;
  const guardar = async (e: Event) => {
    e.preventDefault();
    try {
      await api(nuevo ? '/api/p/servicios' : `/api/p/servicios/${f.id}`, { method: nuevo ? 'POST' : 'PUT', json: f });
      avisar(nuevo ? 'Servicio agregado; lo hace todo el equipo (cámbialo en cada persona)' : 'Guardado');
      alGuardar();
      alCerrar();
    } catch (err) {
      avisar((err as Error).message);
    }
  };
  const borrar = async () => {
    if (!confirm('¿Borrar este servicio? Las citas pasadas conservan su nombre y precio.')) return;
    await api(`/api/p/servicios/${f.id}`, { method: 'DELETE' });
    alGuardar();
    alCerrar();
  };
  const set = (k: keyof Servicio) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const quienes = equipo.filter((m) => f.id && m.servicios.includes(f.id)).map((m) => m.nombre);
  return (
    <Dialogo abierto={!!s} alCerrar={alCerrar} titulo={nuevo ? 'Nuevo servicio' : 'Editar servicio'}>
      <form class="columna" onSubmit={guardar}>
        <label class="campo">Nombre<input value={f.nombre ?? ''} onInput={set('nombre')} required /></label>
        <label class="campo">Categoría<input placeholder="Cabello, Uñas, Consultas…" value={f.categoria ?? ''} onInput={set('categoria')} list="categorias" /></label>
        <div class="fila" style={{ flexWrap: 'nowrap' }}>
          <label class="campo crece">Duración (min)<input type="number" min="5" max="600" step="5" value={f.duracion ?? 30} onInput={set('duracion')} required /></label>
          <label class="campo crece">Precio<input type="number" min="0" inputMode="decimal" value={f.precio ?? 0} onInput={set('precio')} required /></label>
        </div>
        <label class="campo">Descripción<textarea placeholder="Opcional" value={f.descripcion ?? ''} onInput={set('descripcion')} maxLength={300} /></label>
        <label class="fila"><Interruptor checked={f.activo !== false} onChange={(v) => setF({ ...f, activo: v })} etiqueta="Visible para reservar" /> Visible para reservar</label>
        {!nuevo && <p class="chico tenue" style={{ margin: 0 }}>Lo hacen: {quienes.join(', ') || 'nadie todavía'} (se cambia en cada persona del equipo).</p>}
        <div class="dialogo-acciones">
          {!nuevo && <button type="button" class="boton peligro" onClick={borrar}>Borrar</button>}
          <button class="boton">Guardar</button>
        </div>
      </form>
    </Dialogo>
  );
}

export function EquipoPagina() {
  const { query } = useLocation();
  const [tab, setTab] = useState(query.tab === 'servicios' ? 'servicios' : 'equipo');
  const [n, setN] = useState(0);
  const equipo = useEquipo(n);
  const [servicios, setServicios] = useState<Servicio[] | null>(null);
  const [editM, setEditM] = useState<MiembroConServicios | null>(null);
  const [editS, setEditS] = useState<Partial<Servicio> | null>(null);
  const neg = yo.value!.negocio;
  const g = giroPorId(neg.giro);
  const recargar = () => { olvidarEquipo(); setN(n + 1); api<Servicio[]>('/api/p/servicios').then(setServicios); };
  useEffect(() => { api<Servicio[]>('/api/p/servicios').then(setServicios); }, []);
  const [alta, setAlta] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const agregar = async (e: Event) => {
    e.preventDefault();
    const nombre = nombreNuevo.trim();
    if (!nombre) return;
    setAlta(false);
    setNombreNuevo('');
    try {
      const m = await api<MiembroConServicios>('/api/p/equipo', { method: 'POST', json: { nombre } });
      recargar();
      setEditM({ ...m, servicios: (servicios ?? []).map((s) => s.id) });
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const categorias = [...new Set((servicios ?? []).map((s) => s.categoria))];
  return (
    <div class="columna">
      <div class="fila entre">
        <h1 tabIndex={-1} style={{ margin: 0 }}>Equipo y servicios</h1>
        {tab === 'equipo' ? <button class="boton solo-escritorio" onClick={() => setAlta(true)}><Icono n="person_add" /> Agregar</button> : <button class="boton solo-escritorio" onClick={() => setEditS({ categoria: categorias[0] ?? 'General', duracion: 30, precio: 0, activo: true })}><Icono n="add" /> Servicio</button>}
      </div>
      <div class="chips" role="tablist" data-tour="tabs">
        <button class="chip" role="tab" aria-selected={tab === 'equipo'} aria-pressed={tab === 'equipo'} onClick={() => setTab('equipo')}>Equipo</button>
        <button class="chip" role="tab" aria-selected={tab === 'servicios'} aria-pressed={tab === 'servicios'} onClick={() => setTab('servicios')}>Servicios</button>
      </div>
      {tab === 'equipo' && (
        <>
          {!equipo ? <Cargando /> : (
            <div class="lista rejilla-items" data-tour="miembros">
              {equipo.map((m) => (
                <button class="item tocable" onClick={() => setEditM(m)} style={{ opacity: m.activo ? 1 : 0.5 }}>
                  <Avatar m={m} />
                  <span class="crece">
                    <b>{m.nombre}</b><br />
                    <small class="tenue">{m.rol === 'dueno' ? 'Dueño' : m.rol === 'admin' ? 'Administrador' : g.profesional} · {m.atiende ? `${m.servicios.length} servicios` : 'no atiende'}{m.user_id ? ' · con acceso' : ''}{!m.activo ? ' · de baja' : ''}</small>
                  </span>
                  <Icono n="chevron_right" />
                </button>
              ))}
            </div>
          )}
          <p class="chico tenue">Tu plan permite {planPorId(neg.plan).limites.profesionales >= 999 ? 'profesionales ilimitados' : `${planPorId(neg.plan).limites.profesionales} profesionales`}.</p>
          <button class="boton fab tocable solo-movil" onClick={() => setAlta(true)}><Icono n="person_add" /> Agregar</button>
          <Dialogo abierto={alta} alCerrar={() => setAlta(false)} titulo={`Nuevo ${g.profesional.toLowerCase()}`}>
            <form class="columna" onSubmit={agregar}>
              <label class="campo">Nombre<input value={nombreNuevo} onInput={(e) => setNombreNuevo((e.target as HTMLInputElement).value)} required autoFocus /></label>
              <button class="boton">Agregar al equipo</button>
            </form>
          </Dialogo>
        </>
      )}
      {tab === 'servicios' && (
        <>
          {!servicios ? <Cargando /> : categorias.map((cat) => (
            <section class="columna">
              <h3 style={{ margin: '8px 0 0' }}>{cat}</h3>
              <div class="lista rejilla-items">
                {servicios.filter((s) => s.categoria === cat).map((s) => (
                  <button class="item tocable" onClick={() => setEditS(s)} style={{ opacity: s.activo ? 1 : 0.5 }}>
                    <span class="crece"><b>{s.nombre}</b><br /><small class="tenue">{duracion(s.duracion)} · {(equipo ?? []).filter((m) => m.servicios.includes(s.id)).length} lo hacen{s.activo ? '' : ' · oculto'}</small></span>
                    <b>{dinero(s.precio)}</b>
                  </button>
                ))}
              </div>
            </section>
          ))}
          <datalist id="categorias">{categorias.map((c) => <option value={c} />)}</datalist>
          <button class="boton fab tocable solo-movil" onClick={() => setEditS({ categoria: categorias[0] ?? 'General', duracion: 30, precio: 0, activo: true })}><Icono n="add" /> Servicio</button>
        </>
      )}
      <EditarMiembro m={editM} servicios={servicios ?? []} alCerrar={() => setEditM(null)} alGuardar={recargar} />
      <EditarServicio s={editS} equipo={equipo ?? []} alCerrar={() => setEditS(null)} alGuardar={recargar} />
    </div>
  );
}
