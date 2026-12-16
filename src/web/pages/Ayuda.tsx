import { BarraPublica, Pie, useDemo } from './Portada';
import { RECORRIDOS } from '../components/Recorrido';
const ICONO_RECORRIDO: Record<string, string> = { hoy: 'rocket_launch', agenda: 'calendar_month', equipo: 'groups', finanzas: 'payments', avisos: 'notifications', ajustes: 'tune', perfil: 'person' };
import { Icono } from '../components/ui';

// Datos de contacto de Soft Service: se definen después (Cheke). Mientras, la sección lo dice.
export const CONTACTO = { whatsapp: '', correo: '', horario: 'Lunes a sábado, 9:00 a 19:00' };

const GUIA: [string, string, string][] = [
  ['storefront', 'Revisa tu página', 'En el panel toca el ícono de tienda arriba: así ven tus clientes tu negocio. Ahí reservan sin registrarse, solo con nombre y teléfono.'],
  ['design_services', 'Ajusta servicios y precios', 'Equipo → Servicios. Cada servicio tiene categoría, duración y precio. Ocúltalo si ya no lo ofreces sin perder el historial.'],
  ['groups', 'Suma a tu equipo', 'Equipo → Agregar. Marca qué servicios hace cada quien y su horario. Con “Crear su acceso” le das usuario y contraseña para que vea su agenda.'],
  ['notifications', 'Elige tus avisos', 'Ajustes → Avisos a tus clientes (correo, WhatsApp y cuántas horas antes va el recordatorio). Lo que te llega a ti se elige en tu persona dentro de Equipo.'],
  ['qr_code_2', 'Comparte tu enlace', 'En Hoy está tu enlace y tu QR. Ponlo en tu Instagram, tu WhatsApp Business y en el mostrador. Cada profesional tiene además su enlace personal.'],
  ['payments', 'Cobra y lleva tus cuentas', 'Al terminar una cita toca “Atendida y cobrar”: se registra el ingreso con método de pago y propina. Anota gastos en Finanzas y exporta el mes a Excel.'],
];

const FAQ: [string, string][] = [
  ['¿Mis clientes necesitan descargar algo o registrarse?', 'No. Abren tu enlace, eligen servicio, profesional y hora, y dejan nombre y teléfono. Reciben su confirmación por correo o WhatsApp según tu plan.'],
  ['¿Qué pasa si el profesional que buscan está lleno?', 'Si un cliente entra al enlace personal de alguien que ya no tiene lugar ese día, le mostramos qué compañeros sí tienen horario.'],
  ['¿Puedo elegir que solo me avisen cuando agendan y no cuando confirman?', 'Sí. Cada persona del equipo elige qué avisos recibe (cita nueva, confirmación, cancelación, resumen del día) y por dónde (correo, WhatsApp o ambos).'],
  ['¿Cómo funciona el WhatsApp?', 'Los avisos salen desde el número oficial de Soft Service con el nombre de tu negocio. Están incluidos en el plan Profesional (300 al mes) y Premium (1,000). No necesitas configurar nada.'],
  ['¿Puedo cobrar anticipos?', 'Sí, en Profesional y Premium con tu propia cuenta de Mercado Pago: el dinero llega directo a ti. Mercado Pago cobra su comisión por cada pago.'],
  ['¿Puedo usar mi propio dominio?', 'Sí, en Premium. Compras el dominio (unos $300 al año) y nosotros lo conectamos. En los demás planes tu página vive en una dirección de Soft Service con el nombre de tu negocio.'],
  ['¿Qué pasa con mis datos si cancelo?', 'Puedes descargar tus citas y finanzas en Excel cuando quieras. Al cancelar guardamos tu información 30 días por si regresas y luego se borra.'],
  ['¿Hacen respaldos?', 'Sí. La base de datos se respalda todos los días y guardamos 30 días de copias.'],
  ['¿Funciona en computadora?', 'Sí. Está pensado primero para el celular, pero en computadora tienes la agenda y las finanzas con más espacio.'],
];

export function Ayuda() {
  const { iniciar, cargando } = useDemo();
  return (
    <>
      <BarraPublica />
      <main class="pagina media">
        <h1 tabIndex={-1}>Ayuda</h1>
        <p class="tenue">Guía de inicio rápido, preguntas frecuentes y cómo contactarnos.</p>

        <section class="columna mt">
          <h2>Inicio rápido (5 minutos)</h2>
          <div class="rejilla-items guia">
          {GUIA.map(([i, t, d], n) => (
            <div class="tarjeta plana fila" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <span class="paso-num">{n + 1}</span>
              <div class="crece"><h3><Icono n={i} /> {t}</h3><p class="tenue" style={{ margin: 0 }}>{d}</p></div>
            </div>
          ))}
          </div>
          <a class="boton contorno" href="/registro?demo=1"><Icono n="play_circle" /> Practicar en una demostración</a>
          <button class="boton texto" disabled={cargando} onClick={() => iniciar()}>O entrar directo a una demo ya armada</button>
        </section>

        <section class="columna mt">
          <h2>Recorridos guiados</h2>
          <p class="tenue" style={{ margin: 0 }}>Dentro de tu panel, cada pantalla tiene una guía corta. Sale sola la primera vez y la vuelves a ver con el botón <Icono n="help" /> de arriba. Ábrela desde aquí:</p>
          <div class="rejilla recorridos-lista">
            {Object.entries(RECORRIDOS).map(([id, r]) => (
              <a class="tarjeta plana fila" href={`/panel${id === 'hoy' ? '' : `/${id}`}?guia=1`}><Icono n={ICONO_RECORRIDO[id] ?? 'help'} /><span class="crece">{r.nombre}</span><small class="tenue">{r.pasos.length} pasos</small></a>
            ))}
          </div>
        </section>

        <section class="mt">
          <h2>Preguntas frecuentes</h2>
          {FAQ.map(([q, a]) => (
            <details class="faq"><summary>{q}</summary><p>{a}</p></details>
          ))}
        </section>

        <section class="tarjeta tonal columna mt" id="contacto">
          <h2>Contacto</h2>
          {CONTACTO.whatsapp ? <a class="boton" href={`https://wa.me/52${CONTACTO.whatsapp}`}><Icono n="chat" /> Escríbenos por WhatsApp</a> : <p style={{ margin: 0 }}>Muy pronto publicaremos nuestro WhatsApp y correo de soporte.</p>}
          {CONTACTO.correo && <a href={`mailto:${CONTACTO.correo}`}>{CONTACTO.correo}</a>}
          <p class="chico" style={{ margin: 0 }}>Horario de atención: {CONTACTO.horario}.</p>
        </section>
      </main>
      <Pie />
    </>
  );
}
