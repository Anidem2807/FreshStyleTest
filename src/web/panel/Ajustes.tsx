import { useState } from 'preact/hooks';
import type { Colores, Negocio } from '../../shared/tipos';
import { GIROS, PALETAS } from '../../shared/giros';
import { PLANES, planPorId } from '../../shared/planes';
import { api, supabase, yo } from '../api';
import { aplicarColores, paletasDesdeImagen, reducirImagen } from '../tema';
import { dinero } from '../formato';
import { BotonInstalar } from '../components/InstalarApp';
import { BotonPasskey } from '../components/BotonPasskey';
import { Icono, Interruptor, Logo, avisar } from '../components/ui';
import { EditorHorario } from './Equipo';

export function Ajustes() {
  const actual = yo.value!.negocio;
  const [n, setN] = useState<Negocio>(actual);
  const [sugeridas, setSugeridas] = useState<Colores[]>([]);
  const [guardando, setGuardando] = useState(false);
  const plan = planPorId(n.plan);

  const guardar = async (cambios: Partial<Negocio>, msg = 'Guardado') => {
    setGuardando(true);
    try {
      const r = await api<Negocio>('/api/p/negocio', { method: 'PUT', json: cambios });
      yo.value = { ...yo.value!, negocio: r };
      setN(r);
      avisar(msg);
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };
  const colores = (c: Colores) => { setN({ ...n, colores: c }); aplicarColores(c); };
  const subirLogo = async (f: File | undefined) => {
    if (!f) return;
    const logo = await reducirImagen(f);
    setN({ ...n, logo });
    const ps = await paletasDesdeImagen(logo).catch(() => []);
    setSugeridas(ps);
  };
  const set = (k: keyof Negocio) => (e: Event) => setN({ ...n, [k]: (e.target as HTMLInputElement).value });
  const cambiarPassword = async () => {
    const p = (document.getElementById('nueva-pass') as HTMLInputElement).value;
    if (p.length < 8) return avisar('Mínimo 8 caracteres');
    const { error } = await (await supabase()).auth.updateUser({ password: p });
    avisar(error ? 'No se pudo cambiar' : 'Contraseña cambiada');
  };

  return (
    <div class="columna">
      <h1 tabIndex={-1}>Ajustes</h1>
      <div class="secciones">

      <section class="tarjeta columna" data-tour="negocio">
        <h2>Tu negocio</h2>
        <label class="campo">Nombre<input value={n.nombre} onInput={set('nombre')} /></label>
        <label class="campo">Giro<select value={n.giro} onChange={set('giro')}>{GIROS.map((g) => <option value={g.id}>{g.nombre}</option>)}</select></label>
        <label class="campo">Descripción<textarea placeholder="Una línea que se ve en tu página" value={n.descripcion ?? ''} onInput={set('descripcion')} maxLength={400} /></label>
        <label class="campo">Dirección<input placeholder="Calle, número, colonia" value={n.direccion ?? ''} onInput={set('direccion')} autocomplete="street-address" /></label>
        <div class="fila" style={{ flexWrap: 'nowrap' }}>
          <label class="campo crece">Teléfono<input type="tel" inputMode="tel" placeholder="10 dígitos" value={n.whatsapp ?? ''} onInput={set('whatsapp')} /></label>
          <label class="campo crece">Correo de contacto<input type="email" value={n.correo ?? ''} onInput={set('correo')} /></label>
        </div>
        <button class="boton" disabled={guardando} onClick={() => guardar({ nombre: n.nombre, giro: n.giro, descripcion: n.descripcion, direccion: n.direccion, whatsapp: n.whatsapp?.replace(/\D/g, '').slice(-10) ?? null, telefono: n.whatsapp, correo: n.correo })}>Guardar</button>
      </section>

      <section class="tarjeta columna" id="apariencia">
        <h2>Apariencia</h2>
        <div class="fila">
          <Logo src={n.logo} nombre={n.nombre} />
          <label class="boton tonal tocable"><Icono n="upload" /> {n.logo ? 'Cambiar logo' : 'Subir logo'}<input type="file" accept="image/*" class="sr" onChange={(e) => subirLogo((e.target as HTMLInputElement).files?.[0])} /></label>
          {n.logo && <button class="boton texto" onClick={() => setN({ ...n, logo: null })}>Quitar</button>}
        </div>
        {sugeridas.length > 0 && <><b>Colores de tu logo</b><div class="rejilla paletas">{sugeridas.map((p, i) => <BotonPaleta p={p} nombre={`Opción ${i + 1}`} activa={p.primario === n.colores.primario} elegir={() => colores(p)} />)}</div></>}
        <b>Paletas</b>
        <div class="rejilla paletas">{PALETAS.map((p) => <BotonPaleta p={p.colores} nombre={p.nombre} activa={p.colores.primario === n.colores.primario} elegir={() => colores(p.colores)} />)}</div>
        <div class="fila">
          {(['primario', 'fondo', 'acento'] as const).map((k) => (
            <label class="campo centro"><input type="color" value={n.colores[k]} onInput={(e) => colores({ ...n.colores, [k]: (e.target as HTMLInputElement).value })} /><small>{k === 'primario' ? 'Principal' : k === 'fondo' ? 'Fondo' : 'Acento'}</small></label>
          ))}
        </div>
        <button class="boton" disabled={guardando} onClick={() => guardar({ colores: n.colores, logo: n.logo }, 'Apariencia guardada')}>Guardar apariencia</button>
      </section>

      <section class="tarjeta columna" data-tour="horario">
        <h2>Horario del negocio</h2>
        <p class="tenue chico" style={{ margin: 0 }}>Cada profesional lo usa salvo que tenga uno propio (en Equipo).</p>
        <EditorHorario valor={n.horario} alCambiar={(h) => setN({ ...n, horario: h })} />
        <div class="columna" style={{ gap: 6 }}>
          <span class="etiqueta-campo">En tu página, ofrecer horarios cada</span>
          <div class="segmentado" role="group" aria-label="Intervalo de horarios">
            {[15, 30, 60].map((p) => <button type="button" aria-pressed={(n.paso_reserva ?? 30) === p} onClick={() => setN({ ...n, paso_reserva: p })}>{p === 60 ? '1 hora' : `${p} min`}</button>)}
          </div>
        </div>
        <button class="boton" disabled={guardando} onClick={() => guardar({ horario: n.horario, paso_reserva: n.paso_reserva ?? 30 })}>Guardar horario</button>
      </section>

      <section class="tarjeta columna" data-tour="avisos-clientes">
        <h2>Avisos a tus clientes</h2>
        <label class="fila"><Interruptor checked={n.avisos_cliente.correo} onChange={(v) => setN({ ...n, avisos_cliente: { ...n.avisos_cliente, correo: v } })} etiqueta="Por correo" /> Por correo <small class="tenue">(incluido)</small></label>
        <label class="fila" style={{ opacity: plan.limites.whatsapp ? 1 : 0.6 }}>
          <Interruptor checked={n.avisos_cliente.whatsapp && plan.limites.whatsapp} onChange={(v) => plan.limites.whatsapp ? setN({ ...n, avisos_cliente: { ...n.avisos_cliente, whatsapp: v } }) : avisar('WhatsApp viene en el plan Profesional')} etiqueta="Por WhatsApp" /> Por WhatsApp {!plan.limites.whatsapp && <small class="tenue">(plan Profesional)</small>}
        </label>
        <label class="campo">Recordatorio antes de la cita
          <select value={n.avisos_cliente.recordatorio_horas} onChange={(e) => setN({ ...n, avisos_cliente: { ...n.avisos_cliente, recordatorio_horas: Number((e.target as HTMLSelectElement).value) } })}>
            <option value={0}>No mandar recordatorio</option>
            {[1, 2, 3, 6, 12, 24].map((h) => <option value={h}>{h} {h === 1 ? 'hora' : 'horas'} antes</option>)}
          </select>
        </label>
        <p class="chico tenue" style={{ margin: 0 }}>El cliente recibe: confirmación al reservar, recordatorio con botón para confirmar o cancelar, y aviso si cancelas. Lo que te llega a ti y a tu equipo se elige por persona en Equipo.</p>
        <button class="boton" disabled={guardando} onClick={() => guardar({ avisos_cliente: n.avisos_cliente })}>Guardar avisos</button>
        <a class="boton texto" href="/panel/avisos"><Icono n="inbox" /> Ver bandeja de avisos enviados</a>
      </section>

      <section class="tarjeta columna" id="plan">
        <h2>Plan</h2>
        <p class="tenue chico" style={{ margin: 0 }}>{n.demo ? 'En la demostración puedes probar cualquier plan.' : 'Durante la prueba puedes cambiar libremente. El cobro mensual con tarjeta (Mercado Pago) se activa al terminar la prueba.'}</p>
        {PLANES.map((p) => (
          <label class="opcion">
            <input type="radio" name="plan" checked={n.plan === p.id} onChange={() => guardar({ plan: p.id }, `Ahora tienes el plan ${p.nombre}`)} />
            <span class="crece"><b>{p.nombre}</b> · {dinero(p.precio)}/mes<br /><small class="tenue">{p.lema}</small></span>
          </label>
        ))}
      </section>

      <section class="tarjeta columna">
        <h2>Tu cuenta</h2>
        <BotonPasskey />
        <BotonInstalar />
        <label class="campo">Nueva contraseña<input id="nueva-pass" type="password" autocomplete="new-password" minLength={8} /></label>
        <button class="boton tonal" onClick={cambiarPassword}>Cambiar contraseña</button>
        <a class="boton texto" href="/ayuda"><Icono n="help" /> Ayuda, guía rápida y contacto</a>
      </section>
      </div>
    </div>
  );
}

function BotonPaleta({ p, nombre, activa, elegir }: { p: Colores; nombre: string; activa: boolean; elegir: () => void }) {
  return (
    <button type="button" class="opcion" aria-pressed={activa} onClick={elegir} style={{ display: 'grid', gap: 8 }}>
      <span class="muestra" aria-hidden="true"><span style={{ background: p.primario }} /><span style={{ background: p.fondo }} /><span style={{ background: p.acento }} /></span>
      <span class="chico">{nombre}</span>
    </button>
  );
}
