import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { GIROS } from '../../shared/giros';
import { PLANES } from '../../shared/planes';
import { dinero } from '../formato';
import { Icono, MarcaSoft, avisar } from '../components/ui';
import { api, entrar, sesion } from '../api';

export function Pie() {
  return (
    <footer class="pie">
      <p>
        <a href="/ayuda">Ayuda y guía rápida</a>
        <a href="/ayuda#contacto">Contacto</a>
        <a href="/terminos">Términos</a>
        <a href="/privacidad">Aviso de privacidad</a>
      </p>
      <p>© {new Date().getFullYear()} Soft Service · Hecho en México</p>
    </footer>
  );
}

export function BarraPublica() {
  return (
    <header class="barra-sup">
      <MarcaSoft />
      <span class="crece" />
      <a class="boton texto" href={sesion.value ? '/panel' : '/entrar'}>{sesion.value ? 'Mi panel' : 'Entrar'}</a>
      <a class="boton tocable" href="/registro">Empezar</a>
    </header>
  );
}

/** Inicia una demostración: crea un negocio de ejemplo que dura 1 hora y entra con él. */
export function useDemo() {
  const { route } = useLocation();
  const [cargando, setCargando] = useState(false);
  const iniciar = async (giro = 'barberia') => {
    setCargando(true);
    try {
      const r = await api<{ correo: string; password: string; slug: string }>('/api/demo', { method: 'POST', json: { giro } });
      localStorage.removeItem('negocio');
      await entrar(r.correo, r.password);
      route('/panel');
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setCargando(false);
    }
  };
  return { iniciar, cargando };
}

export function Portada() {
  const { iniciar, cargando } = useDemo();
  const [giroDemo, setGiroDemo] = useState('barberia');
  return (
    <>
      <BarraPublica />
      <main class="pagina">
        <section class="heroe">
          <div>
            <p class="etiqueta">Agenda · Avisos · Finanzas</p>
            <h1 tabIndex={-1}>Tu agenda llena, tus clientes avisados y tus cuentas claras.</h1>
            <p class="sub">Soft Service es el sistema de citas para barberías, salones, uñas, spas, consultorios y cualquier negocio que trabaja con citas. Listo en 5 minutos, desde tu celular.</p>
            <div class="fila mt">
              <a class="boton grande tocable" href="/registro">Crear mi negocio gratis</a>
              <button class="boton grande contorno tocable" disabled={cargando} onClick={() => iniciar(giroDemo)}>
                <Icono n="play_circle" /> {cargando ? 'Preparando…' : 'Ver demostración'}
              </button>
            </div>
            <p class="chico tenue mt">14 días de prueba sin tarjeta. La demostración crea un negocio de ejemplo que se borra solo en 1 hora.</p>
          </div>
          <div class="maqueta" aria-hidden="true">
            <div class="fila"><span class="logo-letra">B</span><b>Barbería Zapopan</b></div>
            {[['10:00', 'Corte clásico', 'Alex', 'confirmada'], ['11:00', 'Corte + barba', 'Dani', 'pendiente'], ['12:30', 'Arreglo de barba', 'Sam', 'confirmada']].map(([h, s, p, e]) => (
              <div class="cita"><span class="barra" style={{ background: 'var(--acento)' }} /><span class="h">{h}</span><span class="crece">{s}<br /><small class="tenue">con {p}</small></span><span class={`etiqueta e-${e}`}>{e === 'pendiente' ? 'Por confirmar' : 'Confirmada'}</span></div>
            ))}
            <div class="aviso chico"><Icono n="chat" /> WhatsApp: “Hola Ana, te esperamos hoy a las 11:00. ¿Confirmas?”</div>
          </div>
        </section>

        <section class="seccion">
          <h2>Para negocios que trabajan con citas</h2>
          <div class="giros">
            {GIROS.map((g) => (
              <button class="chip" aria-pressed={giroDemo === g.id} onClick={() => setGiroDemo(g.id)} title="Usar este giro en la demostración">
                <span aria-hidden="true">{g.icono}</span> {g.nombre}
              </button>
            ))}
          </div>
          <p class="chico tenue mt">Toca un giro y luego “Ver demostración” para verla con sus servicios.</p>
        </section>

        <section class="seccion">
          <h2>Así funciona</h2>
          <div class="rejilla">
            {[
              ['Elige tu plan y tu giro', 'Te sugerimos servicios, precios y colores según tu tipo de negocio.'],
              ['Ponle tu cara', 'Sube tu logo y te proponemos una paleta con sus colores. Tu página queda en tunegocio.softservice.'],
              ['Suma a tu equipo', 'Cada profesional tiene su cuenta, su horario, los servicios que hace y su propio enlace para compartir.'],
              ['Comparte y recibe citas', 'Tus clientes reservan sin registrarse. Si alguien está lleno, les mostramos quién más tiene lugar.'],
            ].map(([t, d], i) => (
              <div class="tarjeta plana columna">
                <span class="paso-num">{i + 1}</span>
                <h3>{t}</h3>
                <p class="tenue">{d}</p>
              </div>
            ))}
          </div>
        </section>

        <section class="seccion">
          <h2>Lo que te quita de encima</h2>
          <div class="rejilla">
            {[
              ['notifications_active', 'Avisos a tu medida', 'Elige qué te llega y por dónde: correo, WhatsApp, los dos o nada. Por persona y por tipo de aviso.'],
              ['event_available', 'Menos faltas', 'Recordatorio automático con botón para confirmar o cancelar.'],
              ['groups', 'Agenda general y personal', 'El dueño ve a todos; cada quien ve y comparte la suya.'],
              ['payments', 'Cuentas claras', 'Cada cita atendida entra a tus ingresos. Registra gastos y exporta a Excel.'],
              ['palette', 'Tu marca', 'Logo, colores y tu propia dirección web.'],
              ['auto_awesome', 'IA (Premium)', 'Un asistente que responde y agenda por WhatsApp y te dice cómo llenar huecos.'],
            ].map(([i, t, d]) => (
              <div class="tarjeta columna">
                <Icono n={i} lleno />
                <h3>{t}</h3>
                <p class="tenue">{d}</p>
              </div>
            ))}
          </div>
        </section>

        <section class="seccion" id="planes">
          <h2>Planes</h2>
          <p class="tenue">Precios en pesos mexicanos al mes, IVA incluido. Cambia o cancela cuando quieras.</p>
          <div class="rejilla mt">
            {PLANES.map((p) => (
              <div class={`tarjeta plan${p.id === 'pro' ? ' destacado' : ''}`}>
                {p.id === 'pro' && <span class="etiqueta">El más elegido</span>}
                <h3>{p.nombre}</h3>
                <p class="tenue" style={{ margin: 0 }}>{p.lema}</p>
                <div><span class="precio">{dinero(p.precio)}</span> <span class="tenue">/ mes</span></div>
                <ul>{p.incluye.map((x) => <li>{x}</li>)}</ul>
                {p.costoExtra && <p class="chico tenue">{p.costoExtra}</p>}
                <a class={`boton tocable${p.id === 'pro' ? '' : ' tonal'}`} href={`/registro?plan=${p.id}`}>Probar {p.nombre}</a>
              </div>
            ))}
          </div>
        </section>
      </main>
      <Pie />
    </>
  );
}
