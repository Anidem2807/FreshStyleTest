import { useEffect, useMemo, useState } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';
import type { NegocioPublico } from '../../shared/tipos';
import { giroPorId } from '../../shared/giros';
import { sumarDias } from '../../shared/agenda';
import { api } from '../api';
import { aplicarColores } from '../tema';
import { dinero, duracion, fechaLarga, hora } from '../formato';
import { Cargando, Icono, Logo, Qr, compartir } from '../components/ui';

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
  const nombreDe = (id: string) => datos?.equipo.find((m) => m.id === id)?.nombre ?? '';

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
          <span style={{ fontSize: '3rem' }} aria-hidden="true">✅</span>
          <h1 tabIndex={-1}>¡Tu cita quedó agendada!</h1>
          <p class="tenue">{serv.nombre} con {listo.profesional}<br />{fechaLarga(dia!)}, {hora(inicio.iso)}</p>
          {form.correo && <p class="chico tenue">Te mandamos los detalles a {form.correo}.</p>}
          <a class="boton tocable" href={`/c/${listo.token}`}>Ver mi cita</a>
          <a class="boton texto" href={urlPagina}>Agendar otra</a>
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
          <div class="fila" style={{ justifyContent: 'center' }}>
            {neg.direccion && <a class="chip" href={`https://maps.google.com/?q=${encodeURIComponent(neg.direccion)}`} target="_blank" rel="noopener"><Icono n="location_on" /> Cómo llegar</a>}
            {neg.whatsapp && <a class="chip" href={`https://wa.me/52${neg.whatsapp}`} target="_blank" rel="noopener"><Icono n="chat" /> WhatsApp</a>}
            <button class="chip" onClick={() => setVerQr(!verQr)}><Icono n="qr_code_2" /> Compartir</button>
          </div>
          {verQr && (
            <div class="tarjeta columna" style={{ justifyItems: 'center' }}>
              <Qr texto={urlPagina} />
              <button class="boton tonal" onClick={() => compartir(urlPagina, neg.nombre)}><Icono n="share" /> Compartir enlace</button>
            </div>
          )}
          {perfil && <a class="chip" href={`/n/${neg.slug}`}><Icono n="groups" /> Ver a todo el equipo</a>}
        </header>

        <section class="columna mt" aria-labelledby="t-serv">
          <h2 id="t-serv">1. ¿Qué te vas a hacer?</h2>
          {categorias.map((cat) => (
            <div class="columna">
              {categorias.length > 1 && <h3 class="tenue chico" style={{ fontFamily: 'var(--fuente)', margin: '8px 0 0' }}>{cat}</h3>}
              {datos.servicios.filter((s) => s.categoria === cat && (!perfil || perfil.servicios.includes(s.id))).map((s) => (
                <button class="opcion" aria-pressed={servicio === s.id} onClick={() => setServicio(s.id)}>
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
            <div class="chips">
              <button class="chip" aria-pressed={miembro === null} onClick={() => setMiembro(null)}>Con quien tenga lugar</button>
              {quienes.map((m) => (
                <button class="chip" aria-pressed={miembro === m.id} onClick={() => setMiembro(m.id)}>
                  <span class="avatar" style={{ width: 24, height: 24, fontSize: '.7rem', background: m.color }} aria-hidden="true">{iniciales(m.nombre)}</span>
                  {m.nombre}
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
                    <small>{n ? `${n} libres` : otros ? 'lleno' : '—'}</small>
                  </button>
                );
              })}
              {desde && <button class="dia" onClick={() => cargarDias(sumarDias(Object.keys(dias).sort().at(-1)!, 1))} aria-label="Ver más días"><Icono n="arrow_forward" /><small>más</small></button>}
            </div>
            {dia && (
              <>
                <p class="tenue" style={{ margin: 0 }}>{fechaLarga(dia)}</p>
                {horas.length > 0 && (
                  <div class="horas" role="group" aria-label="Horarios">
                    {horas.map((h) => (
                      <button class="hora" aria-pressed={inicio?.iso === h.iso} onClick={() => setInicio(h)}>{hora(h.iso)}</button>
                    ))}
                  </div>
                )}
                {!horas.length && alternativas.length > 0 && (
                  <div class="tarjeta tonal columna">
                    <p style={{ margin: 0 }}><b>{nombreDe(miembro!)}</b> ya no tiene lugar este día. Estos compañeros sí:</p>
                    {alternativas.map((a) => (
                      <div class="columna">
                        <b>{nombreDe(a.miembro)}</b>
                        <div class="horas">
                          {a.horas.map((iso) => <button class="hora" aria-pressed={inicio?.iso === iso && inicio.miembro === a.miembro} onClick={() => setInicio({ iso, miembro: a.miembro })}>{hora(iso)}</button>)}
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
              {fechaLarga(dia!)}, {hora(inicio.iso)} · {duracion(serv.duracion)} · {serv.precio ? dinero(serv.precio) : 'Gratis'}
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
