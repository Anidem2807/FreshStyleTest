import { perfil, salir } from '../api';
import { Barra } from '../components/Barra';
import { Icono } from '../components/Icono';
import { PERMISOS } from '../../shared/tipos';

const MODULOS = [
  { id: 'pos', href: '/equipo/vender', icono: 'bolsa', titulo: 'Vender perfumes', sub: 'Punto de venta', clase: 'perfumeria', fase: '' },
  { id: 'pos', href: '/equipo/ventas', icono: 'recibo', titulo: 'Ventas', sub: 'Del día y cancelaciones', clase: 'perfumeria', fase: '' },
  { id: 'agenda', href: '/equipo/agenda', icono: 'calendario', titulo: 'Agenda', sub: 'Citas de hoy y próximas', clase: 'barberia', fase: 'Fase 2' },
  { id: 'admin', href: '/equipo/catalogo', icono: 'frasco', titulo: 'Catálogo', sub: 'Perfumes, precios y fotos', clase: 'perfumeria', fase: '' },
  { id: 'admin', href: '/equipo/inventario', icono: 'caja', titulo: 'Inventario', sub: 'Mililitros por perfume', clase: '', fase: 'Fase 3' },
  { id: 'admin', href: '/equipo/finanzas', icono: 'grafica', titulo: 'Finanzas', sub: 'Ingresos, gastos y balance', clase: '', fase: 'Fase 3' },
  { id: 'admin', href: '/equipo/usuarios', icono: 'usuarios', titulo: 'Equipo', sub: 'Cuentas y roles', clase: '', fase: '' },
];

const ROL: Record<string, string> = { admin: 'Administrador', barbero: 'Barbero', vendedor: 'Vendedor' };

export function Equipo() {
  const p = perfil.value!;
  const permitidos = PERMISOS[p.rol];
  return (
    <main class="pantalla">
      <Barra titulo={`Hola, ${p.nombre.split(' ')[0]}`}>
        <button class="icon-btn tocable" onClick={salir} aria-label="Salir">
          <Icono n="salir" />
        </button>
      </Barra>
      <div class="contenido entra">
        <p class="muted" style="margin:0 0 16px">{ROL[p.rol]}</p>
        <div class="mosaicos">
          {MODULOS.filter((m) => permitidos.includes(m.id)).map((m) => (
            <a key={m.href} class={`mosaico tocable ${m.clase} ${m.fase ? 'pronto' : ''}`} href={m.href}>
              <span style="display:flex;justify-content:space-between;align-items:flex-start">
                <span class="ico"><Icono n={m.icono} /></span>
                {m.fase && <span class="etiqueta">{m.fase}</span>}
              </span>
              <span>
                <b>{m.titulo}</b>
                <small>{m.sub}</small>
              </span>
            </a>
          ))}
        </div>
      </div>
    </main>
  );
}
