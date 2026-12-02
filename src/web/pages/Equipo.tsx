import { perfil, salir } from '../api';
import { Barra } from '../components/Barra';
import { Icono } from '../components/Icono';
import { PERMISOS } from '../../shared/tipos';

const MODULOS = [
  { id: 'pos', href: '/equipo/vender', icono: 'bolsa', titulo: 'Vender perfumes', sub: 'Punto de venta', clase: 'perfumeria', fase: 'Fase 1' },
  { id: 'agenda', href: '/equipo/agenda', icono: 'calendario', titulo: 'Agenda', sub: 'Citas de hoy y próximas', clase: 'barberia', fase: 'Fase 2' },
  { id: 'admin', href: '/equipo/inventario', icono: 'caja', titulo: 'Inventario', sub: 'Mililitros por perfume', clase: '', fase: 'Fase 3' },
  { id: 'admin', href: '/equipo/finanzas', icono: 'grafica', titulo: 'Finanzas', sub: 'Ingresos, gastos y balance', clase: '', fase: 'Fase 3' },
  { id: 'admin', href: '/equipo/usuarios', icono: 'usuarios', titulo: 'Equipo', sub: 'Cuentas y roles', clase: '', fase: '' },
];

const ROL: Record<string, string> = { admin: 'Administrador', barbero: 'Barbero', vendedor: 'Vendedor' };

export function Equipo() {
  const p = perfil.value!;
  const permitidos = PERMISOS[p.rol];
  return (
    <main class="pagina entrar-anim">
      <Barra titulo={`Hola, ${p.nombre.split(' ')[0]}`}>
        <button class="btn-icono" onClick={salir} aria-label="Salir">
          <Icono n="salir" />
        </button>
      </Barra>
      <p class="sub" style="margin:-8px 0 16px">{ROL[p.rol]}</p>
      <div class="mosaicos">
        {MODULOS.filter((m) => permitidos.includes(m.id)).map((m) => (
          <a key={m.href} class={`mosaico ${m.clase} ${m.fase ? 'pronto' : ''}`} href={m.href}>
            {m.fase && <span class="etiqueta">{m.fase}</span>}
            <Icono n={m.icono} />
            <b>{m.titulo}</b>
            <small>{m.sub}</small>
          </a>
        ))}
      </div>
    </main>
  );
}
