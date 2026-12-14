import { useEffect, useMemo, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { GIROS, PALETAS, giroPorId } from '../../shared/giros';
import { PLANES, DIAS_PRUEBA } from '../../shared/planes';
import { aSlug, type Colores } from '../../shared/tipos';
import { dinero, duracion } from '../formato';
import { api, entrar, iniciarSesion, cargarYo, sesion, metodos, cargarMetodos } from '../api';
import { aplicarColores, paletasDesdeImagen, reducirImagen } from '../tema';
import { BotonGoogle } from '../components/AccesoRapido';
import { Icono, Logo, MarcaSoft } from '../components/ui';

const PASOS = ['Plan', 'Giro', 'Negocio', 'Servicios', 'Apariencia', 'Cuenta'];

export function Registro() {
  const { route, query } = useLocation();
  const demo = query.demo === '1';
  const [paso, setPaso] = useState(0);
  const [plan, setPlan] = useState(PLANES.some((p) => p.id === query.plan) ? query.plan : 'pro');
  const [giro, setGiro] = useState(GIROS.some((g) => g.id === query.giro) ? query.giro : '');
  const [negocio, setNegocio] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTocado, setSlugTocado] = useState(false);
  const [libre, setLibre] = useState<boolean | null>(null);
  const [atiende, setAtiende] = useState(true);
  const [servicios, setServicios] = useState<number[]>([]);
  const [colores, setColores] = useState<Colores>(PALETAS[0].colores);
  const [logo, setLogo] = useState<string | null>(null);
  const [sugeridas, setSugeridas] = useState<Colores[]>([]);
  const [cuenta, setCuenta] = useState({ nombre: '', correo: '', telefono: '', password: '' });
  const [acepto, setAcepto] = useState(false);
  const [verPass, setVerPass] = useState(false);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const g = giro ? giroPorId(giro) : null;
  const conCuenta = !demo && !!sesion.value; // entró con Google: no pide correo ni contraseña

  // Volviendo de Google: recupera lo que ya había elegido y salta al último paso.
  useEffect(() => {
    iniciarSesion();
    cargarMetodos();
    if (query.google !== '1') return;
    try {
      const e = JSON.parse(sessionStorage.getItem('registro') ?? 'null');
      if (e) {
        setPlan(e.plan); setGiro(e.giro); setNegocio(e.negocio); setSlug(e.slug); setSlugTocado(true); setAtiende(e.atiende); setColores(e.colores); setLogo(e.logo);
        setTimeout(() => { setServicios(e.servicios); setPaso(5); }, 0);
      }
    } catch { /* nada guardado */ }
  }, []);
  useEffect(() => { if (sesion.value && !cuenta.nombre) setCuenta((c) => ({ ...c, nombre: (sesion.value?.user.user_metadata?.full_name as string) ?? '' })); }, [sesion.value]);
  // Por si Google regresa con redirección: guarda lo elegido para retomarlo al volver.
  const guardarEstado = () => sessionStorage.setItem('registro', JSON.stringify({ plan, giro, negocio, slug, atiende, servicios, colores, logo }));

  // Al elegir giro: servicios sugeridos marcados y su paleta.
  useEffect(() => {
    if (!g) return;
    setServicios(g.servicios.map((_, i) => i));
    if (!logo) setColores(g.colores);
  }, [giro]);

  useEffect(() => {
    if (!slugTocado) setSlug(aSlug(negocio));
  }, [negocio]);

  useEffect(() => {
    if (slug.length < 3) return setLibre(null);
    const t = setTimeout(() => api<{ libre: boolean }>(`/api/slug-libre?slug=${encodeURIComponent(slug)}`).then((r) => setLibre(r.libre)).catch(() => setLibre(null)), 350);
    return () => clearTimeout(t);
  }, [slug]);

  // Vista previa en vivo con los colores elegidos.
  useEffect(() => {
    aplicarColores(colores);
    return () => aplicarColores(null);
  }, [colores]);

  const puede = useMemo(
    () => [!!plan, !!giro, negocio.trim().length >= 2 && (demo || libre === true), true, true, demo || (cuenta.nombre.trim().length >= 2 && (conCuenta || (/\S+@\S+\.\S+/.test(cuenta.correo) && cuenta.password.length >= 8)) && acepto)][paso],
    [paso, plan, giro, negocio, libre, cuenta, acepto, demo, conCuenta],
  );

  const subirLogo = async (f: File | undefined) => {
    if (!f) return;
    const url = await reducirImagen(f);
    setLogo(url);
    const ps = await paletasDesdeImagen(url).catch(() => []);
    setSugeridas(ps);
    if (ps[0]) setColores(ps[0]);
  };

  const siguiente = async (e?: Event) => {
    e?.preventDefault();
    setError('');
    if (!puede) return;
    if (paso < PASOS.length - 1) {
      setPaso(paso + 1);
      scrollTo({ top: 0 });
      return;
    }
    setEnviando(true);
    if (demo) {
      try {
        const r = await api<{ correo: string; password: string }>('/api/demo', { method: 'POST', json: { plan, giro, negocio, nombre: cuenta.nombre, atiende, servicios, colores, logo } });
        localStorage.removeItem('negocio');
        await entrar(r.correo, r.password);
        route('/panel?bienvenida=1');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setEnviando(false);
      }
      return;
    }
    try {
      await api('/api/registro', { method: 'POST', json: { plan, giro, negocio, slug, atiende, servicios, colores, logo, acepto, ...cuenta } });
      localStorage.removeItem('negocio');
      sessionStorage.removeItem('registro');
      if (conCuenta) await cargarYo();
      else await entrar(cuenta.correo, cuenta.password);
      route('/panel?bienvenida=1');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <header class="barra-sup">
        <MarcaSoft />
        <span class="crece" />
        <span class="chico tenue">{demo ? 'Demo · ' : ''}Paso {paso + 1} de {PASOS.length}</span>
      </header>
      {demo && <div class="cinta-demo">Demostración: elige como si fuera tu negocio. Al final entras al panel con citas de ejemplo; todo se borra en 1 hora.</div>}
      <main class="pagina angosta">
        <div class="progreso mb" role="progressbar" aria-valuemin={1} aria-valuemax={PASOS.length} aria-valuenow={paso + 1} aria-label="Avance del registro">
          <div style={{ width: `${((paso + 1) / PASOS.length) * 100}%` }} />
        </div>
        <form onSubmit={siguiente} class="columna">
          {paso === 0 && (
            <>
              <h1 tabIndex={-1}>Elige tu plan</h1>
              <p class="tenue">Los primeros {DIAS_PRUEBA} días son gratis y sin tarjeta. Puedes cambiar de plan cuando quieras.</p>
              {PLANES.map((p) => (
                <label class="opcion">
                  <input type="radio" name="plan" checked={plan === p.id} onChange={() => setPlan(p.id)} />
                  <span class="crece">
                    <b>{p.nombre}</b> · {dinero(p.precio)}/mes
                    <br />
                    <small class="tenue">{p.incluye.slice(p.id === 'basico' ? 0 : 1, 4).join(' · ')}</small>
                  </span>
                </label>
              ))}
            </>
          )}

          {paso === 1 && (
            <>
              <h1 tabIndex={-1}>¿A qué se dedica tu negocio?</h1>
              <p class="tenue">Con esto te sugerimos servicios, precios y colores. Todo se puede cambiar después.</p>
              {(['Belleza', 'Bienestar', 'Salud', 'Otros'] as const).map((grupo) => (
                <fieldset style={{ border: 0, padding: 0, margin: 0 }} class="columna">
                  <legend class="tenue chico" style={{ fontWeight: 700, marginBottom: 8 }}>{grupo}</legend>
                  {GIROS.filter((x) => x.grupo === grupo).map((x) => (
                    <label class="opcion">
                      <input type="radio" name="giro" class="sr" checked={giro === x.id} onChange={() => setGiro(x.id)} />
                      <Icono n={x.icono} />
                      <span class="crece">{x.nombre}</span>
                      {giro === x.id && <Icono n="check_circle" lleno />}
                    </label>
                  ))}
                </fieldset>
              ))}
            </>
          )}

          {paso === 2 && g && (
            <>
              <h1 tabIndex={-1}>Tu negocio</h1>
              <label class="campo">
                Nombre del negocio
                <input value={negocio} onInput={(e) => setNegocio((e.target as HTMLInputElement).value)} placeholder={g.id === 'barberia' ? 'Barbershop Zapopan' : 'Mi negocio'} required autocomplete="organization" maxLength={60} />
              </label>
              {!demo && <label class="campo">
                Dirección de tu página
                <div class="fila" style={{ flexWrap: 'nowrap' }}>
                  <input value={slug} onInput={(e) => { setSlugTocado(true); setSlug(aSlug((e.target as HTMLInputElement).value)); }} aria-describedby="slug-ayuda" required />
                </div>
                <small id="slug-ayuda">
                  {slug ? <>Tu página: <b>{location.host}/n/{slug}</b> {libre === true && '✓ disponible'}{libre === false && <span class="error"> ocupada, prueba otra</span>}</> : 'Solo letras, números y guiones.'}
                </small>
              </label>}
              <label class="opcion">
                <input type="checkbox" checked={atiende} onChange={(e) => setAtiende((e.target as HTMLInputElement).checked)} />
                <span>
                  <b>Yo también atiendo clientes</b>
                  <br />
                  <small class="tenue">Aparecerás como {g.profesional.toLowerCase()} en la agenda. Después agregas a tu equipo.</small>
                </span>
              </label>
            </>
          )}

          {paso === 3 && g && (
            <>
              <h1 tabIndex={-1}>Tus servicios</h1>
              <p class="tenue">Te dejamos algunos típicos de {g.nombre.toLowerCase()}. Desmarca los que no hagas; precios y duración los ajustas en el panel.</p>
              {g.servicios.map((s, i) => (
                <label class="opcion">
                  <input type="checkbox" checked={servicios.includes(i)} onChange={(e) => setServicios((e.target as HTMLInputElement).checked ? [...servicios, i] : servicios.filter((x) => x !== i))} />
                  <span class="crece">
                    {s.nombre}
                    <br />
                    <small class="tenue">{s.categoria} · {duracion(s.duracion)}</small>
                  </span>
                  <b>{s.precio ? dinero(s.precio) : 'Gratis'}</b>
                </label>
              ))}
            </>
          )}

          {paso === 4 && (
            <>
              <h1 tabIndex={-1}>Ponle tu cara</h1>
              <div class="tarjeta columna">
                <div class="fila">
                  <Logo src={logo} nombre={negocio || 'N'} />
                  <label class="boton tonal tocable">
                    <Icono n="upload" /> {logo ? 'Cambiar logo' : 'Subir logo o foto'}
                    <input type="file" accept="image/*" class="sr" onChange={(e) => subirLogo((e.target as HTMLInputElement).files?.[0])} />
                  </label>
                  {logo && <button type="button" class="boton texto" onClick={() => { setLogo(null); setSugeridas([]); }}>Quitar</button>}
                </div>
                <small class="tenue">Al subirlo te proponemos colores sacados de tu logo.</small>
              </div>
              {sugeridas.length > 0 && (
                <>
                  <h3>Sugeridas por tu logo</h3>
                  <div class="rejilla paletas">{sugeridas.map((p, i) => <Paleta nombre={`Opción ${i + 1}`} p={p} activa={p.primario === colores.primario} elegir={() => setColores(p)} />)}</div>
                </>
              )}
              <h3>Paletas listas</h3>
              <div class="rejilla paletas">{PALETAS.map((p) => <Paleta nombre={p.nombre} p={p.colores} activa={p.colores.primario === colores.primario && p.colores.fondo === colores.fondo} elegir={() => setColores(p.colores)} />)}</div>
              <details>
                <summary class="boton texto">Elegir mis propios colores</summary>
                <div class="fila mt">
                  {(['primario', 'fondo', 'acento'] as const).map((k) => (
                    <label class="campo centro">
                      <input type="color" value={colores[k]} onInput={(e) => setColores({ ...colores, [k]: (e.target as HTMLInputElement).value })} />
                      <small>{k === 'primario' ? 'Principal' : k === 'fondo' ? 'Fondo' : 'Acento'}</small>
                    </label>
                  ))}
                </div>
              </details>
              <div class="tarjeta columna" aria-label="Vista previa">
                <small class="tenue">Así se verá tu página</small>
                <div class="fila"><Logo src={logo} nombre={negocio || 'N'} /><b>{negocio || 'Tu negocio'}</b></div>
                <div class="cita"><span class="barra" style={{ background: 'var(--acento)' }} /><span class="h">10:00</span><span class="crece">{g?.servicios[0]?.nombre ?? 'Servicio'}</span></div>
                <button type="button" class="boton">Reservar cita</button>
              </div>
            </>
          )}

          {paso === 5 && demo && (
            <>
              <h1 tabIndex={-1}>Todo listo</h1>
              <p class="tenue">Vamos a crear <b>{negocio}</b> con tus colores, tus servicios y un equipo de ejemplo con citas de esta semana. Podrás ver la agenda, agendar desde la página pública, revisar qué avisos llegarían y jugar con las finanzas.</p>
              <label class="campo">
                ¿Cómo te llamas? <small>(opcional, para saludarte en el panel)</small>
                <input value={cuenta.nombre} onInput={(e) => setCuenta({ ...cuenta, nombre: (e.target as HTMLInputElement).value })} autocomplete="name" />
              </label>
            </>
          )}

          {paso === 5 && !demo && (
            <>
              <h1 tabIndex={-1}>Crea tu cuenta</h1>
              {conCuenta ? <p class="aviso">Usarás tu cuenta <b>{sesion.value?.user.email}</b>.</p> : metodos.value.google && (
                <>
                  <div onClickCapture={guardarEstado}><BotonGoogle destino="/registro?google=1" texto="signup_with" alEntrar={() => setCuenta((c) => ({ ...c, nombre: c.nombre || ((sesion.value?.user.user_metadata?.full_name as string) ?? '') }))} /></div>
                  <div class="separador"><span>o con tu correo</span></div>
                </>
              )}
              <label class="campo">
                Tu nombre
                <input value={cuenta.nombre} onInput={(e) => setCuenta({ ...cuenta, nombre: (e.target as HTMLInputElement).value })} autocomplete="name" required />
              </label>
              {!conCuenta && <>
              <label class="campo">
                Correo
                <input type="email" value={cuenta.correo} onInput={(e) => setCuenta({ ...cuenta, correo: (e.target as HTMLInputElement).value })} autocomplete="username" required />
              </label>
              </>}
              <label class="campo">
                WhatsApp del negocio <small>(opcional, para que tus clientes te escriban)</small>
                <input type="tel" inputMode="tel" value={cuenta.telefono} onInput={(e) => setCuenta({ ...cuenta, telefono: (e.target as HTMLInputElement).value })} autocomplete="tel-national" placeholder="33 1234 5678" />
              </label>
              {!conCuenta && <label class="campo">
                Contraseña <small>(mínimo 8 caracteres)</small>
                <div class="fila" style={{ flexWrap: 'nowrap' }}>
                  <input type={verPass ? 'text' : 'password'} value={cuenta.password} onInput={(e) => setCuenta({ ...cuenta, password: (e.target as HTMLInputElement).value })} autocomplete="new-password" minLength={8} required />
                  <button type="button" class="boton-icono" onClick={() => setVerPass(!verPass)} aria-label={verPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}><Icono n={verPass ? 'visibility_off' : 'visibility'} /></button>
                </div>
              </label>}
              <label class="opcion">
                <input type="checkbox" checked={acepto} onChange={(e) => setAcepto((e.target as HTMLInputElement).checked)} required />
                <span class="chico">Acepto los <a href="/terminos" target="_blank">términos de servicio</a> y el <a href="/privacidad" target="_blank">aviso de privacidad</a>.</span>
              </label>
            </>
          )}

          {error && <p class="error" role="alert">{error}</p>}
          <div class="pegajoso-abajo">
            {paso > 0 ? <button type="button" class="boton texto" onClick={() => setPaso(paso - 1)}><Icono n="arrow_back" /> Atrás</button> : <a class="boton texto" href="/">Cancelar</a>}
            <button class="boton grande tocable" disabled={!puede || enviando}>
              {paso === PASOS.length - 1 ? (enviando ? (demo ? 'Preparando tu demo…' : 'Creando tu negocio…') : demo ? 'Entrar a mi demo' : 'Crear mi negocio') : 'Continuar'}
            </button>
          </div>
        </form>
      </main>
    </>
  );
}

function Paleta({ nombre, p, activa, elegir }: { nombre: string; p: Colores; activa: boolean; elegir: () => void }) {
  return (
    <button type="button" class="opcion" aria-pressed={activa} onClick={elegir} style={{ display: 'grid', gap: 8 }}>
      <span class="muestra" aria-hidden="true"><span style={{ background: p.primario }} /><span style={{ background: p.fondo }} /><span style={{ background: p.acento }} /></span>
      <span class="chico">{nombre}</span>
    </button>
  );
}
