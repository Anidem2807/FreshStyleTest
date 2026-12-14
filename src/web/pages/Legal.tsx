import { BarraPublica, Pie } from './Portada';

const ACTUALIZADO = '14 de diciembre de 2026';

export function Terminos() {
  return (
    <>
      <BarraPublica />
      <main class="pagina angosta legal">
        <h1 tabIndex={-1}>Términos de servicio</h1>
        <p>Última actualización: {ACTUALIZADO}.</p>
        <h2>1. Qué es Soft Service</h2>
        <p>Soft Service (“la plataforma”) es un software en línea para que negocios de servicios (barberías, salones, consultorios y similares, “el Negocio”) administren citas, equipo, avisos y finanzas básicas, y para que sus clientes reserven en línea.</p>
        <h2>2. Cuenta y uso</h2>
        <ul>
          <li>Quien crea la cuenta declara ser mayor de edad y tener facultades para obligar al Negocio.</li>
          <li>El Negocio es responsable de la información que captura, de su equipo y de los servicios que presta a sus clientes. Soft Service no presta esos servicios ni responde por ellos.</li>
          <li>Está prohibido usar la plataforma para enviar publicidad no solicitada, suplantar a terceros o cualquier fin ilícito.</li>
        </ul>
        <h2>3. Planes, prueba y pagos</h2>
        <ul>
          <li>Cada plan incluye las funciones y límites publicados en la página de planes. Los precios están en pesos mexicanos e incluyen IVA.</li>
          <li>La prueba gratuita dura 14 días. Al terminar, el Negocio elige un plan y un método de pago para seguir usándola.</li>
          <li>La suscripción es mensual y se renueva sola. Puede cancelarse en cualquier momento; el servicio sigue activo hasta el fin del periodo pagado. No hay reembolsos por periodos parciales.</li>
          <li>Los mensajes de WhatsApp por encima de lo incluido, el dominio propio y las comisiones de procesadores de pago (p. ej. Mercado Pago) se cobran aparte según se indique.</li>
        </ul>
        <h2>4. Disponibilidad y respaldos</h2>
        <p>Buscamos una disponibilidad mensual de 99.5 %, excluyendo mantenimientos avisados con anticipación y fallas de proveedores externos (correo, WhatsApp, internet). Respaldamos la información diariamente y conservamos 30 días de copias. Si la disponibilidad mensual queda por debajo de lo indicado, el Negocio puede solicitar una bonificación proporcional en su siguiente mes.</p>
        <h2>5. Datos del Negocio</h2>
        <p>La información capturada pertenece al Negocio. Puede exportarla en cualquier momento. Al cancelar, se conserva 30 días y después se elimina de forma definitiva, salvo lo que la ley obligue a guardar.</p>
        <h2>6. Demostraciones</h2>
        <p>Las cuentas de demostración contienen datos ficticios, no envían avisos reales y se eliminan automáticamente al cumplir una hora.</p>
        <h2>7. Limitación de responsabilidad</h2>
        <p>La plataforma se ofrece “tal cual”. Nuestra responsabilidad total frente al Negocio se limita al monto pagado en los últimos tres meses. No respondemos por ganancias perdidas, citas no atendidas ni fallas de terceros.</p>
        <h2>8. Cambios</h2>
        <p>Podemos actualizar estos términos; avisaremos por correo y en la plataforma con al menos 15 días de anticipación cuando el cambio sea relevante.</p>
        <h2>9. Ley aplicable</h2>
        <p>Estos términos se rigen por las leyes de los Estados Unidos Mexicanos. Cualquier controversia se resolverá ante los tribunales competentes de Guadalajara, Jalisco, salvo lo que disponga la Ley Federal de Protección al Consumidor.</p>
      </main>
      <Pie />
    </>
  );
}

export function Privacidad() {
  return (
    <>
      <BarraPublica />
      <main class="pagina angosta legal">
        <h1 tabIndex={-1}>Aviso de privacidad</h1>
        <p>Última actualización: {ACTUALIZADO}. Aviso integral conforme a la Ley Federal de Protección de Datos Personales en Posesión de los Particulares.</p>
        <h2>¿Quién trata tus datos?</h2>
        <ul>
          <li><b>Si eres dueño o parte del equipo de un Negocio:</b> Soft Service es responsable de los datos de tu cuenta.</li>
          <li><b>Si reservaste una cita:</b> el Negocio donde reservaste es el responsable de tus datos. Soft Service los trata por su cuenta, como encargado, solo para operar la agenda.</li>
        </ul>
        <h2>Datos que recabamos</h2>
        <ul>
          <li>Cuenta del Negocio: nombre, correo, teléfono, contraseña (cifrada) y datos del negocio.</li>
          <li>Clientes que reservan: nombre, teléfono, correo (opcional), servicio, fecha y notas que escriban.</li>
          <li>Datos técnicos mínimos para seguridad (dirección IP y registros del servidor).</li>
        </ul>
        <p>No pedimos datos sensibles. En consultorios de salud, recomendamos no escribir información clínica en las notas de la cita.</p>
        <h2>Para qué los usamos</h2>
        <ul>
          <li>Finalidades necesarias: agendar, confirmar, recordar y cancelar citas; enviar avisos por correo o WhatsApp; dar acceso al Negocio y su equipo; facturar la suscripción; dar soporte.</li>
          <li>Finalidad secundaria (puedes negarte): enviarte novedades de la plataforma. Escríbenos para oponerte.</li>
        </ul>
        <h2>Con quién los compartimos</h2>
        <p>Con proveedores que nos ayudan a operar, solo para ese fin: alojamiento y base de datos (Cloudflare, Supabase), correo (Resend), WhatsApp (Meta) y pagos (Mercado Pago). Algunos están fuera de México. No vendemos datos personales.</p>
        <h2>Tus derechos ARCO</h2>
        <p>Puedes pedir acceso, rectificación, cancelación u oposición, o revocar tu consentimiento. Si reservaste en un Negocio, dirígete primero a él; también puedes escribirnos y lo canalizamos. Responderemos en un máximo de 20 días hábiles. El medio de contacto está en la sección de <a href="/ayuda#contacto">Contacto</a>.</p>
        <h2>Conservación y seguridad</h2>
        <p>Usamos conexiones cifradas, contraseñas cifradas y acceso restringido por negocio. Las citas se conservan mientras el Negocio tenga cuenta y 30 días después de cancelarla.</p>
        <h2>Cookies</h2>
        <p>Solo usamos almacenamiento local necesario para mantener tu sesión. No usamos cookies de publicidad.</p>
        <h2>Cambios</h2>
        <p>Publicaremos cualquier cambio en esta página con su fecha de actualización.</p>
      </main>
      <Pie />
    </>
  );
}
