import { Captcha, cabeceraCaptcha, reiniciarCaptcha } from '../components/Captcha';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api } from '../api';
import { Barra } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { Compartir } from '../components/Compartir';
import { PortadaBarberia } from './PortadaBarberia';
import { toast } from '../components/toast';
import { vibrar } from '../components/ripple';
import { dinero } from '../formato';
import type { Servicio } from '../../shared/tipos';
import { normalizarTelefono } from '../../shared/telefono';
import { diaSemana, sumarDias } from '../../shared/agenda';
import { diaEn } from '../../shared/fechas';
import { ZONA, capital, diaCorto, diaLargo, duracionTxt, horaCita, horaDe, numDia } from './util';

// Reserva pública por páginas: servicio → día → hora → tus datos. Sin cuenta.
// Cada paso es una entrada del historial (el gesto de regresar del teléfono vuelve al paso anterior).
interface Dia { dia: string; libres: number; lleno?: boolean }
interface Foto { id: string; imagen: string; servicio_id: string | null; descripcion: string }
type Paso = 1 | 2 | 3 | 4;
const FRANJA_ICONO: Record<string, string> = { Mañana: 'manana', Tarde: 'tarde', Noche: 'noche' };
const TITULOS = ['Elige el servicio', 'Elige el día', 'Elige la hora', 'Tus datos'];
const SEMANA_CORTA = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

interface Pronto { dia: string; inicio: string; quien?: string }
interface BarberoOpcion { id: string; nombre: string }
const primerNombre = (n: string) => n.trim().split(/\s+/)[0] || n;

/** "Hoy", "Mañana" o "Vie 26" para el atajo de lo más pronto. */
function cuandoTxt(dia: string) {
  const hoy = diaEn(new Date(), ZONA);
  if (dia === hoy) return 'Hoy';
  if (dia === sumarDias(hoy, 1)) return 'Mañana';
  return `${capital(diaCorto(dia))} ${numDia(dia)}`;
}

const leerCliente = () => {
  try { return JSON.parse(localStorage.getItem('ss.cliente') || '{}') as { nombre?: string; telefono?: string; email?: string }; } catch { return {}; }
};

/** Cambia de paso con transición de vista (deslizando hacia adelante o hacia atrás). */
function conTransicion(cambio: () => void, tipo: 'adelante' | 'atras') {
  const listo = () => {
    cambio();
    scrollTo({ top: 0 });
    return new Promise((r) => setTimeout(r, 0)); // Preact pinta en una microtarea
  };
  const doc = document as Document & { startViewTransition?: (a: unknown) => { finished: Promise<void> } };
  if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return void listo();
  let t;
  try { t = doc.startViewTransition({ update: listo, types: [tipo] }); } catch { t = doc.startViewTransition(listo); }
  t.finished.finally(() => (document.querySelector('main h1') as HTMLElement | null)?.focus?.({ preventScroll: true }));
}

