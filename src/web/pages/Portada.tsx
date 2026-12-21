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
            <h1 tabIndex={-1}>La agenda de tu negocio, sin papelitos ni mensajes perdidos.</h1>
            <p class="sub">Citas en línea, recordatorios por WhatsApp y las cuentas del mes en un solo lugar. Para barberías, salones, uñas, spas y consultorios.</p>
            <div class="fila mt">
              <a class="boton grande tocable" href="/registro">Crear mi negocio</a>
              <a class="boton grande contorno tocable" href={`/registro?demo=1&giro=${giroDemo}`}>Ver la demo</a>
            </div>
            <p class="chico tenue mt">14 días gratis, sin tarjeta. ¿Sin tiempo? <button class="enlace" disabled={cargando} onClick={() => iniciar(giroDemo)}>{cargando ? 'Preparando…' : 'Entra directo a un ejemplo'}</button>.</p>
          </div>
          <div class="pantalla" aria-hidden="true">
            <div class="pantalla-barra"><b>Hoy</b><span class="tenue">{new Date().toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.|,| de/g, '')}</span></div>
            {[['10:00', 'Ana López', 'Corte clásico · Alex', 'confirmada'], ['11:00', 'Carlos Ruiz', 'Corte + barba · Dani', 'pendiente'], ['12:30', 'Jorge Vega', 'Arreglo de barba · Sam', 'confirmada'], ['14:00', 'Comida', 'Dani', 'bloqueo']].map(([h, c, s, e]) => (
              <div class={`pantalla-fila${e === 'bloqueo' ? ' bloqueada' : ''}`}><span class="h">{h}</span><span class="crece"><b>{c}</b><br /><small class="tenue">{s}</small></span>{e !== 'bloqueo' && <span class={`etiqueta e-${e}`}>{e === 'pendiente' ? 'Por confirmar' : 'Confirmada'}</span>}</div>
            ))}
            <div class="pantalla-wa"><small class="tenue">WhatsApp · 8:00</small><br />Hola Carlos, te esperamos hoy a las 11:00 en Barbería Zapopan. ¿Confirmas?<div class="fila mt"><span class="mini">Confirmar</span><span class="mini">Cancelar</span></div></div>
          </div>
        </section>

        <section class="seccion">
          <h2>¿Qué negocio tienes?</h2>
          <div class="selector-giro">
            <label class="selector">
              <Icono n={GIROS.find((g) => g.id === giroDemo)?.icono ?? 'storefront'} />
              <select aria-label="Tu giro" value={giroDemo} onChange={(e) => setGiroDemo((e.target as HTMLSelectElement).value)}>
                {[...new Set(GIROS.filter((g) => g.id !== 'otro').map((g) => g.grupo))].map((gr) => (
                  <optgroup label={gr}>{GIROS.filter((g) => g.grupo === gr && g.id !== 'otro').map((g) => <option value={g.id}>{g.nombre}</option>)}</optgroup>
                ))}
              </select>
            </label>
            <a class="boton grande" href={`/registro?demo=1&giro=${giroDemo}`}>Ver la demo</a>
          </div>
          <p class="chico tenue">La demo se arma con los servicios y el vocabulario de tu giro.</p>
        </section>

        <section class="seccion tres">
          {[
            ['Para ti, que llevas el negocio', ['Ves la agenda de todo el equipo en un vistazo.', 'Cada cita cobrada entra sola a tus ingresos.', 'Gastos, balance del mes y exportar a Excel.', 'Tu logo, tus colores y tu propia dirección web.']],
            ['Para tu equipo', ['Cada quien entra con su cuenta y ve su agenda.', 'Su propio enlace y QR para sus clientes de siempre.', 'Bloquean su comida o su día libre en dos toques.', 'Eligen qué avisos les llegan y por dónde.']],
            ['Para tus clientes', ['Reservan en un minuto, sin registrarse.', 'Eligen con quién; si está lleno, ven a quien sí tiene lugar.', 'Confirman o cancelan desde el recordatorio.', 'Nada que descargar.']],
          ].map(([t, l]) => (
            <div>
              <h3>{t}</h3>
              <ul class="lista-simple">{(l as string[]).map((x) => <li>{x}</li>)}</ul>
            </div>
          ))}
        </section>

        <section class="seccion">
          <h2>Listo en cinco minutos</h2>
          <ol class="pasos">
            <li><b>Elige plan y giro.</b> Te sugerimos servicios y precios típicos.</li>
            <li><b>Sube tu logo.</b> Sacamos una paleta de sus colores.</li>
            <li><b>Agrega a tu equipo</b> y qué hace cada quien.</li>
            <li><b>Comparte tu enlace</b> en Instagram, WhatsApp o con el QR del mostrador.</li>
          </ol>
        </section>

        <section class="seccion" id="planes">
          <h2>Planes</h2>
          <p class="tenue">Precios en pesos mexicanos al mes, IVA incluido. Cambia o cancela cuando quieras.</p>
          <div class="planes-portada mt">
            {PLANES.map((p) => (
              <div class={`tarjeta plan${p.id === 'pro' ? ' destacado' : ''}`}>
                <span class="plan-sello chico">{p.id === 'pro' ? 'Recomendado' : ''}</span>
                <h3>{p.nombre}</h3>
                <p class="tenue" style={{ margin: 0 }}>{p.lema}</p>
                <div><span class="precio">{dinero(p.precio)}</span> <span class="tenue">/ mes</span></div>
                <ul>{p.incluye.map((x) => <li>{x}</li>)}</ul>
                <p class="chico tenue plan-extra">{p.costoExtra ?? ''}</p>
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
