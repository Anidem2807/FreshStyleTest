import { useEffect, useMemo, useState } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';
import type { NegocioPublico } from '../../shared/tipos';
import { giroPorId } from '../../shared/giros';
import { api } from '../api';
import { aplicarColores } from '../tema';
import { dinero, duracion, fechaCorta, fechaLarga, hora } from '../formato';
import { Cargando, Dialogo, Icono, Logo } from '../components/ui';
import { TarjetaQr } from '../components/QrBonito';
import { HorasAgrupadas } from '../components/Horas';
import { Calendario } from '../components/Calendario';
import { descargarIcs, enlaceGoogle, esApple } from '../calendario';
import { aMinutos } from '../../shared/agenda';

/** "Abierto hasta las 8:00 p. m." / "Abre a las 10:00 a. m." / "Cerrado hoy", según la hora del negocio. */
function estadoHoy(horario: NegocioPublico['negocio']['horario'], zona: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zona, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const ds = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  const h = horario?.[String(ds) as '0'];
  const ahora = Number(p.hour) * 60 + Number(p.minute);
  const fmt = (hhmm: string) => { const m = aMinutos(hhmm); const hh = Math.floor(m / 60); return `${hh % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hh < 12 ? 'a. m.' : 'p. m.'}`; };
  if (!h) return { abierto: false, texto: 'Cerrado hoy' };
  if (ahora < aMinutos(h.abre)) return { abierto: false, texto: `Abre hoy a las ${fmt(h.abre)}` };
  if (ahora < aMinutos(h.cierra)) return { abierto: true, texto: `Abierto hasta las ${fmt(h.cierra)}` };
  return { abierto: false, texto: 'Cerrado por hoy' };
}

type Dias = Record<string, Record<string, string[]>>;
const iniciales = (n: string) => n.replace(/\(.*?\)/g, '').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();

type Paso = 'servicio' | 'profesional' | 'dia' | 'hora' | 'datos';