export function Reservar() {
  const { route, query } = useLocation();
  const [servicios, setServicios] = useState<Servicio[] | null>(null);
  const [servicio, setServicio] = useState<Servicio | null>(null);
  const [dias, setDias] = useState<Dia[] | null>(null);
  const [cerrada, setCerrada] = useState(false);
  const [dia, setDia] = useState('');
  const [horas, setHoras] = useState<string[] | null>(null);
  const [inicio, setInicio] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [error, setError] = useState('');
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [verFoto, setVerFoto] = useState<Foto | null>(null);
  const [anotado, setAnotado] = useState('');
  const [qr, setQr] = useState(false);
  const [anticipo, setAnticipo] = useState<{ activo: boolean; tipo: 'porcentaje' | 'monto'; valor: number; minutos: number; para?: 'todos' | 'reglas'; nuevos?: boolean; faltas?: number } | null>(null);
  const [prontos, setProntos] = useState<Pronto[] | null>(null);
  const [barberos, setBarberos] = useState<BarberoOpcion[]>([]);
  const [quien, setQuien] = useState<Record<string, string>>({});
  // Barbero elegido ('' = el primero con lugar). Va en la URL para que sobreviva al regresar.
  const barbero = query.barbero ?? '';
  const atajo = useRef(''); // hora elegida desde "lo más pronto": sobrevive al cambio de día
  const guardado = useMemo(leerCliente, []);

  // El paso sale de la URL, pero nunca se salta uno sin completar.
  const pedido = Math.min(4, Math.max(1, Number(query.paso) || 1)) as Paso;
  const paso: Paso = !servicio ? 1 : pedido >= 3 && !dia ? 2 : pedido >= 4 && !inicio ? 3 : pedido;

  const ir = (n: Paso, conBarbero = barbero) => {
    const q = new URLSearchParams({ ...(query.servicio ? { servicio: query.servicio } : {}), ...(conBarbero ? { barbero: conBarbero } : {}), paso: String(n) });
    conTransicion(() => route(`/reservar?${q}`), n > paso ? 'adelante' : 'atras');
  };
  const atras = () => (paso > 1 ? conTransicion(() => history.back(), 'atras') : route('/'));

  useEffect(() => {
    api<Servicio[]>('/api/servicios')
      .then((l) => {
        setServicios(l);
        // "Reservar de nuevo", "ya te toca" y la lista de espera llegan con el servicio elegido.
        const previo = l.find((s) => s.id === query.servicio);
        if (previo) {
          setServicio(previo);
          if (!query.paso) route(`/reservar?servicio=${previo.id}${query.barbero ? `&barbero=${query.barbero}` : ''}&paso=2`, true);
        }
      })
      .catch((e) => setError(e.message));
    api<Foto[]>('/api/portafolio').then(setFotos).catch(() => {});
    api<{ activo: boolean; tipo: 'porcentaje' | 'monto'; valor: number; minutos: number; para?: 'todos' | 'reglas'; nuevos?: boolean; faltas?: number }>('/api/anticipo').then(setAnticipo).catch(() => {});
    if (query.espera) api(`/api/lista-espera/${query.espera}/salir`, { method: 'POST' }).then(() => toast('Listo, saliste de la lista de espera')).catch(() => {});
  }, []);

  // Días con lugar para la duración del servicio.
  useEffect(() => {
    if (!servicio) return;
    setDias(null);
    setProntos(null);
    api<{ dias: Dia[]; barbero: string | null; barberos?: BarberoOpcion[] }>(`/api/agenda/dias?servicio=${servicio.id}${barbero ? `&barbero=${barbero}` : ''}`)
      .then((r) => {
        const lista = r.barberos ?? [];
        setBarberos(lista);
        // Si el barbero de la URL no hace este servicio, se vuelve a "el primero con lugar".
        if (barbero && !lista.some((b) => b.id === barbero)) return ir(2, '');
        setCerrada(!lista.length);
        setDias(r.dias);
        // El correo de lista de espera trae el día: se elige y se pasa directo a la hora.
        const delCorreo = r.dias.find((d) => d.dia === query.dia && d.libres > 0);
        if (delCorreo && !dia) {
          setDia(delCorreo.dia);
          route(`/reservar?servicio=${servicio.id}${barbero ? `&barbero=${barbero}` : ''}&paso=3`, true);
        } else if (dia && !r.dias.find((d) => d.dia === dia && (d.libres > 0 || d.lleno))) setDia('');
      })
      .catch((e) => toast(e.message));
  }, [servicio?.id, barbero]);

  // Lo más pronto: el primer horario del primer día con lugar y el primero del siguiente día con lugar
  // (si solo hay un día, sus dos primeros). El servidor ya aplica duración, bloqueos y anticipación.
  useEffect(() => {
    if (!servicio || !dias) return;
    const conLugar = dias.filter((d) => d.libres > 0).slice(0, 2);
    if (!conLugar.length) return setProntos([]);
    let vigente = true;
    Promise.all(conLugar.map((d) =>
      api<{ horarios: string[]; quien?: Record<string, string> }>(`/api/agenda/horarios?servicio=${servicio.id}&dia=${d.dia}${barbero ? `&barbero=${barbero}` : ''}`)
        .then((r) => ({ dia: d.dia, horarios: r.horarios, quien: r.quien ?? {} })),
    ))
      .then((l) => {
        if (!vigente) return;
        const conHoras = l.filter((x) => x.horarios.length);
        const res: Pronto[] = conHoras.length > 1
          ? conHoras.slice(0, 2).map((x) => ({ dia: x.dia, inicio: x.horarios[0], quien: x.quien[x.horarios[0]] }))
          : (conHoras[0]?.horarios.slice(0, 2) ?? []).map((h) => ({ dia: conHoras[0].dia, inicio: h, quien: conHoras[0].quien[h] }));
        setProntos(res);
      })
      .catch(() => vigente && setProntos([]));
    return () => { vigente = false; };
  }, [servicio?.id, dias]);

  const elegirPronto = (p: Pronto) => {
    atajo.current = p.inicio;
    setDia(p.dia);
    setInicio(p.inicio);
    vibrar(10);
    ir(4);
  };

 // Mismo cálculo que el servidor: porcentaje o monto fijo, nunca más que el precio ni menos de $10.
  const calculado = anticipo?.activo && servicio
    ? Math.min(Number(servicio.precio), Math.max(10, anticipo.tipo === 'porcentaje' ? Math.round((Number(servicio.precio) * anticipo.valor) / 100) : Math.round(anticipo.valor)))
    : 0;
  // Con "todos" el anticipo es seguro; con reglas depende de su historial y solo se avisa.
  const montoAnticipo = anticipo?.para === 'todos' ? calculado : 0;
  const posibleAnticipo = !montoAnticipo && calculado && (anticipo?.nuevos !== false || (anticipo?.faltas ?? 0) > 0) ? calculado : 0;
  const quienes = anticipo?.nuevos !== false
    ? ((anticipo?.faltas ?? 0) > 0 ? 'En tu primera visita (o si tienes faltas previas)' : 'En tu primera visita')
    : 'Si tienes faltas previas';

  const diaLleno = !!dias?.find((d) => d.dia === dia)?.lleno;
  const nombreBarbero = barberos.find((b) => b.id === barbero)?.nombre ?? '';
  // Quién te atendería a la hora elegida ("el primero con lugar" lo decide al reservar).
  const atiende = nombreBarbero || (inicio ? quien[inicio] ?? '' : '');
  const elegirBarbero = (id: string) => {
    if (id === barbero) return;
    vibrar(10);
    setDia('');
    setInicio('');
    route(`/reservar?${new URLSearchParams({ servicio: servicio!.id, ...(id ? { barbero: id } : {}), paso: '2' })}`, true);
  };

  useEffect(() => {
    if (!servicio || !dia) return setHoras(null);
    setHoras(null);
    setInicio(atajo.current);
    atajo.current = '';
    setAnotado('');
    if (dias?.find((d) => d.dia === dia)?.lleno) return setHoras([]);
    api<{ horarios: string[]; quien?: Record<string, string> }>(`/api/agenda/horarios?servicio=${servicio.id}&dia=${dia}${barbero ? `&barbero=${barbero}` : ''}`)
      .then((r) => { setHoras(r.horarios); setQuien(r.quien ?? {}); })
      .catch((e) => toast(e.message));
  }, [servicio?.id, dia, recarga, dias]);

  const franjas = useMemo(() => {
    const g: [string, string[]][] = [['Mañana', []], ['Tarde', []], ['Noche', []]];
    for (const h of horas ?? []) g[horaDe(h) < 12 ? 0 : horaDe(h) < 17 ? 1 : 2][1].push(h);
    return g.filter(([, l]) => l.length);
  }, [horas]);

  // Calendario por mes, semanas de lunes a domingo.
  const meses = useMemo(() => {
    const m = new Map<string, (Dia | null)[]>();
    for (const d of dias ?? []) {
      const k = d.dia.slice(0, 7);
      if (!m.has(k)) m.set(k, Array.from({ length: (diaSemana(d.dia) + 6) % 7 }, () => null));
      m.get(k)!.push(d);
    }
    return [...m.entries()];
  }, [dias]);

  // Fotos del servicio elegido primero.
  const trabajos = useMemo(
    () => (servicio ? [...fotos].sort((a, z) => Number(z.servicio_id === servicio.id) - Number(a.servicio_id === servicio.id)) : fotos),
    [fotos, servicio?.id],
  );

  function datosDe(form: HTMLFormElement) {
    const f = new FormData(form);
    const tel = normalizarTelefono(String(f.get('tel') ?? ''));
    (form.elements.namedItem('tel') as HTMLInputElement).setCustomValidity(tel ? '' : 'Escribe 10 dígitos, por ejemplo 33 1234 5678');
    if (!form.reportValidity()) return null;
    return { f, datos: { nombre: String(f.get('nombre')).trim(), telefono: tel!, email: String(f.get('email')).trim() } };
  }
  const recordar = (d: object) => { try { localStorage.setItem('ss.cliente', JSON.stringify(d)); } catch { /* sin almacenamiento */ } };

  async function reservar(e: Event) {
    e.preventDefault();
    const r = datosDe(e.currentTarget as HTMLFormElement);
    if (!r || !servicio || !inicio) return;
    setEnviando(true);
    try {
      const res = await api<{ token: string; pago_url?: string }>('/api/citas', {
        method: 'POST',
        headers: await cabeceraCaptcha(),
        json: { servicio_id: servicio.id, barbero_id: barbero || null, inicio, ...r.datos, notas: String(r.f.get('notas') ?? ''), sitio: String(r.f.get('sitio') ?? '') },
      });
      recordar(r.datos);
      vibrar(30);
      // Con anticipo: directo a Mercado Pago; al terminar regresa a la página de la cita.
      if (res.pago_url) { history.replaceState(null, '', `/cita/${res.token}?nueva=1`); location.assign(res.pago_url); return; }
      route(`/cita/${res.token}?nueva=1`);
    } catch (err) {
      toast((err as Error).message);
      reiniciarCaptcha();
      // Si alguien ganó el horario, regresa a elegir hora con la lista al día.
      if ((err as { status?: number }).status === 409) { setRecarga((n) => n + 1); ir(3); }
    } finally {
      setEnviando(false);
    }
  }

  async function anotarme(e: Event) {
    e.preventDefault();
    const r = datosDe(e.currentTarget as HTMLFormElement);
    if (!r || !servicio) return;
    setEnviando(true);
    try {
      await api('/api/lista-espera', { method: 'POST', headers: await cabeceraCaptcha(), json: { servicio_id: servicio.id, barbero_id: barbero || null, dia, ...r.datos, sitio: String(r.f.get('sitio') ?? '') } });
      recordar(r.datos);
      setAnotado(dia);
      vibrar(30);
    } catch (err) {
      toast((err as Error).message);
      reiniciarCaptcha();
    } finally {
      setEnviando(false);
    }
  }

  const camposCliente = (
    <>
      <label class="campo">
        <span>Nombre</span>
        <input name="nombre" required minLength={2} maxLength={80} autocomplete="name" autocapitalize="words" enterKeyHint="next" defaultValue={guardado.nombre} />
      </label>
      <label class="campo">
        <span>WhatsApp (10 dígitos)</span>
        <input name="tel" type="tel" required inputMode="tel" autocomplete="tel-national" placeholder="33 1234 5678" enterKeyHint="next" defaultValue={guardado.telefono}
          onInput={(e) => e.currentTarget.setCustomValidity('')} />
      </label>
      <label class="campo">
        <span>Correo</span>
        <input name="email" type="email" required autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck={false} enterKeyHint="next" defaultValue={guardado.email} />
      </label>
      <label class="trampa" aria-hidden="true">Sitio web <input name="sitio" tabIndex={-1} autocomplete="off" /></label>
      <Captcha />
    </>
  );

  return (
    <main class="pantalla sin-nav">
      <Barra titulo="Reserva tu cita" marca="renew" onAtras={atras}>
        <button type="button" class="icon-btn tocable" aria-label="Compartir enlace para reservar" onClick={() => setQr(true)}><Icono n="compartir" /></button>
      </Barra>
      <Compartir abierta={qr} onCerrar={() => setQr(false)} inicial="reservar" />
      <div class="progreso-pasos" role="progressbar" aria-label="Avance de la reserva" aria-valuemin={1} aria-valuemax={4} aria-valuenow={paso}>
        <span style={`width:${paso * 25}%`} />
      </div>
      <div class="contenido paso-reserva">
        <p class={paso === 1 ? 'sr' : 'paso-de'}>Paso {paso} de 4</p>
        <h1 class={paso === 1 ? 'sr' : 'title-l'} style="margin:0 0 16px" tabIndex={-1}>{TITULOS[paso - 1]}</h1>
        {error && <p class="aviso error">{error}</p>}

        {paso > 1 && servicio && (
          <div class="eleccion">
            <button type="button" class="chip tocable" onClick={() => ir(1)} aria-label={`Servicio: ${servicio.nombre}. Cambiar`}><Icono n="tijeras" />{servicio.nombre}</button>
            {paso > 2 && barberos.length > 1 && (
              <button type="button" class="chip tocable" onClick={() => ir(2)} aria-label={`Barbero: ${nombreBarbero || 'el primero con lugar'}. Cambiar`}>
                <Icono n="clientes" />{nombreBarbero ? primerNombre(nombreBarbero) : 'Cualquiera'}
              </button>
            )}
            {paso > 2 && dia && <button type="button" class="chip tocable" onClick={() => ir(2)} aria-label={`Día: ${diaLargo(dia)}. Cambiar`}><Icono n="calendario" />{capital(diaCorto(dia))} {numDia(dia)}</button>}
            {paso > 3 && inicio && <button type="button" class="chip tocable" onClick={() => ir(3)} aria-label={`Hora: ${horaCita(inicio)}. Cambiar`}><Icono n="reloj" />{horaCita(inicio)}</button>}
          </div>
        )}

        {paso === 1 && (
          <PortadaBarberia servicios={servicios} fotos={trabajos} elegido={servicio?.id} onElegir={(s) => { setServicio(s); ir(2); }} onFoto={setVerFoto} />
        )}

        {paso === 2 && (
          <>
            {cerrada && <p class="aviso info">La agenda en línea abre muy pronto. Mientras, escríbenos por WhatsApp.</p>}
            {barberos.length > 1 && (
              <section class="con-quien" aria-labelledby="con-quien-t">
                <h2 id="con-quien-t" class="title-s">¿Con quién?</h2>
                <div class="chips con-quien-lista" role="group" aria-labelledby="con-quien-t">
                  {[{ id: '', nombre: 'El primero con lugar' }, ...barberos].map((b) => (
                    <button key={b.id || 'cualquiera'} type="button" class="chip tocable" aria-pressed={barbero === b.id} onClick={() => elegirBarbero(b.id)}>
                      {barbero === b.id && <Icono n="check" />}{b.id ? primerNombre(b.nombre) : b.nombre}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {!cerrada && (prontos === null ? dias?.some((d) => d.libres) : prontos.length > 0) && (
              <section class="prontos" aria-labelledby="prontos-t">
                <h2 id="prontos-t" class="title-s"><Icono n="reloj" />Lo más pronto</h2>
                <div class="prontos-lista">
                  {prontos === null
                    ? [0, 1].map((i) => <div key={i} class="esqueleto" style="min-height:56px" />)
                    : prontos.map((p) => (
                      <button key={p.inicio} type="button" class="pronto tocable" onClick={() => elegirPronto(p)}
                        aria-label={`${diaLargo(p.dia)}, ${horaCita(p.inicio)}${!barbero && p.quien && barberos.length > 1 ? ` con ${primerNombre(p.quien)}` : ''}. Apartar este horario`}>
                        <small>{cuandoTxt(p.dia)}</small>
                        <b>{horaCita(p.inicio)}</b>
                        {!barbero && p.quien && barberos.length > 1 && <small>con {primerNombre(p.quien)}</small>}
                      </button>
                    ))}
                </div>
                <p class="muted leyenda-cal">O elige otro día en el calendario.</p>
              </section>
            )}
            {!dias && <div class="calendario">{Array.from({ length: 21 }, (_, i) => <div key={i} class="esqueleto" style="aspect-ratio:1" />)}</div>}
            {dias && !cerrada && meses.map(([mes, celdas]) => (
              <section key={mes} class="mes" aria-label={capital(new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(`${mes}-15T12:00:00Z`)))}>
                <h2 class="title-s">{capital(new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(`${mes}-15T12:00:00Z`)))}</h2>
                <div class="calendario" role="radiogroup">
                  {SEMANA_CORTA.map((s, i) => <span key={i} class="cab" aria-hidden="true">{s}</span>)}
                  {celdas.map((d, i) =>
                    d ? (
                      <label key={d.dia} class={`celda opcion tocable ${d.lleno ? 'lleno' : ''} ${d.libres ? 'con-lugar' : ''}`}>
                        <input type="radio" name="dia" value={d.dia} disabled={!d.libres && !d.lleno} checked={dia === d.dia}
                          onClick={() => { setDia(d.dia); ir(3); }}
                          aria-label={`${diaLargo(d.dia)}${d.libres ? `, ${d.libres} horarios` : d.lleno ? ', lleno, lista de espera' : ', sin lugar'}`} />
                        <b>{numDia(d.dia)}</b>
                        <small>{d.lleno ? 'Lleno' : d.libres ? `${d.libres}` : ''}</small>
                      </label>
                    ) : <span key={`v${i}`} />,
                  )}
                </div>
              </section>
            ))}
            {dias && !cerrada && <p class="muted leyenda-cal">El número es cuántos horarios quedan. “Lleno” te deja anotarte en la lista de espera.</p>}
            {dias && !dias.some((d) => d.libres || d.lleno) && !cerrada && <p class="vacio">No hay lugares en los próximos 50 días.</p>}
          </>
        )}

        {paso === 3 && (
          <>
            <p class="muted" style="margin:0 0 12px">{diaLargo(dia)}</p>
            {!horas && <div class="horas">{Array.from({ length: 6 }, (_, i) => <div key={i} class="esqueleto" style="min-height:48px" />)}</div>}
            {horas && !horas.length && !diaLleno && (
              <div class="vacio" style="display:grid;gap:12px;justify-items:center">
                Ya no hay horarios este día.
                <button type="button" class="btn tonal tocable" onClick={() => ir(2)}>Elegir otro día</button>
              </div>
            )}
            {diaLleno && (anotado === dia ? (
              <div class="espera-card" role="status">
                <b><Icono n="check" /> Estás en la lista del {diaLargo(dia).toLowerCase()}</b>
                <span>Si alguien cancela, te mandamos un correo para que apartes el lugar. Mientras, puedes elegir otro día.</span>
                <button type="button" class="btn tocable" onClick={() => ir(2)}>Elegir otro día</button>
              </div>
            ) : (
              <form class="espera-card" onSubmit={anotarme}>
                <b><Icono n="espera" /> Este día está lleno</b>
                <span>Anótate en la lista de espera y te avisamos por correo si se libera un lugar.</span>
                {camposCliente}
                <button class="btn filled tocable" disabled={enviando}>{enviando ? 'Anotando…' : 'Avisarme si se libera'}</button>
              </form>
            ))}
            <div style="display:grid;gap:16px">
              {franjas.map(([nombre, lista]) => (
                <div class={`franja ${FRANJA_ICONO[nombre]}`} key={nombre}>
                  <h3><Icono n={FRANJA_ICONO[nombre]} />{nombre}<small>{lista.length} {lista.length === 1 ? 'horario' : 'horarios'}</small></h3>
                  <div class="horas" role="radiogroup" aria-label={nombre}>
                    {lista.map((h) => (
                      <label key={h} class="hora opcion tocable">
                        <input type="radio" name="hora" value={h} checked={inicio === h} onClick={() => { setInicio(h); ir(4); }} />
                        {horaCita(h)}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {paso === 4 && servicio && (
          <form class="form" id="reserva" onSubmit={reservar}>
            <div class="boleto">
              <span class="title-m">{diaLargo(dia)}</span>
              <span>{horaCita(inicio)} · {servicio.nombre} · {duracionTxt(servicio.duracion_min)}</span>
              {barberos.length > 1 && <span>{atiende ? `Te atiende ${primerNombre(atiende)}` : 'Te atiende el primero con lugar'}</span>}
              <span class="muted">{dinero(Number(servicio.precio))} · {montoAnticipo ? `anticipo de ${dinero(montoAnticipo)} ahora, el resto en la barbería` : 'se paga en la barbería'}</span>
            </div>
            {camposCliente}
            <small class="ayuda" style="margin-top:-8px">Te mandamos la confirmación y un recordatorio unas horas antes.</small>
            {posibleAnticipo > 0 && (
              <p class="aviso-anticipo"><Icono n="candado" /><span>{quienes}, para apartar se pide un anticipo de <b>{dinero(posibleAnticipo)}</b> con Mercado Pago (tarjeta, OXXO o saldo). Si te toca, te llevamos a pagarlo al reservar; el resto lo pagas en la barbería.</span></p>
            )}
            {montoAnticipo > 0 && (
              <p class="aviso-anticipo"><Icono n="candado" /><span>Para apartar tu lugar pagas un anticipo de <b>{dinero(montoAnticipo)}</b> con Mercado Pago (tarjeta, OXXO o saldo). El resto lo pagas en la barbería. Tienes {anticipo!.minutos} minutos para pagarlo.</span></p>
            )}
            <label class="campo">
              <span>Notas (opcional)</span>
              <input name="notas" maxLength={300} autocomplete="off" enterKeyHint="send" placeholder="Algo que debamos saber" />
            </label>
          </form>
        )}
      </div>

      {paso === 4 && servicio && (
        <div class="resumen-cita">
          <div class="txt">
            <b>{capital(diaCorto(dia))} {numDia(dia)} · {horaCita(inicio)}</b>
            <small>{servicio.nombre}{barberos.length > 1 && atiende ? ` con ${primerNombre(atiende)}` : ''} · {dinero(Number(servicio.precio))}{montoAnticipo ? ` · anticipo ${dinero(montoAnticipo)}` : ''}</small>
          </div>
          <button type="submit" form="reserva" class="btn filled grande tocable" disabled={enviando}>
            {enviando ? (montoAnticipo ? 'Abriendo pago…' : 'Reservando…') : montoAnticipo ? `Pagar ${dinero(montoAnticipo)}` : 'Reservar'}
          </button>
        </div>
      )}

      <Hoja abierta={!!verFoto} onCerrar={() => setVerFoto(null)} titulo={verFoto?.descripcion || 'Trabajo de la barbería'}>
        {verFoto && (
          <div class="visor">
            <img src={verFoto.imagen} alt={verFoto.descripcion || 'Corte hecho en la barbería'} />
            {(() => {
              const s = servicios?.find((x) => x.id === verFoto.servicio_id);
              return s && (
                <button type="button" class="btn filled grande tocable" onClick={() => { setVerFoto(null); setServicio(s); setTimeout(() => ir(2), 300); }}>
                  Reservar {s.nombre}
                </button>
              );
            })()}
          </div>
        )}
      </Hoja>
    </main>
  );
}
