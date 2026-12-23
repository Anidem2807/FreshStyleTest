import { Hoja, cerrarConAnimacion } from './Hoja';
import { Icono } from './Icono';
import { Banda } from './Marca';

// Dónde comprar FreshStyle y sus redes: lo usan la bienvenida del catálogo y el botón "Ubicaciones".
const LUGARES = [
  {
    icono: 'tienda', nombre: 'Sucursal', donde: 'Marina Mazatlán 892, Zapopan, dentro de Renew Style',
    horario: ['Lun a vie: 11 a.m. a 3 p.m. y 4 a 8 p.m.', 'Sábado: 10 a.m. a 5 p.m.'], mapa: 'https://maps.app.goo.gl/uiUSnLVUKYxrLzJ97',
  },
  {
    icono: 'lugar', nombre: 'Puesto en el tianguis', donde: '',
    horario: ['Domingo: 8 a.m. a 2:30 p.m.'], mapa: 'https://www.google.com/maps/dir/?api=1&destination=20.8467504,-103.4233058',
  },
];
const REDES = [
  { icono: 'facebook', nombre: 'Facebook', url: 'https://www.facebook.com/profile.php?id=61575826250325' },
  { icono: 'tiktok', nombre: 'TikTok', url: 'https://www.tiktok.com/@fresh.style.perfumeria' },
];

const VISTA = 'ss.bienvenida-fresh';
/** La bienvenida sale una sola vez por teléfono. Si no se puede guardar, no se muestra para no repetirla siempre. */
export function tocaBienvenida(): boolean {
  try {
    if (localStorage.getItem(VISTA)) return false;
    localStorage.setItem(VISTA, '1');
    return true;
  } catch {
    return false;
  }
}

export function Encuentranos({ abierta, onCerrar, bienvenida }: { abierta: boolean; onCerrar: () => void; bienvenida: boolean }) {
  return (
    <Hoja abierta={abierta} onCerrar={onCerrar} titulo={bienvenida ? 'Te damos la bienvenida' : 'Dónde encontrarnos'}
      pie={bienvenida && (
        <button type="button" autofocus class="btn filled grande ancho tocable" onClick={(e) => cerrarConAnimacion(e.currentTarget.closest('dialog')!)}>Ver perfumes</button>
      )}>
      {bienvenida && (
        <>
          <Banda v="fresh" />
          <p class="bienvenida-txt">Encuentra tu aroma, elige el tamaño y manda tu pedido por WhatsApp. También puedes visitarnos:</p>
        </>
      )}
      <ul class="lugares">
        {LUGARES.map((l) => (
          <li key={l.nombre}>
            <a class="tocable" href={l.mapa} target="_blank" rel="noopener">
              <Icono n={l.icono} />
              <span class="txt"><b>{l.nombre}</b>{/* Espacios fijos: cada tramo de horas se parte completo, sin dejar "p.m." solo. */}
                {l.horario.map((h) => <span key={h}>{h.replace(/ (?=a |\d|[ap]\.m)/g, '\u00a0').replace(/:\u00a0/, ': ')}</span>)}{l.donde && <small>{l.donde}</small>}<span class="ir">Cómo llegar</span></span>
              <Icono n="siguiente" class="flecha" />
            </a>
          </li>
        ))}
      </ul>
      <div class="redes" role="group" aria-label="Síguenos en redes">
        {REDES.map((r) => (
          <a key={r.nombre} class="btn tonal tocable" href={r.url} target="_blank" rel="noopener"><Icono n={r.icono} /> {r.nombre}</a>
        ))}
      </div>
    </Hoja>
  );
}
