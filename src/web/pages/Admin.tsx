import { useEffect, useState } from 'preact/hooks';
import { giroPorId } from '../../shared/giros';
import { PLANES, planPorId } from '../../shared/planes';
import { api, entrar, iniciarSesion, salir, sesion, supabase } from '../api';
import { dinero } from '../formato';
import { Cargando, Dialogo, Icono, MarcaSoft, avisar } from '../components/ui';
import { AccesoRapido } from '../components/AccesoRapido';
import { BotonPasskey } from '../components/BotonPasskey';

interface Resumen { reales: number; demos: number; suspendidos: number; citasMes: number; citasEnLinea: number; avisosMes: number; planes: Record<string, number>; ingresoMensual: number; maxDemos: number; salud: { correo: boolean; whatsapp: boolean; respaldos: boolean } }
interface MiembroA { id: string; nombre: string; rol: string; correo: string | null; user_id: string | null; activo: boolean }
interface NegocioA { id: string; slug: string; nombre: string; giro: string; plan: string; prueba_hasta: string | null; cortesia: boolean; pagado_hasta: string | null; demo: boolean; expira_en: string | null; activo: boolean; notas_admin: string | null; creado_en: string; correo: string | null; telefono: string | null; miembros: MiembroA[]; citas: number }

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Acceso: entrar con una cuenta administradora, o darla de alta con el código secreto. */
function Acceso({ alEntrar }: { alEntrar: () => void }) {
  const [modo, setModo] = useState<'entrar' | 'alta'>('entrar');
  const [f, setF] = useState({ correo: '', password: '', codigo: '' });
  const [error, setError] = useState('');
  const enviar = async (e: Event) => {
    e.preventDefault();
    setError('');
    try {
      if (sesion.value) {
        // Ya entró (Google o llave de acceso) pero aún no es administrador: se da de alta con el código.
        await api('/api/admin/alta', { method: 'POST', json: { codigo: f.codigo } });
        alEntrar();
        return;
      }
      if (modo === 'alta') await api('/api/admin/alta', { method: 'POST', json: f });
      const sb = await supabase();
      const { data, error: err } = await sb.auth.signInWithPassword({ email: f.correo.trim(), password: f.password });
      if (err || !data.session) throw new Error('Correo o contraseña incorrectos');
      sesion.value = data.session;
      alEntrar();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  void entrar;
  return (
    <main class="pagina angosta">
      <h1 tabIndex={-1}>Administración</h1>
      <p class="tenue">Solo para quien opera Soft Service.</p>
      {sesion.value ? (
        <form class="columna mt" onSubmit={enviar}>
          <p class="aviso">Entraste como <b>{sesion.value.user.email}</b>, pero esta cuenta aún no administra la plataforma. Escribe el código para activarla.</p>
          <label class="campo">Código de administrador<input value={f.codigo} onInput={set('codigo')} required autocomplete="off" /></label>
          {error && <p class="error" role="alert">{error}</p>}
          <button class="boton grande">Activar como administrador</button>
          <button type="button" class="boton texto" onClick={async () => { await salir(); location.reload(); }}>Usar otra cuenta</button>
        </form>
      ) : (<>
      <div class="mt"><AccesoRapido destinoGoogle="/admin" alEntrar={alEntrar} /></div>
      <form class="columna" onSubmit={enviar}>
        <label class="campo">Correo<input type="email" autocomplete="username" value={f.correo} onInput={set('correo')} required /></label>
        <label class="campo">Contraseña{modo === 'alta' && <small>mínimo 10 caracteres</small>}<input type="password" autocomplete={modo === 'alta' ? 'new-password' : 'current-password'} value={f.password} onInput={set('password')} required /></label>
        {modo === 'alta' && <label class="campo">Código de administrador <small>(el secreto ADMIN_CODIGO del Worker)</small><input value={f.codigo} onInput={set('codigo')} required autocomplete="off" /></label>}
        {error && <p class="error" role="alert">{error}</p>}
        <button class="boton grande">{modo === 'alta' ? 'Crear mi acceso' : 'Entrar'}</button>
        <button type="button" class="boton texto" onClick={() => setModo(modo === 'alta' ? 'entrar' : 'alta')}>{modo === 'alta' ? 'Ya tengo acceso' : 'Primera vez: crear acceso con código'}</button>
      </form></>)}
    </main>
  );
}

function Cortesia({ alDar }: { alDar: (dias: number) => Promise<void> }) {
  const [dias, setDias] = useState('30');
  return (
    <div class="tarjeta tonal columna">
      <b>Plan de cortesía</b>
      <div class="chips">{[7, 15, 30, 60, 90].map((d) => <button type="button" class="chip" aria-pressed={dias === String(d)} onClick={() => setDias(String(d))}>{d} días</button>)}</div>
      <div class="fila" style={{ flexWrap: 'nowrap' }}>
        <input type="number" min="1" max="730" value={dias} onInput={(e) => setDias((e.target as HTMLInputElement).value)} aria-label="Días de cortesía" />
        <button type="button" class="boton" onClick={() => alDar(Number(dias)).catch((e) => avisar((e as Error).message))}>Dar cortesía</button>
      </div>
      <small>Cuenta desde hoy, con el plan que tenga elegido arriba.</small>
    </div>
  );
}

function FichaNegocio({ n, alCerrar, alCambiar }: { n: NegocioA | null; alCerrar: () => void; alCambiar: () => void }) {
  const [f, setF] = useState<NegocioA | null>(n);
  const [confirmar, setConfirmar] = useState('');
  useEffect(() => { setF(n); setConfirmar(''); }, [n?.id]);
  if (!f) return <Dialogo abierto={false} alCerrar={alCerrar} titulo="">{null}</Dialogo>;
  const guardar = async (cambios: Partial<NegocioA>, msg = 'Guardado') => {
    try {
      await api(`/api/admin/negocios/${f.id}`, { method: 'PUT', json: cambios });
      setF({ ...f, ...cambios });
      avisar(msg);
      alCambiar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const borrar = async () => {
    try {
      await api(`/api/admin/negocios/${f.id}?confirmar=${encodeURIComponent(confirmar)}`, { method: 'DELETE' });
      avisar('Negocio borrado');
      alCambiar();
      alCerrar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const dueno = f.miembros.find((m) => m.rol === 'dueno');
  return (
    <Dialogo abierto={!!n} alCerrar={alCerrar} titulo={f.nombre}>
      <p class="tenue chico" style={{ margin: 0 }}>
        {giroPorId(f.giro).nombre} · creado {fecha(f.creado_en)} · {f.citas} citas<br />
        Dueño: {dueno?.nombre ?? '—'} {dueno?.correo ? `· ${dueno.correo}` : ''}{f.telefono ? ` · ${f.telefono}` : ''}
      </p>
      <div class="fila">
        <a class="boton tonal" href={`/n/${f.slug}`} target="_blank"><Icono n="storefront" /> Ver página</a>
        {f.telefono && <a class="boton contorno" href={`https://wa.me/52${f.telefono}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
      </div>
      {!f.demo && (
        <>
          <label class="campo">Plan
            <select value={f.plan} onChange={(e) => guardar({ plan: (e.target as HTMLSelectElement).value }, 'Plan cambiado')}>
              {PLANES.map((p) => <option value={p.id}>{p.nombre} · {dinero(p.precio)}</option>)}
            </select>
          </label>
          <label class="campo">{f.cortesia ? 'Cortesía' : 'Prueba gratis'} hasta
            <input type="date" value={f.prueba_hasta?.slice(0, 10) ?? ''} onChange={(e) => guardar({ prueba_hasta: (e.target as HTMLInputElement).value || null }, 'Fecha actualizada')} />
          </label>
          <Cortesia alDar={async (dias) => { await api(`/api/admin/negocios/${f.id}`, { method: 'PUT', json: { cortesia_dias: dias } }); setF({ ...f, cortesia: true, prueba_hasta: new Date(Date.now() + dias * 864e5).toISOString() }); avisar(`Cortesía de ${dias} días`); alCambiar(); }} />
          <label class="campo">Pagado hasta <small>(mientras no hay cobro automático, márcalo aquí cuando te paguen)</small>
            <input type="date" value={f.pagado_hasta?.slice(0, 10) ?? ''} onChange={(e) => guardar({ pagado_hasta: (e.target as HTMLInputElement).value || null }, 'Pago registrado')} />
          </label>
          <p class="chico tenue" style={{ margin: 0 }}>Al pasar ambas fechas, el negocio no se borra: su panel le pide elegir plan y pagar. Su página de reservas sigue funcionando.</p>
        </>
      )}
      <label class="campo">Notas internas<textarea value={f.notas_admin ?? ''} onInput={(e) => setF({ ...f, notas_admin: (e.target as HTMLTextAreaElement).value })} onBlur={() => guardar({ notas_admin: f.notas_admin ?? '' })} placeholder="Ej. pagó diciembre en efectivo, contacto: …" /></label>
      <details>
        <summary class="boton texto">Equipo ({f.miembros.length})</summary>
        <div class="lista mt">{f.miembros.map((m) => <div class="item"><span class="crece">{m.nombre}<br /><small class="tenue">{m.rol}{m.correo ? ` · ${m.correo}` : ''}{m.user_id ? ' · con acceso' : ''}{m.activo ? '' : ' · de baja'}</small></span></div>)}</div>
      </details>
      <div class="dialogo-acciones">
        <button class="boton contorno" onClick={() => guardar({ activo: !f.activo }, f.activo ? 'Negocio suspendido' : 'Negocio reactivado')}>{f.activo ? 'Suspender' : 'Reactivar'}</button>
      </div>
      <div class="tarjeta plana columna">
        <b>Borrar para siempre</b>
        <small class="tenue">Borra el negocio, sus citas, finanzas y las cuentas de su equipo. Escribe <code>{f.slug}</code> para confirmar.</small>
        <input value={confirmar} onInput={(e) => setConfirmar((e.target as HTMLInputElement).value)} aria-label="Confirmación" />
        <button class="boton peligro" disabled={confirmar !== f.slug} onClick={borrar}>Borrar negocio</button>
      </div>
    </Dialogo>
  );
}

export function Admin() {
  const [estado, setEstado] = useState<'cargando' | 'fuera' | 'dentro'>('cargando');
  const [tab, setTab] = useState<'resumen' | 'negocios' | 'demos'>('resumen');
  const [r, setR] = useState<Resumen | null>(null);
  const [lista, setLista] = useState<NegocioA[] | null>(null);
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState<NegocioA | null>(null);
  const [tope, setTope] = useState('');

  const comprobar = async () => {
    await iniciarSesion();
    if (!sesion.value) return setEstado('fuera');
    try {
      await api('/api/admin/yo');
      setEstado('dentro');
    } catch (e) {
      avisar((e as Error).message);
      setEstado('fuera');
    }
  };
  useEffect(() => { comprobar(); }, []);
  const cargar = () => {
    api<Resumen>('/api/admin/resumen').then((x) => { setR(x); setTope(String(x.maxDemos)); });
    if (tab !== 'resumen') api<NegocioA[]>(`/api/admin/negocios?tipo=${tab === 'demos' ? 'demo' : 'real'}&q=${encodeURIComponent(q)}`).then(setLista);
  };
  useEffect(() => { if (estado === 'dentro') { setLista(null); cargar(); } }, [estado, tab]);
  useEffect(() => { if (estado !== 'dentro' || tab === 'resumen') return; const t = setTimeout(cargar, 300); return () => clearTimeout(t); }, [q]);

  if (estado === 'cargando') return <Cargando />;
  if (estado === 'fuera') return (<><header class="barra-sup"><MarcaSoft /></header><Acceso alEntrar={comprobar} /></>);

  const limpiarDemos = async () => {
    if (!confirm('¿Borrar todas las demos ahora, incluso las que siguen abiertas?')) return;
    const x = await api<{ borradas: number }>('/api/admin/demos/limpiar', { method: 'POST' });
    avisar(`${x.borradas} demos borradas`);
    cargar();
  };
  const guardarTope = async () => {
    try {
      await api('/api/admin/ajustes', { method: 'PUT', json: { maxDemos: Number(tope) } });
      avisar('Tope guardado');
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <>
      <header class="barra-sup">
        <MarcaSoft />
        <span class="etiqueta">Administración</span>
        <span class="crece" />
        <button class="boton-icono" aria-label="Salir" onClick={async () => { await salir(); setEstado('fuera'); }}><Icono n="logout" /></button>
      </header>
      <main class="pagina">
        <div class="chips" role="tablist">
          {(['resumen', 'negocios', 'demos'] as const).map((t) => <button class="chip" role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'resumen' ? 'Resumen' : t === 'negocios' ? 'Negocios' : 'Demos'}</button>)}
        </div>

        {tab === 'resumen' && (!r ? <Cargando /> : (
          <div class="columna mt">
            <h1 tabIndex={-1}>Soft Service hoy</h1>
            <div class="kpis">
              <div class="kpi"><span class="tenue chico">Negocios</span><b>{r.reales}</b></div>
              <div class="kpi"><span class="tenue chico">Demos abiertas</span><b>{r.demos} / {r.maxDemos}</b></div>
              <div class="kpi"><span class="tenue chico">Ingreso mensual (lista)</span><b>{dinero(r.ingresoMensual)}</b></div>
              <div class="kpi"><span class="tenue chico">Citas este mes</span><b>{r.citasMes}</b></div>
              <div class="kpi"><span class="tenue chico">Reservadas en línea</span><b>{r.citasEnLinea}</b></div>
              <div class="kpi"><span class="tenue chico">Avisos este mes</span><b>{r.avisosMes}</b></div>
            </div>
            <section class="tarjeta columna">
              <h3>Por plan</h3>
              {PLANES.map((p) => <div class="fila entre"><span>{p.nombre}</span><b>{r.planes[p.id] ?? 0}</b></div>)}
              {r.suspendidos > 0 && <p class="chico tenue" style={{ margin: 0 }}>{r.suspendidos} suspendidos.</p>}
              <p class="chico tenue" style={{ margin: 0 }}>El ingreso es a precio de lista: todavía no hay cobro automático.</p>
            </section>
            <BotonPasskey />
            <section class="tarjeta columna">
              <h3>Servicios conectados</h3>
              {[['Correo (Resend)', r.salud.correo], ['WhatsApp (Meta)', r.salud.whatsapp], ['Respaldo diario (R2)', r.salud.respaldos]].map(([t, ok]) => <div class="fila entre"><span>{t}</span><span class={`etiqueta ${ok ? 'e-confirmada' : 'e-cancelada'}`}>{ok ? 'Activo' : 'Sin configurar'}</span></div>)}
            </section>
          </div>
        ))}

        {tab !== 'resumen' && (
          <div class="columna mt">
            <div class="fila entre">
              <h1 tabIndex={-1} style={{ margin: 0 }}>{tab === 'demos' ? 'Demos' : 'Negocios'}</h1>
              {tab === 'demos' && <button class="boton peligro" onClick={limpiarDemos}>Borrar todas</button>}
            </div>
            {tab === 'demos' && (
              <div class="fila" style={{ flexWrap: 'nowrap' }}>
                <label class="campo crece">Tope de demos abiertas a la vez<input type="number" min="0" max="1000" value={tope} onInput={(e) => setTope((e.target as HTMLInputElement).value)} /></label>
                <button class="boton tonal" style={{ alignSelf: 'end' }} onClick={guardarTope}>Guardar</button>
              </div>
            )}
            <input type="search" placeholder="Buscar por nombre o dirección" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="Buscar" />
            {!lista ? <Cargando /> : !lista.length ? <div class="vacio">Nada por aquí.</div> : (
              <div class="lista">
                {lista.map((n) => (
                  <button class="item tocable" onClick={() => setAbierto(n)} style={{ opacity: n.activo ? 1 : 0.55 }}>
                    <span class="crece">
                      <b>{n.nombre}</b><br />
                      <small class="tenue">
                        /{n.slug} · {giroPorId(n.giro).nombre} · {n.demo ? `expira ${n.expira_en ? new Date(n.expira_en).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) : '—'}` : `${planPorId(n.plan).nombre}${n.pagado_hasta && Date.parse(n.pagado_hasta) > Date.now() ? ` · pagado hasta ${fecha(n.pagado_hasta)}` : n.prueba_hasta && Date.parse(n.prueba_hasta) > Date.now() ? ` · ${n.cortesia ? 'cortesía' : 'prueba'} hasta ${fecha(n.prueba_hasta)}` : ' · vencido'}`} · {n.citas} citas{n.activo ? '' : ' · suspendido'}
                      </small>
                    </span>
                    <Icono n="chevron_right" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
      <FichaNegocio n={abierto} alCerrar={() => setAbierto(null)} alCambiar={cargar} />
    </>
  );
}
