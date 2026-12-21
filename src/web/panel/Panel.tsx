import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { ComponentChildren } from 'preact';
import { esAdmin, iniciarSesion, salir, sesion, yo } from '../api';
import { aplicarColores } from '../tema';
import { accesoVigente } from '../../shared/tipos';
import { Vencido } from './Vencido';
import { Cargando, Icono, Logo } from '../components/ui';
import { Hoy } from './Hoy';
import { Agenda } from './Agenda';
import { EquipoPagina } from './Equipo';
import { Finanzas } from './Finanzas';
import { Ajustes } from './Ajustes';
import { Avisos } from './Avisos';
import { MiPerfil } from './MiPerfil';
import { Recorrido, iniciarRecorrido } from '../components/Recorrido';

function CintaDemo({ expira }: { expira: string }) {
  const [resta, setResta] = useState(() => Date.parse(expira) - Date.now());
  useEffect(() => {
    const t = setInterval(() => setResta(Date.parse(expira) - Date.now()), 30_000);
    return () => clearInterval(t);
  }, [expira]);
  const min = Math.max(0, Math.round(resta / 60000));
  return (
    <div class="cinta-demo" role="status">
      <span class="solo-movil">Demo</span><span class="solo-escritorio">Demostración</span> · se borra en {min} min<span class="solo-escritorio"> · nada se envía de verdad: revisa la</span> · <a href="/panel/avisos"><span class="solo-movil">Avisos</span><span class="solo-escritorio">Bandeja de avisos</span></a> · <a href="/registro">Crear mi negocio</a>
    </div>
  );
}

export function Panel({ seccion }: { seccion?: string }) {
  const { route, path } = useLocation();
  useEffect(() => {
    iniciarSesion().then(() => {
      if (!sesion.value) route('/entrar', true);
    });
  }, []);
  useEffect(() => {
    if (yo.value) aplicarColores(yo.value.negocio.colores);
    return () => aplicarColores(null);
  }, [yo.value?.negocio.colores]);

  if (sesion.value === undefined || (sesion.value && !yo.value)) return <Cargando />;
  if (!yo.value) return null;
  const { negocio, miembro } = yo.value;
  const admin = esAdmin();
  const s = seccion ?? 'hoy';
  const nav: [string, string, string][] = admin
    ? [['hoy', 'Hoy', 'home'], ['agenda', 'Agenda', 'calendar_month'], ['equipo', 'Equipo', 'groups'], ['finanzas', 'Finanzas', 'payments'], ['ajustes', 'Ajustes', 'tune']]
    : [['hoy', 'Hoy', 'home'], ['agenda', 'Mi agenda', 'calendar_month'], ['perfil', 'Mi perfil', 'person'], ['avisos', 'Avisos', 'notifications']];

  let contenido: ComponentChildren;
  const vista = s === 'agenda' || s === 'avisos' || s === 'perfil' || (admin && ['equipo', 'finanzas', 'ajustes'].includes(s)) ? s : 'hoy';
  if (!accesoVigente(negocio)) contenido = <Vencido />;
  else if (s === 'agenda') contenido = <Agenda />;
  else if (s === 'equipo' && admin) contenido = <EquipoPagina />;
  else if (s === 'finanzas' && admin) contenido = <Finanzas />;
  else if (s === 'ajustes' && admin) contenido = <Ajustes />;
  else if (s === 'avisos') contenido = <Avisos />;
  else if (s === 'perfil') contenido = <MiPerfil />;
  else contenido = <Hoy />;

  return (
    <div class="con-riel">
      {negocio.demo && negocio.expira_en && <CintaDemo expira={negocio.expira_en} />}
      <header class="barra-sup">
        <a href="/panel" class="marca"><Logo src={negocio.logo} nombre={negocio.nombre} /><span>{negocio.nombre}</span></a>
        <span class="crece" />
        <button class="boton-icono" data-tour="ayuda" aria-label="Guía de esta pantalla" onClick={() => iniciarRecorrido(vista, true)}><Icono n="help" /></button>
        {admin && <a class="boton-icono" data-tour="avisos" href="/panel/avisos" aria-label="Bandeja de avisos"><Icono n="notifications" /></a>}
        <a class="boton-icono" href={`/n/${negocio.slug}`} target="_blank" aria-label="Ver mi página pública"><Icono n="storefront" /></a>
        <button class="boton-icono" aria-label={`Salir (${miembro.nombre})`} onClick={async () => { await salir(); route('/'); }}><Icono n="logout" /></button>
      </header>
      <main class="pagina">{contenido}</main>
      {accesoVigente(negocio) && <Recorrido seccion={vista} />}
      <nav class="nav" aria-label="Secciones">
        {nav.map(([id, t, i]) => (
          <a href={id === 'hoy' ? '/panel' : `/panel/${id}`} aria-current={s === id || (id === 'hoy' && path === '/panel') ? 'page' : undefined}>
            <span class="pastilla"><Icono n={i} /></span>
            {t}
          </a>
        ))}
      </nav>
    </div>
  );
}
