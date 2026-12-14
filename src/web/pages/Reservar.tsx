import { useEffect, useMemo, useState } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';
import type { NegocioPublico } from '../../shared/tipos';
import { giroPorId } from '../../shared/giros';
import { sumarDias } from '../../shared/agenda';
import { api } from '../api';
import { aplicarColores } from '../tema';
import { dinero, duracion, fechaLarga, hora } from '../formato';
import { Cargando, Dialogo, Icono, Logo, Qr, compartir } from '../components/ui';
import { HorasAgrupadas } from '../components/Horas';
import { descargarIcs, enlaceGoogle, esApple } from '../calendario';
import { aMinutos } from '../../shared/agenda';

const suave = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 60);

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

export function Reservar({ slugFijo }: { slugFijo?: string }) {
  const { params } = useRoute();
  const { query } = useLocation();
  const slug = slugFijo ?? params.slug;
  const personal = params.miembro; // enlace personal de un profesional
  const [datos, setDatos] = useState<NegocioPublico | null>(null);
  const [error, setError] = useState('');
  const [servicio, setServicio] = useState<string | null>(query.servicio ?? null);
  const [miembro, setMiembro] = useState<string | null>(null); // null = cualquiera
  const [dias, setDias] = useState<Dias>({});
  const [desde, setDesde] = useState<string | null>(null);
  const [dia, setDia] = useState<string | null>(null);
  const [inicio, setInicio] = useState<{ iso: string; miembro: string } | null>(null);
  const [form, setForm] = useState({ cliente: '', telefono: '', correo: '', notas: '' });
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<{ token: string; profesional: string } | null>(null);
  const [verQr, setVerQr] = useState(false);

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

  const perfil = datos?.equipo.find((m) => m.slug === personal) ?? null;
  const giro = datos ? giroPorId(datos.negocio.giro) : null;
  const serv = datos?.servicios.find((s) => s.id === servicio) ?? null;
  const quienes = datos && serv ? datos.equipo.filter((m) => m.servicios.includes(serv.id)) : [];
  const nombreDe = (id: string) => (datos?.equipo.find((m) => m.id === id)?.nombre ?? '').replace(/\s*\(.*?\)/g, '');

  const cargarDias = async (inicioRango?: string) => {
    if (!serv) return;
    const r = await api<{ dias: Dias }>(`/api/n/${slug}/horarios?servicio=${serv.id}&dias=14${inicioRango ? `&desde=${inicioRango}` : ''}`);
    setDias((d) => ({ ...(inicioRango ? d : {}), ...r.dias }));
    const lista = Object.keys(r.dias).sort();
    if (!inicioRango) setDesde(lista[0]);
    return r.dias;
  };

  useEffect(() => {
    setDia(null);
    setInicio(null);
    if (serv) cargarDias().then((r) => {
      const primero = Object.keys(r ?? {}).sort().find((d) => libresDe(r![d]).length);
      if (primero) setDia(primero);
    });
  }, [servicio]);

  function libresDe(porMiembro: Record<string, string[]> | undefined, solo = miembro) {
    if (!porMiembro) return [];
    if (solo) return (porMiembro[solo] ?? []).map((iso) => ({ iso, miembro: solo }));
    const mapa = new Map<string, string>();
    for (const [m, l] of Object.entries(porMiembro)) for (const iso of l) if (!mapa.has(iso)) mapa.set(iso, m);
    return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([iso, m]) => ({ iso, miembro: m }));
  }

  const horas = useMemo(() => (dia ? libresDe(dias[dia]) : []), [dia, dias, miembro]);
  // Si el profesional elegido está lleno ese día, ¿quién más tiene lugar?
  const alternativas = useMemo(() => {
    if (!dia || !miembro || horas.length) return [];
    return Object.entries(dias[dia] ?? {}).filter(([m, l]) => m !== miembro && l.length).map(([m, l]) => ({ miembro: m, horas: l }));
  }, [dia, dias, miembro, horas]);

  if (error) return <main class="pagina angosta"><div class="vacio"><h1>Ups</h1><p>{error}</p><a class="boton" href="/">Ir al inicio</a></div></main>;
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
      if ((err as { status?: number }).status === 409) cargarDias();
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
          <p class="tenue">{serv.nombre} con {listo.profesional}<br />{fechaLarga(dia!)}, {hora(inicio.iso, neg.zona)}</p>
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

  return (
    <>
      {neg.demo && <div class="cinta-demo">Página de demostración: las citas no son reales.</div>}
      <main class="pagina angosta">
        <header class="portada-negocio">
          <Logo src={neg.logo} nombre={neg.nombre} clase="logo" />
          <h1 tabIndex={-1}>{perfil ? perfil.nombre : neg.nombre}</h1>
          {perfil ? <p class="tenue">{perfil.bio ?? `${giro.profesional} en ${neg.nombre}`}</p> : neg.descripcion && <p class="tenue">{neg.descripcion}</p>}
          <button class="boton-icono compartir-esquina" onClick={() => setVerQr(true)} aria-label="Compartir esta página"><Icono n="ios_share" /></button>
          {(() => { const e = estadoHoy(neg.horario, neg.zona); return <p class={`estado-hoy ${e.abierto ? 'abierto' : ''}`}><i aria-hidden="true" /> {e.texto}</p>; })()}
          {neg.direccion && <p class="tenue chico" style={{ margin: 0 }}><Icono n="location_on" /> {neg.direccion}</p>}
          <div class="fila" style={{ justifyContent: 'center' }}>
            {neg.direccion && <a class="boton contorno" href={`https://maps.google.com/?q=${encodeURIComponent(neg.direccion)}`} target="_blank" rel="noopener"><Icono n="directions" /> Cómo llegar</a>}
            {neg.whatsapp && <a class="boton contorno" href={`https://wa.me/52${neg.whatsapp}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
            {neg.telefono && !neg.whatsapp && <a class="boton contorno" href={`tel:${neg.telefono}`}><Icono n="call" /> Llamar</a>}
          </div>
          <Dialogo abierto={verQr} alCerrar={() => setVerQr(false)} titulo="Compartir">
            <div class="columna" style={{ justifyItems: 'center' }}>
              <Qr texto={urlPagina} />
              <button class="boton tonal" onClick={() => compartir(urlPagina, neg.nombre)}><Icono n="share" /> Compartir enlace</button>
            </div>
          </Dialogo>
          {perfil && <a class="chip" href={`/n/${neg.slug}`}><Icono n="groups" /> Ver a todo el equipo</a>}
        </header>

        <section class="columna mt" aria-labelledby="t-serv">
          <h2 id="t-serv">1. ¿Qué te vas a hacer?</h2>
          {categorias.map((cat) => (
            <div class="columna">
              {categorias.length > 1 && <h3 class="tenue chico" style={{ fontFamily: 'var(--fuente)', margin: '8px 0 0' }}>{cat}</h3>}
              {datos.servicios.filter((s) => s.categoria === cat && (!perfil || perfil.servicios.includes(s.id))).map((s) => (
                <button class="opcion" aria-pressed={servicio === s.id} onClick={() => { setServicio(s.id); suave(perfil || quienes.length <= 1 ? 't-hora' : 't-prof'); }}>
                  <span class="crece"><b>{s.nombre}</b><br /><small class="tenue">{duracion(s.duracion)}{s.descripcion ? ` · ${s.descripcion}` : ''}</small></span>
                  <b>{s.precio ? dinero(s.precio) : 'Gratis'}</b>
                </button>
              ))}
            </div>
          ))}
          {!datos.servicios.length && <p class="vacio">Este negocio aún no publica servicios.</p>}
        </section>

        {serv && !perfil && quienes.length > 1 && (
          <section class="columna mt" aria-labelledby="t-prof">
            <h2 id="t-prof">2. ¿Con quién?</h2>
            <div class="profesionales" role="group" aria-label="Con quién">
              <button class="profesional" aria-pressed={miembro === null} onClick={() => { setMiembro(null); suave('t-hora'); }}>
                <span class="avatar cualquiera" aria-hidden="true"><Icono n="groups" /></span>
                <span>Con quien tenga lugar</span>
              </button>
              {quienes.map((m) => (
                <button class="profesional" aria-pressed={miembro === m.id} onClick={() => { setMiembro(m.id); suave('t-hora'); }}>
                  <span class="avatar" style={{ background: m.color }} aria-hidden="true">{iniciales(m.nombre)}</span>
                  <span>{m.nombre.replace(/\s*\(.*?\)/g, '')}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {serv && (
          <section class="columna mt" aria-labelledby="t-hora">
            <h2 id="t-hora">{perfil || quienes.length <= 1 ? '2' : '3'}. ¿Cuándo?</h2>
            <div class="dias" role="group" aria-label="Días">
              {Object.keys(dias).sort().map((d) => {
                const n = libresDe(dias[d]).length;
                const otros = libresDe(dias[d], null).length;
                const f = new Date(`${d}T12:00:00Z`);
                return (
                  <button class="dia" aria-pressed={dia === d} disabled={!n && !otros} onClick={() => { setDia(d); setInicio(null); }} aria-label={`${fechaLarga(d)}${n ? '' : ' sin lugar'}`}>
                    <small>{new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' }).format(f)}</small>
                    <b>{f.getUTCDate()}</b>
                    {n ? <i class="punto" aria-hidden="true" /> : <small>{otros ? 'lleno' : '—'}</small>}
                  </button>
                );
              })}
              {desde && <button class="dia" onClick={() => cargarDias(sumarDias(Object.keys(dias).sort().at(-1)!, 1))} aria-label="Ver más días"><Icono n="arrow_forward" /><small>más</small></button>}
            </div>
            {dia && (
              <>
                <p class="tenue" style={{ margin: 0 }}>{fechaLarga(dia)}</p>
                {horas.length > 0 && <HorasAgrupadas libres={horas.map((h) => h.iso)} zona={neg.zona} elegida={inicio?.iso} alElegir={(iso) => { setInicio(horas.find((h) => h.iso === iso)!); suave('t-datos'); }} />}
                {!horas.length && alternativas.length > 0 && (
                  <div class="tarjeta tonal columna">
                    <p style={{ margin: 0 }}><b>{nombreDe(miembro!)}</b> ya no tiene lugar este día. Estos compañeros sí:</p>
                    {alternativas.map((a) => (
                      <div class="columna">
                        <b>{nombreDe(a.miembro)}</b>
                        <div class="horas">
                          {a.horas.map((iso) => <button class="hora" aria-pressed={inicio?.iso === iso && inicio.miembro === a.miembro} onClick={() => { setInicio({ iso, miembro: a.miembro }); suave('t-datos'); }}>{hora(iso, neg.zona)}</button>)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!horas.length && !alternativas.length && <p class="vacio">No hay lugar este día. Prueba otro.</p>}
              </>
            )}
          </section>
        )}

        {serv && inicio && (
          <form class="columna mt" onSubmit={reservar} aria-labelledby="t-datos">
            <h2 id="t-datos">Tus datos</h2>
            <div class="tarjeta tonal">
              <b>{serv.nombre}</b> con {nombreDe(inicio.miembro)}<br />
              {fechaLarga(dia!)}, {hora(inicio.iso, neg.zona)} · {duracion(serv.duracion)} · {serv.precio ? dinero(serv.precio) : 'Gratis'}
            </div>
            <label class="campo">Nombre<input autocomplete="name" value={form.cliente} onInput={(e) => setForm({ ...form, cliente: (e.target as HTMLInputElement).value })} required minLength={2} /></label>
            <label class="campo">Teléfono (WhatsApp)<input type="tel" inputMode="tel" autocomplete="tel-national" placeholder="33 1234 5678" value={form.telefono} onInput={(e) => setForm({ ...form, telefono: (e.target as HTMLInputElement).value })} required /></label>
            <label class="campo">Correo <small>(para mandarte la confirmación)</small><input type="email" autocomplete="email" value={form.correo} onInput={(e) => setForm({ ...form, correo: (e.target as HTMLInputElement).value })} /></label>
            <label class="campo">Algo que debamos saber <small>(opcional)</small><textarea value={form.notas} onInput={(e) => setForm({ ...form, notas: (e.target as HTMLTextAreaElement).value })} maxLength={300} /></label>
            <p class="chico tenue">Usamos tus datos solo para tu cita. <a href="/privacidad" target="_blank">Aviso de privacidad</a>.</p>
            {error && <p class="error" role="alert">{error}</p>}
            <button class="boton grande ancho tocable" disabled={enviando}>{enviando ? 'Agendando…' : 'Confirmar cita'}</button>
          </form>
        )}
        <p class="centro chico tenue mt">Reservas con <a href="/">Soft Service</a></p>
      </main>
    </>
  );
}