export function Reservar({ slugFijo }: { slugFijo?: string }) {
  const { params } = useRoute();
  const { query } = useLocation();
  const slug = slugFijo ?? params.slug;
  const personal = params.miembro; // enlace personal de un profesional
  const [datos, setDatos] = useState<NegocioPublico | null>(null);
  const [error, setError] = useState('');
  const [servicio, setServicio] = useState<string | null>(query.servicio ?? null);
  const [miembro, setMiembro] = useState<string | null>(null); // null = cualquiera
  const [dias, setDias] = useState<Dias | null>(null);
  const [dia, setDia] = useState<string | null>(null);
  const [inicio, setInicio] = useState<{ iso: string; miembro: string } | null>(null);
  const [form, setForm] = useState({ cliente: '', telefono: '', correo: '', notas: '' });
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<{ token: string; profesional: string } | null>(null);
  const [verQr, setVerQr] = useState(false);
  const [paso, setPasoEstado] = useState<Paso>('servicio');

  useEffect(() => {
    api<NegocioPublico>(`/api/n/${slug}`)
      .then((d) => {
        setDatos(d);
        aplicarColores(d.negocio.colores);
        document.title = `${d.negocio.nombre} · Reserva tu cita`;
        const p = personal && d.equipo.find((m) => m.slug === personal);
        if (p) setMiembro(p.id);
      })
      .catch((e) => setError(e.message));
    return () => aplicarColores(null);
  }, [slug]);

  // Cada paso entra al historial: el gesto de "atrás" del celular regresa un paso.
  useEffect(() => {
    history.replaceState({ ...history.state, paso: 'servicio' }, '');
    const atras = (e: PopStateEvent) => setPasoEstado((e.state?.paso as Paso) ?? 'servicio');
    addEventListener('popstate', atras);
    return () => removeEventListener('popstate', atras);
  }, []);
  const ir = (p: Paso) => { history.pushState({ ...history.state, paso: p }, ''); setPasoEstado(p); scrollTo({ top: 0 }); };

  const perfil = datos?.equipo.find((m) => m.slug === personal) ?? null;
  const giro = datos ? giroPorId(datos.negocio.giro) : null;
  const serv = datos?.servicios.find((s) => s.id === servicio) ?? null;
  const quienes = datos && serv ? datos.equipo.filter((m) => m.servicios.includes(serv.id)) : [];
  const nombreDe = (id: string) => (datos?.equipo.find((m) => m.id === id)?.nombre ?? '').replace(/\s*\(.*?\)/g, '');
  const conProfesional = !perfil && quienes.length > 1;
  const orden: Paso[] = ['servicio', ...(conProfesional ? ['profesional' as Paso] : []), 'dia', 'hora', 'datos'];

  // Al elegir servicio se cargan de una vez los días con lugar (6 semanas).
  useEffect(() => {
    setDias(null);
    if (serv) api<{ dias: Dias }>(`/api/n/${slug}/horarios?servicio=${serv.id}&dias=42`).then((r) => setDias(r.dias)).catch((e) => setError(e.message));
  }, [servicio]);

  function libresDe(porMiembro: Record<string, string[]> | undefined, solo = miembro) {
    if (!porMiembro) return [];
    if (solo) return (porMiembro[solo] ?? []).map((iso) => ({ iso, miembro: solo }));
    const mapa = new Map<string, string>();
    for (const [m, l] of Object.entries(porMiembro)) for (const iso of l) if (!mapa.has(iso)) mapa.set(iso, m);
    return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([iso, m]) => ({ iso, miembro: m }));
  }

  const horas = useMemo(() => (dia && dias ? libresDe(dias[dia]) : []), [dia, dias, miembro]);
  // Si el profesional elegido está lleno ese día, ¿quién más tiene lugar?
  const alternativas = useMemo(() => {
    if (!dia || !dias || !miembro || horas.length) return [];
    return Object.entries(dias[dia] ?? {}).filter(([m, l]) => m !== miembro && l.length).map(([m, l]) => ({ miembro: m, horas: l }));
  }, [dia, dias, miembro, horas]);

  if (error && !datos) return <main class="pagina angosta"><div class="vacio"><h1>Ups</h1><p>{error}</p><a class="boton" href="/">Ir al inicio</a></div></main>;
  if (!datos || !giro) return <Cargando />;
  const neg = datos.negocio;
  const categorias = [...new Set(datos.servicios.filter((s) => !perfil || perfil.servicios.includes(s.id)).map((s) => s.categoria))];
  const urlPagina = `${location.origin}/n/${neg.slug}${perfil?.slug ? `/${perfil.slug}` : ''}`;

  const reservar = async (e: Event) => {
    e.preventDefault();
    if (!serv || !inicio) return;
    setEnviando(true);
    setError('');
    try {
      const r = await api<{ token: string; profesional: string }>(`/api/n/${slug}/citas`, { method: 'POST', json: { servicio: serv.id, miembro: inicio.miembro, inicio: inicio.iso, ...form } });
      setListo(r);
      scrollTo({ top: 0 });
    } catch (err) {
      setError((err as Error).message);
      if ((err as { status?: number }).status === 409) {
        setInicio(null);
        api<{ dias: Dias }>(`/api/n/${slug}/horarios?servicio=${serv.id}&dias=42`).then((r) => setDias(r.dias));
        ir('hora');
      }
    } finally {
      setEnviando(false);
    }
  };

  if (listo && serv && inicio)
    return (
      <main class="pagina angosta">
        <div class="portada-negocio">
          <span class="sello"><Icono n="check" /></span>
          <h1 tabIndex={-1}>¡Tu cita quedó agendada!</h1>
          <p class="tenue">{serv.nombre} con {listo.profesional.replace(/\s*\(.*?\)/g, '')}<br />{fechaLarga(dia!)}, {hora(inicio.iso, neg.zona)}</p>
          {form.correo && <p class="chico tenue">Te mandamos los detalles a {form.correo}.</p>}
        </div>
        <div class="columna mt">
          {(() => {
            const ev = { titulo: `${serv.nombre} · ${neg.nombre}`, inicio: inicio.iso, fin: new Date(Date.parse(inicio.iso) + serv.duracion * 60000).toISOString(), lugar: neg.direccion, detalle: `Tu cita: ${location.origin}/c/${listo.token}` };
            return esApple()
              ? <button class="boton grande tocable" onClick={() => descargarIcs(ev)}><Icono n="calendar_add_on" /> Agregar a mi calendario</button>
              : <a class="boton grande tocable" href={enlaceGoogle(ev)} target="_blank" rel="noopener"><Icono n="calendar_add_on" /> Agregar a Google Calendar</a>;
          })()}
          <div class="dos">
            {neg.direccion && <a class="boton contorno" href={`https://maps.google.com/?q=${encodeURIComponent(neg.direccion)}`} target="_blank" rel="noopener"><Icono n="directions" /> Cómo llegar</a>}
            {neg.whatsapp && <a class="boton contorno" href={`https://wa.me/52${neg.whatsapp}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
          </div>
          <a class="boton tonal" href={`/c/${listo.token}`}>Ver, confirmar o cancelar mi cita</a>
          <a class="boton texto" href={urlPagina}>Agendar otra cita</a>
        </div>
      </main>
    );

  const n = orden.indexOf(paso) + 1;
  const titulos: Record<Paso, string> = { servicio: '¿Qué te vas a hacer?', profesional: '¿Con quién?', dia: 'Elige el día', hora: 'Elige la hora', datos: 'Tus datos' };
  const hoyN = new Date();
  const listaDias = dias ? Object.keys(dias).sort() : [];

  return (
    <>
      {neg.demo && <div class="cinta-demo">Página de demostración: las citas no son reales.</div>}
      <main class="pagina reserva">
        <aside class={`reserva-lado${paso === 'servicio' ? '' : ' solo-escritorio'}`}>
          <header class="portada-negocio">
            <Logo src={neg.logo} nombre={neg.nombre} clase="logo" />
            {paso === 'servicio' ? <h1 tabIndex={-1}>{perfil ? perfil.nombre.replace(/\s*\(.*?\)/g, '') : neg.nombre}</h1> : <p class="portada-nombre">{perfil ? perfil.nombre.replace(/\s*\(.*?\)/g, '') : neg.nombre}</p>}
            {perfil ? <p class="tenue">{perfil.bio ?? `${giro.profesional} en ${neg.nombre}`}</p> : neg.descripcion && <p class="tenue">{neg.descripcion}</p>}
            <button class="boton-icono compartir-esquina" onClick={() => setVerQr(true)} aria-label="Compartir esta página"><Icono n="ios_share" /></button>
            {(() => { const e = estadoHoy(neg.horario, neg.zona); return <p class={`estado-hoy ${e.abierto ? 'abierto' : ''}`}><i aria-hidden="true" /> {e.texto}</p>; })()}
            {neg.direccion && <p class="tenue chico" style={{ margin: 0 }}><Icono n="location_on" /> {neg.direccion}</p>}
            <div class="fila" style={{ justifyContent: 'center' }}>
              {neg.direccion && <a class="boton contorno" href={`https://maps.google.com/?q=${encodeURIComponent(neg.direccion)}`} target="_blank" rel="noopener"><Icono n="directions" /> Cómo llegar</a>}
              {neg.whatsapp && <a class="boton contorno" href={`https://wa.me/52${neg.whatsapp}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
              {neg.telefono && !neg.whatsapp && <a class="boton contorno" href={`tel:${neg.telefono}`}><Icono n="call" /> Llamar</a>}
            </div>
            {perfil && <a class="chip" href={`/n/${neg.slug}`}><Icono n="groups" /> Ver a todo el equipo</a>}
          </header>
          <p class="centro chico tenue solo-escritorio">Reservas con <a href="/">Soft Service</a> · No necesitas cuenta</p>
        </aside>
        <div class="reserva-flujo">
        {paso !== 'servicio' && (
          <div class="pasos-cabeza">
            <div class="fila">
              <button class="boton-icono" onClick={() => history.back()} aria-label="Paso anterior"><Icono n="arrow_back" /></button>
              <b class="crece">{neg.nombre}</b>
              <small class="tenue">Paso {n} de {orden.length}</small>
            </div>
            <div class="pasos-barra"><div style={{ width: `${(n / orden.length) * 100}%` }} /></div>
            <div class="resumen-chips">
              {serv && <button class="resumen-chip" onClick={() => ir('servicio')}><Icono n="content_cut" /><span>{serv.nombre}</span></button>}
              {conProfesional && orden.indexOf(paso) > 1 && <button class="resumen-chip" onClick={() => ir('profesional')}><Icono n="person" /><span>{miembro ? nombreDe(miembro) : 'Con quien tenga lugar'}</span></button>}
              {dia && orden.indexOf(paso) > orden.indexOf('dia') && <button class="resumen-chip" onClick={() => ir('dia')}><Icono n="calendar_today" /><span>{fechaCorta(dia)}</span></button>}
              {inicio && paso === 'datos' && <button class="resumen-chip" onClick={() => ir('hora')}><Icono n="schedule" /><span>{hora(inicio.iso, neg.zona)}</span></button>}
              {inicio && paso === 'datos' && (!miembro || miembro !== inicio.miembro) && <button class="resumen-chip" onClick={() => ir('hora')}><Icono n="person" /><span>{nombreDe(inicio.miembro)}</span></button>}
              {serv && paso === 'datos' && <span class="resumen-chip"><Icono n="payments" /><span>{serv.precio ? dinero(serv.precio) : 'Gratis'} · {duracion(serv.duracion)}</span></span>}
            </div>
          </div>
        )}

        <section class="columna mt paso-anim" key={paso} aria-labelledby="t-paso">
          {paso !== 'servicio' && <h1 id="t-paso" class="paso-titulo" tabIndex={-1}>{titulos[paso]}</h1>}

          {paso === 'servicio' && (
            <>
              <h2 id="t-paso">{titulos.servicio}</h2>
              {categorias.map((cat) => (
                <div class="columna">
                  {categorias.length > 1 && <h3 class="tenue chico" style={{ fontFamily: 'var(--fuente)', margin: '8px 0 0' }}>{cat}</h3>}
                  {datos.servicios.filter((s) => s.categoria === cat && (!perfil || perfil.servicios.includes(s.id))).map((s) => (
                    <button class="opcion" aria-pressed={servicio === s.id} onClick={() => {
                      setServicio(s.id); setDia(null); setInicio(null);
                      const puede = datos.equipo.filter((m) => m.servicios.includes(s.id));
                      if (miembro && !puede.some((m) => m.id === miembro) && !perfil) setMiembro(null);
                      ir(!perfil && puede.length > 1 ? 'profesional' : 'dia');
                    }}>
                      <span class="crece"><b>{s.nombre}</b><br /><small class="tenue">{duracion(s.duracion)}{s.descripcion ? ` · ${s.descripcion}` : ''}</small></span>
                      <b>{s.precio ? dinero(s.precio) : 'Gratis'}</b>
                      <Icono n="chevron_right" />
                    </button>
                  ))}
                </div>
              ))}
              {!datos.servicios.length && <p class="vacio">Este negocio aún no publica servicios.</p>}
            </>
          )}

          {paso === 'profesional' && (
            <div class="profesionales" role="group" aria-label="Con quién">
              <button class="profesional" aria-pressed={miembro === null} onClick={() => { setMiembro(null); setInicio(null); ir('dia'); }}>
                <span class="avatar cualquiera" aria-hidden="true"><Icono n="groups" /></span>
                <span>Con quien tenga lugar</span>
              </button>
              {quienes.map((m) => (
                <button class="profesional" aria-pressed={miembro === m.id} onClick={() => { setMiembro(m.id); setInicio(null); ir('dia'); }}>
                  <span class="avatar" style={{ background: m.color }} aria-hidden="true">{iniciales(m.nombre)}</span>
                  <span>{m.nombre.replace(/\s*\(.*?\)/g, '')}</span>
                </button>
              ))}
            </div>
          )}

          {paso === 'dia' && (!dias ? <Cargando texto="Buscando lugares…" /> : (
            <Calendario
              dias={listaDias}
              elegido={dia}
              info={(d) => {
                const mios = libresDe(dias[d]).length;
                const todos = libresDe(dias[d], null).length;
                const abre = !!neg.horario?.[String(new Date(`${d}T12:00:00Z`).getUTCDay()) as '0'];
                return !abre ? null : { libres: mios, lleno: !mios && (todos > 0 || d >= hoyN.toISOString().slice(0, 10)) };
              }}
              alElegir={(d) => { setDia(d); setInicio(null); ir('hora'); }}
            />
          ))}

          {paso === 'hora' && dia && (
            <>
              <p class="tenue" style={{ margin: 0 }}>{fechaLarga(dia)}</p>
              {error && <p class="error" role="alert">{error}</p>}
              {horas.length > 0 && <HorasAgrupadas libres={horas.map((h) => h.iso)} zona={neg.zona} elegida={inicio?.iso} alElegir={(iso) => { setInicio(horas.find((h) => h.iso === iso)!); setError(''); ir('datos'); }} />}
              {!horas.length && alternativas.length > 0 && (
                <div class="tarjeta tonal columna">
                  <p style={{ margin: 0 }}><b>{nombreDe(miembro!)}</b> ya no tiene lugar este día. Estos compañeros sí:</p>
                  {alternativas.map((a) => (
                    <div class="columna">
                      <b>{nombreDe(a.miembro)}</b>
                      <div class="horas">
                        {a.horas.map((iso) => <button class="hora" aria-pressed={inicio?.iso === iso && inicio.miembro === a.miembro} onClick={() => { setInicio({ iso, miembro: a.miembro }); ir('datos'); }}>{hora(iso, neg.zona)}</button>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!horas.length && !alternativas.length && <div class="vacio">Ya no hay lugar este día. <button class="enlace" onClick={() => history.back()}>Elige otro</button></div>}
            </>
          )}

          {paso === 'datos' && serv && inicio && (
            <form class="columna" onSubmit={reservar}>
              <label class="campo">Nombre<input autocomplete="name" value={form.cliente} onInput={(e) => setForm({ ...form, cliente: (e.target as HTMLInputElement).value })} required minLength={2} /></label>
              <label class="campo">Teléfono<input type="tel" inputMode="tel" autocomplete="tel-national" placeholder="10 dígitos" value={form.telefono} onInput={(e) => setForm({ ...form, telefono: (e.target as HTMLInputElement).value })} required /></label>
              <label class="campo">Correo<input type="email" autocomplete="email" placeholder="Para mandarte la confirmación" value={form.correo} onInput={(e) => setForm({ ...form, correo: (e.target as HTMLInputElement).value })} /></label>
              <label class="campo">Notas<textarea placeholder="Algo que debamos saber (opcional)" value={form.notas} onInput={(e) => setForm({ ...form, notas: (e.target as HTMLTextAreaElement).value })} maxLength={300} /></label>
              <p class="chico tenue" style={{ margin: 0 }}>Te mandamos la confirmación y un recordatorio antes de tu cita. Usamos tus datos solo para eso. <a href="/privacidad" target="_blank">Aviso de privacidad</a>.</p>
              {error && <p class="error" role="alert">{error}</p>}
              <div class="barra-confirmar">
                <span class="crece"><b>{fechaCorta(dia!)} · {hora(inicio.iso, neg.zona)}</b><br /><small class="tenue">{serv.nombre} · {serv.precio ? dinero(serv.precio) : 'Gratis'}</small></span>
                <button class="boton grande tocable" disabled={enviando}>{enviando ? 'Agendando…' : 'Reservar'}</button>
              </div>
            </form>
          )}
        </section>

        <Dialogo abierto={verQr} alCerrar={() => setVerQr(false)} titulo="Compartir">
          <div class="columna" style={{ justifyItems: 'center' }}>
            <TarjetaQr url={urlPagina} titulo={perfil ? perfil.nombre.replace(/\s*\(.*?\)/g, '') : neg.nombre} nombre={perfil ? perfil.nombre : neg.nombre} logo={perfil ? null : neg.logo} />
          </div>
        </Dialogo>
        {paso === 'servicio' && <p class="centro chico tenue mt solo-movil">Reservas con <a href="/">Soft Service</a> · No necesitas cuenta</p>}
        </div>
      </main>
    </>
  );
}
