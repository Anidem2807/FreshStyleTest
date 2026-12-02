import { useEffect, useState } from 'preact/hooks';
import { api, perfil, salir } from '../api';
import { Barra } from '../components/Barra';
import { Icono } from '../components/Icono';
import { Compartir } from '../components/Compartir';
import { Tablero } from './Tablero';
import { TemaToggle } from '../components/Tema';
import { PERMISOS } from '../../shared/tipos';

const MODULOS = [
  { id: 'pos', href: '/equipo/vender', icono: 'bolsa', titulo: 'Vender perfumes', sub: 'Punto de venta', clase: 'perfumeria', fase: '' },
  { id: 'pos', href: '/equipo/ventas', icono: 'recibo', titulo: 'Ventas', sub: 'Del día y cancelaciones', clase: 'perfumeria', fase: '' },
  { id: 'agenda', href: '/equipo/agenda', icono: 'calendario', titulo: 'Agenda', sub: 'Citas de hoy y próximas', clase: 'barberia', fase: '' },
  { id: 'agenda', href: '/equipo/clientes', icono: 'clientes', titulo: 'Clientes', sub: 'Historial, notas, faltas y anticipo', clase: 'barberia', fase: '' },
  { id: 'admin', href: '/equipo/catalogo', icono: 'frasco', titulo: 'Catálogo', sub: 'Perfumes, precios y fotos', clase: 'perfumeria', fase: '' },
  { id: 'inventario', href: '/equipo/inventario', icono: 'caja', titulo: 'Inventario', sub: 'Conteos, entradas y existencia baja', clase: 'perfumeria', fase: '' },
  { id: 'admin', href: '/equipo/finanzas', icono: 'grafica', titulo: 'Finanzas', sub: 'Balance, gastos y exportar', clase: '', fase: '' },
  { id: 'admin', href: '/equipo/supervision', icono: 'ojo', titulo: 'Supervisión', sub: 'Ventas por vendedor y bitácora', clase: '', fase: '' },
  { id: 'admin', href: '/equipo/usuarios', icono: 'usuarios', titulo: 'Equipo', sub: 'Cuentas y roles', clase: '', fase: '' },
];

const ROL: Record<string, string> = { admin: 'Administrador', barbero: 'Barbero', vendedor: 'Vendedor' };

export function Equipo() {
  const p = perfil.value!;
  const permitidos = [...PERMISOS[p.rol], ...(p.rol === 'admin' ? ['inventario'] : p.permisos ?? [])];
  const [bajos, setBajos] = useState(0);
  const [qr, setQr] = useState(false);
  useEffect(() => {
    if (permitidos.includes('inventario')) api<{ porAgotarse: number }>('/api/inventario/alertas').then((r) => setBajos(r.porAgotarse)).catch(() => {});
  }, []);
  return (
    <main class="pantalla">
      <Barra titulo={`Hola, ${p.nombre.split(' ')[0]}`}>
        <button class="icon-btn tocable" onClick={() => setQr(true)} aria-label="Compartir catálogo o reservas con QR">
          <Icono n="qr" />
        </button>
        <TemaToggle />
        <button class="icon-btn tocable" onClick={salir} aria-label="Salir">
          <Icono n="salir" />
        </button>
      </Barra>
      <div class="contenido entra">
        <p class="muted" style="margin:0 0 16px">{ROL[p.rol]}</p>
        <Tablero permitidos={permitidos} bajos={bajos} />
        <h2 class="title-s titulo-modulos">Módulos</h2>
        <div class="mosaicos">
          {MODULOS.filter((m) => permitidos.includes(m.id)).map((m) => (
            <a key={m.href} class={`mosaico tocable ${m.clase} ${m.fase ? 'pronto' : ''}`} href={m.href}>
              <span style="display:flex;justify-content:space-between;align-items:flex-start">
                <span class="ico"><Icono n={m.icono} /></span>
                {m.fase && <span class="etiqueta">{m.fase}</span>}
                {m.id === 'inventario' && bajos > 0 && <span class="etiqueta alerta">{bajos} por agotarse</span>}
              </span>
              <span>
                <b>{m.titulo}</b>
                <small>{m.sub}</small>
              </span>
            </a>
          ))}
        </div>
        <button type="button" class="banda-compartir tocable" onClick={() => setQr(true)}>
          <Icono n="qr" />
          <span><b>QR para el tianguis</b><small>Catálogo de perfumes o reservas, para escanear, copiar o imprimir</small></span>
          <Icono n="siguiente" />
        </button>
      </div>
      <Compartir abierta={qr} onCerrar={() => setQr(false)} elegir inicial={permitidos.includes('pos') ? 'catalogo' : 'reservar'} />
    </main>
  );
}
