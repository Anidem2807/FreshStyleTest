import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { Cita, Miembro, Servicio } from '../../shared/tipos';
import { giroPorId } from '../../shared/giros';
import { planPorId } from '../../shared/planes';
import { diaEn } from '../../shared/fechas';
import { api, esAdmin, yo } from '../api';
import { dinero, fechaLarga } from '../formato';
import { Cargando, Icono, Qr, compartir } from '../components/ui';
import { TarjetaInstalar } from '../components/InstalarApp';
import { TarjetaCita, DetalleCita, useEquipo } from './Agenda';

export function Hoy() {
  const { query } = useLocation();
  const { negocio, miembro } = yo.value!;
  const admin = esAdmin();
  const hoy = diaEn(new Date(), negocio.zona);
  const [citas, setCitas] = useState<Cita[] | null>(null);
  const [mes, setMes] = useState<{ ingresos: number; gastos: number } | null>(null);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [abierta, setAbierta] = useState<Cita | null>(null);
  const equipo = useEquipo();

  const cargar = () => {
    api<{ citas: Cita[] }>(`/api/p/citas?desde=${hoy}&dias=1`).then((r) => setCitas(r.citas));
    if (admin) {
      api<{ movimientos: { tipo: string; monto: number }[] }>('/api/p/finanzas').then((r) =>
        setMes({ ingresos: r.movimientos.filter((m) => m.tipo === 'ingreso').reduce((a, m) => a + m.monto, 0), gastos: r.movimientos.filter((m) => m.tipo === 'gasto').reduce((a, m) => a + m.monto, 0) }),
      );
      api<Servicio[]>('/api/p/servicios').then(setServicios);
    }
  };
  useEffect(cargar, []);

  const g = giroPorId(negocio.giro);
  const url = `${location.origin}/n/${negocio.slug}${!admin && miembro.slug ? `/${miembro.slug}` : ''}`;
  const activas = (citas ?? []).filter((c) => c.estado !== 'cancelada');
  const porConfirmar = activas.filter((c) => c.estado === 'pendiente').length;
  const plan = planPorId(negocio.plan);
  const pasos: [boolean, string, string][] = [
    [!!negocio.logo, 'Sube tu logo', '/panel/ajustes#apariencia'],
    [servicios.length > 0, 'Revisa tus servicios y precios', '/panel/equipo?tab=servicios'],
    [(equipo?.length ?? 0) > 1, `Agrega a tu equipo (${g.profesional.toLowerCase()}s)`, '/panel/equipo'],
    [!!negocio.direccion, 'Escribe tu dirección y WhatsApp', '/panel/ajustes'],
  ];
  const pendientes = pasos.filter(([ok]) => !ok);

  return (
    <div class="columna">
      <div>
        <p class="tenue" style={{ margin: 0 }}>{fechaLarga(hoy)}</p>
        <h1 tabIndex={-1}>{query.bienvenida ? '¡Bienvenido! Tu negocio ya está en línea' : `Hola, ${miembro.nombre.split(' ')[0]}`}</h1>
      </div>

      <div class="kpis">
        <div class="kpi"><span class="tenue chico">Citas hoy</span><b>{citas ? activas.length : '…'}</b></div>
        <div class="kpi"><span class="tenue chico">Por confirmar</span><b>{citas ? porConfirmar : '…'}</b></div>
        {admin && mes && <div class="kpi"><span class="tenue chico">Ingresos del mes</span><b>{dinero(mes.ingresos)}</b></div>}
        {admin && mes && <div class="kpi"><span class="tenue chico">Balance del mes</span><b>{dinero(mes.ingresos - mes.gastos)}</b></div>}
      </div>

      <TarjetaInstalar />

      {admin && pendientes.length > 0 && !negocio.demo && (
        <div class="tarjeta tonal columna">
          <h3>Termina de configurar</h3>
          {pendientes.map(([, t, href]) => <a href={href} class="fila" style={{ color: 'inherit' }}><Icono n="radio_button_unchecked" /> {t}</a>)}
        </div>
      )}

      <section class="columna">
        <div class="fila entre"><h2 style={{ margin: 0 }}>{admin ? 'Agenda de hoy' : 'Tus citas de hoy'}</h2><a class="boton texto" href="/panel/agenda">Ver agenda</a></div>
        {!citas && <Cargando />}
        {citas && !citas.length && <div class="vacio">No hay citas hoy. Comparte tu enlace para recibir reservas.</div>}
        {citas?.map((c) => <TarjetaCita c={c} equipo={equipo} zona={negocio.zona} abrir={() => setAbierta(c)} />)}
      </section>

      <section class="tarjeta columna" style={{ justifyItems: 'start' }}>
        <h3>{admin ? 'Tu página de reservas' : 'Tu agenda personal'}</h3>
        <p class="tenue chico" style={{ margin: 0 }}>{admin ? 'Compártela en Instagram, WhatsApp o imprime el QR para tu mostrador.' : 'Compártela con tus clientes frecuentes: verán solo tus horarios, y si estás lleno, a tus compañeros.'}</p>
        <code class="chico" style={{ wordBreak: 'break-all' }}>{url}</code>
        <div class="fila">
          <button class="boton tocable" onClick={() => compartir(url, negocio.nombre)}><Icono n="share" /> Compartir</button>
          <a class="boton tonal" href={url} target="_blank">Abrir</a>
        </div>
        <Qr texto={url} />
      </section>

      {admin && <p class="chico tenue">Plan {plan.nombre}{negocio.demo ? ' (demo)' : negocio.pagado_hasta && Date.parse(negocio.pagado_hasta) > Date.now() ? ` · pagado hasta el ${new Date(negocio.pagado_hasta).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}` : negocio.prueba_hasta ? ` · ${negocio.cortesia ? 'cortesía' : 'prueba gratis'} hasta el ${new Date(negocio.prueba_hasta).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}` : ''} · <a href="/panel/ajustes#plan">Cambiar</a></p>}
      <DetalleCita cita={abierta} equipo={equipo} alCerrar={() => setAbierta(null)} alCambiar={cargar} />
    </div>
  );
}

export type { Miembro };
