import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api } from '../api';
import { Barra } from '../components/Barra';
import { Hoja } from '../components/Hoja';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import { vibrar } from '../components/ripple';
import { dinero } from '../formato';
import type { Servicio } from '../../shared/tipos';
import { normalizarTelefono } from '../../shared/telefono';
import { capital, diaCorto, diaLargo, duracionTxt, horaCita, horaDe, llevarA, mesCorto, numDia } from './util';

// Reserva pública estilo Weibook: servicio → día → hora → datos. Sin cuenta.
interface Dia { dia: string; libres: number; lleno?: boolean }
interface Foto { id: string; imagen: string; servicio_id: string | null; descripcion: string }

const leerCliente = () => {
  try { return JSON.parse(localStorage.getItem('ss.cliente') || '{}') as { nombre?: string; telefono?: string; email?: string }; } catch { return {}; }
};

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
  const pasoDia = useRef<HTMLFieldSetElement>(null);
  const pasoHora = useRef<HTMLFieldSetElement>(null);
  const pasoDatos = useRef<HTMLFieldSetElement>(null);
  const guardado = useMemo(leerCliente, []);

  useEffect(() => {
    api<Servicio[]>('/api/servicios')
      .then((l) => {
        setServicios(l);
        // "Reservar de nuevo" y el correo de "ya te toca" llegan con el servicio elegido.
        const previo = l.find((s) => s.id === query.servicio);
        if (previo) setServicio(previo);
      })
      .catch((e) => setError(e.message));
    api<Foto[]>('/api/portafolio').then(setFotos).catch(() => {});
    // Enlace "Salir de la lista" del correo de lista de espera.
    if (query.espera) api(`/api/lista-espera/${query.espera}/salir`, { method: 'POST' }).then(() => toast('Listo, saliste de la lista de espera')).catch(() => {});
  }, []);

  // Al elegir servicio: días con lugar para esa duración.
  useEffect(() => {
    if (!servicio) return;
    setDias(null);
    api<{ dias: Dia[]; barbero: string | null }>(`/api/agenda/dias?servicio=${servicio.id}`)
      .then((r) => {
        setCerrada(!r.barbero);
        setDias(r.dias);
        // Mantiene el día elegido si aún tiene lugar; si no, el primero disponible.
        // El correo de lista de espera llega con el día; si no, se queda el elegido o el primero con lugar.
        const pedido = r.dias.find((d) => d.dia === (dia || query.dia) && (d.libres > 0 || d.lleno));
        setDia(pedido?.dia ?? r.dias.find((d) => d.libres > 0)?.dia ?? '');
      })
      .catch((e) => toast(e.message));
  }, [servicio?.id]);

  const diaLleno = !!dias?.find((d) => d.dia === dia)?.lleno;

  useEffect(() => {
    if (!servicio || !dia) return setHoras(null);
    setHoras(null);
    setInicio('');
    setAnotado('');
    if (dias?.find((d) => d.dia === dia)?.lleno) return setHoras([]);
    api<{ horarios: string[] }>(`/api/agenda/horarios?servicio=${servicio.id}&dia=${dia}`)
      .then((r) => setHoras(r.horarios))
      .catch((e) => toast(e.message));
  }, [servicio?.id, dia, recarga, dias]);

  // Fotos del servicio elegido primero.
  const trabajos = useMemo(
    () => (servicio ? [...fotos].sort((a, z) => Number(z.servicio_id === servicio.id) - Number(a.servicio_id === servicio.id)) : fotos),
    [fotos, servicio?.id],
  );

  async function anotarme(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    const tel = normalizarTelefono(String(f.get('tel') ?? ''));
    const campoTel = form.elements.namedItem('tel') as HTMLInputElement;
    campoTel.setCustomValidity(tel ? '' : 'Escribe 10 dígitos, por ejemplo 33 1234 5678');
    if (!form.reportValidity() || !servicio) return;
    const datos = { nombre: String(f.get('nombre')).trim(), telefono: tel!, email: String(f.get('email')).trim() };
    setEnviando(true);
    try {
      await api('/api/lista-espera', { method: 'POST', json: { servicio_id: servicio.id, dia, ...datos, sitio: String(f.get('sitio') ?? '') } });
      try { localStorage.setItem('ss.cliente', JSON.stringify(datos)); } catch { /* sin almacenamiento */ }
      setAnotado(dia);
      vibrar(30);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  const franjas = useMemo(() => {
    const g: [string, string[]][] = [['Mañana', []], ['Tarde', []], ['Noche', []]];
    for (const h of horas ?? []) g[horaDe(h) < 12 ? 0 : horaDe(h) < 17 ? 1 : 2][1].push(h);
    return g.filter(([, l]) => l.length);
  }, [horas]);

  async function reservar(e: Event) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    const tel = normalizarTelefono(String(f.get('tel') ?? ''));
    const campoTel = form.elements.namedItem('tel') as HTMLInputElement;
    campoTel.setCustomValidity(tel ? '' : 'Escribe 10 dígitos, por ejemplo 33 1234 5678');
    if (!form.reportValidity()) return;
    if (!servicio || !inicio) return toast('Elige servicio, día y hora');
    const datos = { nombre: String(f.get('nombre')).trim(), telefono: tel!, email: String(f.get('email')).trim() };
    setEnviando(true);
    try {
      const r = await api<{ token: string }>('/api/citas', {
        method: 'POST',
        json: { servicio_id: servicio.id, inicio, ...datos, notas: String(f.get('notas') ?? ''), sitio: String(f.get('sitio') ?? '') },
      });
      try { localStorage.setItem('ss.cliente', JSON.stringify(datos)); } catch { /* sin almacenamiento */ }
      vibrar(30);
      route(`/cita/${r.token}?nueva=1`);
    } catch (err) {
      toast((err as Error).message);
      // Si alguien ganó el horario, refresca las horas del día.
      if ((err as { status?: number }).status === 409) setRecarga((n) => n + 1);
    } finally {
      setEnviando(false);
    }
  }

  const listo = servicio && inicio;

  return (
    <main class="pantalla sin-nav">
      <Barra titulo="Reserva tu cita" atras="/" />
      <form class="contenido entra form" onSubmit={reservar} style="gap:24px" id="reserva">
        <p class="muted" style="margin:0">Renew Style · Marina Mazatlán 892, Zapopan. No necesitas cuenta.</p>
        {error && <p class="aviso error">{error}</p>}

        {trabajos.length > 0 && (
          <section aria-label="Trabajos de Snoop" style="display:grid;gap:8px">
            <h2 class="title-s" style="margin:0">Trabajos de Snoop</h2>
            <div class="trabajos">
              {trabajos.map((f) => (
                <button key={f.id} type="button" class="tocable" onClick={() => setVerFoto(f)} aria-label={f.descripcion || 'Ver foto'}>
                  <img src={f.imagen} alt="" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          </section>
        )}

        <fieldset class={`paso ${servicio ? 'hecho' : ''}`}>
          <legend><span class="num">{servicio ? <Icono n="check" /> : 1}</span>Servicio</legend>
          <div class="servicios">
            {!servicios && !error && [1, 2, 3].map((n) => <div key={n} class="esqueleto" style="min-height:72px" />)}
            {servicios?.map((s) => (
              <label key={s.id} class="servicio opcion tocable">
                <input type="radio" name="servicio" value={s.id} required checked={servicio?.id === s.id}
                  onChange={() => { setServicio(s); llevarA(pasoDia.current); }} />
                <span class="txt">
                  <b>{s.nombre}{s.es_paquete && <span class="marca-paquete">Incluye perfume</span>}</b>
                  <small>{duracionTxt(s.duracion_min)}{s.descripcion ? ` · ${s.descripcion}` : ''}</small>
                </span>
                <span class="precio">{dinero(Number(s.precio))}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {servicio && (
          <fieldset class={`paso entra ${dia ? 'hecho' : ''}`} ref={pasoDia}>
            <legend><span class="num">2</span>Día</legend>
            {cerrada && <p class="aviso info">La agenda en línea abre muy pronto. Mientras, escríbenos por WhatsApp.</p>}
            {!dias && <div class="dias">{Array.from({ length: 6 }, (_, i) => <div key={i} class="dia esqueleto" />)}</div>}
            {dias && !cerrada && (
              <>
                {dia && <span class="mes-dias">{capital(diaLargo(dia))}</span>}
                <div class="dias" role="radiogroup" aria-label="Día">
                  {dias.map((d, i) => (
                    <label key={d.dia} class={`dia opcion tocable ${i === 0 ? 'hoy' : ''} ${d.lleno ? 'lleno' : ''}`} title={d.libres ? `${d.libres} horarios` : d.lleno ? 'Lleno: lista de espera' : 'Sin lugar'}>
                      <input type="radio" name="dia" value={d.dia} disabled={!d.libres && !d.lleno} checked={dia === d.dia}
                        onChange={() => { setDia(d.dia); llevarA(pasoHora.current); }}
                        aria-label={`${diaLargo(d.dia)}${d.libres ? '' : d.lleno ? ', lleno, lista de espera' : ', sin lugar'}`} />
                      <small>{i === 0 ? 'Hoy' : i === 1 ? 'Mañ' : diaCorto(d.dia)}</small>
                      <b>{numDia(d.dia)}</b>
                      <small>{d.lleno ? 'Lleno' : numDia(d.dia) === 1 || i === 0 ? mesCorto(d.dia) : ''}</small>
                    </label>
                  ))}
                </div>
                {!dias.some((d) => d.libres || d.lleno) && <p class="vacio">No hay lugares en los próximos 50 días.</p>}
              </>
            )}
          </fieldset>
        )}

        {servicio && dia && (
          <fieldset class={`paso entra ${inicio ? 'hecho' : ''}`} ref={pasoHora}>
            <legend><span class="num">3</span>Hora</legend>
            {!horas && <div class="horas">{Array.from({ length: 8 }, (_, i) => <div key={i} class="esqueleto" style="min-height:48px" />)}</div>}
            {horas && !horas.length && !diaLleno && <p class="vacio" style="padding:16px">Ya no hay horarios este día. Prueba otro.</p>}
            {diaLleno && (anotado === dia ? (
              <div class="espera-card" role="status">
                <b><Icono n="check" /> Estás en la lista del {diaLargo(dia).toLowerCase()}</b>
                <span>Si alguien cancela, te mandamos un correo para que apartes el lugar. Mientras, puedes elegir otro día.</span>
              </div>
            ) : (
              <div class="espera-card">
                <b><Icono n="espera" /> Este día está lleno</b>
                <span>Anótate en la lista de espera y te avisamos por correo si se libera un lugar.</span>
                <label class="campo"><span>Nombre</span><input form="espera" name="nombre" required minLength={2} maxLength={80} autocomplete="name" autocapitalize="words" defaultValue={guardado.nombre} /></label>
                <label class="campo"><span>WhatsApp (10 dígitos)</span><input form="espera" name="tel" type="tel" required inputMode="tel" autocomplete="tel-national" placeholder="33 1234 5678" defaultValue={guardado.telefono} onInput={(e) => e.currentTarget.setCustomValidity('')} /></label>
                <label class="campo"><span>Correo</span><input form="espera" name="email" type="email" required autocomplete="email" autocapitalize="none" spellcheck={false} defaultValue={guardado.email} /></label>
                <label class="trampa" aria-hidden="true">Sitio web <input form="espera" name="sitio" tabIndex={-1} autocomplete="off" /></label>
                <button form="espera" class="btn filled tocable" disabled={enviando}>{enviando ? 'Anotando…' : 'Avisarme si se libera'}</button>
              </div>
            ))}
            {franjas.map(([nombre, lista]) => (
              <div class="franja" key={nombre}>
                <h3>{nombre}</h3>
                <div class="horas" role="radiogroup" aria-label={nombre}>
                  {lista.map((h) => (
                    <label key={h} class="hora opcion tocable">
                      <input type="radio" name="hora" value={h} checked={inicio === h} onChange={() => { setInicio(h); llevarA(pasoDatos.current); }} />
                      {horaCita(h)}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        )}

        {inicio && (
          <fieldset class="paso entra" ref={pasoDatos}>
            <legend><span class="num">4</span>Tus datos</legend>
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
              <small class="ayuda">Te mandamos la confirmación y un recordatorio unas horas antes.</small>
            </label>
            <label class="campo">
              <span>Notas (opcional)</span>
              <input name="notas" maxLength={300} autocomplete="off" enterKeyHint="send" placeholder="Algo que Snoop deba saber" />
            </label>
            <label class="trampa" aria-hidden="true">Sitio web <input name="sitio" tabIndex={-1} autocomplete="off" /></label>
          </fieldset>
        )}
      </form>
      <form id="espera" onSubmit={anotarme} hidden />

      <Hoja abierta={!!verFoto} onCerrar={() => setVerFoto(null)} titulo={verFoto?.descripcion || 'Trabajo de Snoop'}>
        {verFoto && (
          <div class="visor">
            <img src={verFoto.imagen} alt={verFoto.descripcion || 'Corte hecho por Snoop'} />
            {(() => {
              const s = servicios?.find((x) => x.id === verFoto.servicio_id);
              return s && (
                <button type="button" class="btn filled grande tocable" onClick={() => { setServicio(s); setVerFoto(null); setTimeout(() => llevarA(pasoDia.current), 350); }}>
                  Reservar {s.nombre}
                </button>
              );
            })()}
          </div>
        )}
      </Hoja>

      {listo && (
        <div class="resumen-cita">
          <div class="txt">
            <b>{capital(diaCorto(dia))} {numDia(dia)} · {horaCita(inicio)}</b>
            <small>{servicio.nombre} · {dinero(Number(servicio.precio))}</small>
          </div>
          <button type="submit" form="reserva" class="btn filled grande tocable" disabled={enviando}>
            {enviando ? 'Reservando…' : 'Reservar'}
          </button>
        </div>
      )}
    </main>
  );
}
