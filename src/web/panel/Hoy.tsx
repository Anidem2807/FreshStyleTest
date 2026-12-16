import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { Cita, Miembro, Servicio } from '../../shared/tipos';
import { giroPorId } from '../../shared/giros';
import { planPorId } from '../../shared/planes';
import { diaEn } from '../../shared/fechas';
import { api, esAdmin, yo } from '../api';
import { dinero, fechaLarga } from '../formato';
import { Icono, Qr, avisar, compartir } from '../components/ui';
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
    [localStorage.getItem('compartido') === '1', 'Comparte tu enlace o imprime tu QR', '#mi-pagina'],
  ];
  const nombre = miembro.nombre.replace(/\s*\(.*?\)/g, '').split(' ')[0];
  const saludo = !nombre || /^t[uú]$/i.test(nombre) ? 'Hola' : `Hola, ${nombre}`;
  const compartirPagina = () => { localStorage.setItem('compartido', '1'); compartir(url, negocio.nombre); };
  const pendientes = pasos.filter(([ok]) => !ok);

  return (
    <div class="columna">
      <div>
        <p class="tenue" style={{ margin: 0 }}>{fechaLarga(hoy)}</p>
        <h1 tabIndex={-1}>{query.bienvenida ? '¡Bienvenido! Tu negocio ya está en línea' : saludo}</h1>
      </div>

      <div class="kpis" data-tour="kpis">
        <div class="kpi"><span class="tenue chico">Citas hoy</span>{citas ? <b>{activas.length}</b> : <b class="esqueleto-txt" />}</div>
        <div class="kpi"><span class="tenue chico">Por confirmar</span>{citas ? <b>{porConfirmar}</b> : <b class="esqueleto-txt" />}</div>
        {admin && mes && <div class="kpi"><span class="tenue chico">Ingresos del mes</span><b>{dinero(mes.ingresos)}</b></div>}
        {admin && mes && <div class="kpi"><span class="tenue chico">Balance del mes</span><b>{dinero(mes.ingresos - mes.gastos)}</b></div>}
      </div>

      <div class="hoy-rejilla">
      <TarjetaInstalar />

      {admin && pendientes.length > 0 && !negocio.demo && (
        <div class="tarjeta columna configurar" data-tour="configurar">
          <div class="fila entre"><h3 style={{ margin: 0 }}>Termina de configurar</h3><span class="tenue chico">{pasos.length - pendientes.length} de {pasos.length}</span></div>
          <div class="progreso"><div style={{ width: `${((pasos.length - pendientes.length) / pasos.length) * 100}%` }} /></div>
          {pasos.map(([ok, t, href]) => <a href={href} class={`fila paso-config${ok ? ' hecho' : ''}`}><Icono n={ok ? 'check_circle' : 'radio_button_unchecked'} lleno={ok} /> <span class="crece">{t}</span>{!ok && <Icono n="chevron_right" />}</a>)}
        </div>
      )}

      <section class="columna hoy-agenda">
        <div class="fila entre"><h2 style={{ margin: 0 }}>{admin ? 'Agenda de hoy' : 'Tus citas de hoy'}</h2><a class="boton texto" href="/panel/agenda">Ver agenda</a></div>
        {!citas && [0, 1, 2].map(() => <div class="esqueleto-cita" />)}
        {citas && !citas.length && <div class="vacio">No hay citas hoy. Comparte tu enlace para recibir reservas.</div>}
        {citas?.map((c) => <TarjetaCita c={c} equipo={equipo} zona={negocio.zona} abrir={() => setAbierta(c)} />)}
      </section>

      <section class="tarjeta columna" id="mi-pagina" style={{ justifyItems: 'start' }}>
        <h3>{admin ? 'Tu página de reservas' : 'Tu agenda personal'}</h3>
        <p class="tenue chico" style={{ margin: 0 }}>{admin ? 'Compártela en Instagram, WhatsApp o imprime el QR para tu mostrador.' : 'Compártela con tus clientes frecuentes: verán solo tus horarios, y si estás lleno, a tus compañeros.'}</p>
        <div class="url-copiar">
          <span>{url.replace(/^https?:\/\//, '')}</span>
          <button class="boton texto" onClick={() => navigator.clipboard?.writeText(url).then(() => { localStorage.setItem('compartido', '1'); avisar('Enlace copiado'); })}><Icono n="content_copy" /> Copiar</button>
        </div>
        <div class="fila">
          <button class="boton tocable" onClick={compartirPagina}><Icono n="share" /> Compartir</button>
          <a class="boton tonal" href={url} target="_blank">Abrir</a>
        </div>
        <Qr texto={url} />
      </section>

      {admin && <p class="chico tenue">Plan {plan.nombre}{negocio.demo ? ' (demo)' : negocio.pagado_hasta && Date.parse(negocio.pagado_hasta) > Date.now() ? ` · pagado hasta el ${new Date(negocio.pagado_hasta).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}` : negocio.prueba_hasta ? ` · ${negocio.cortesia ? 'cortesía' : 'prueba gratis'} hasta el ${new Date(negocio.prueba_hasta).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}` : ''} · <a href="/panel/ajustes#plan">Cambiar</a></p>}
      </div>
      <DetalleCita cita={abierta} equipo={equipo} alCerrar={() => setAbierta(null)} alCambiar={cargar} />
    </div>
  );
}

export type { Miembro };
