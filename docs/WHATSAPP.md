# WhatsApp en Somos Style

La agenda de Renew Style manda avisos por **WhatsApp Cloud API de Meta** (directo, sin Twilio) y sigue mandando correo con Resend.

| Momento | WhatsApp | Correo |
| --- | --- | --- |
| Cita agendada (web, panel o anticipo pagado) | Plantilla `cita_agendada` con botón **Ver mi cita** | Sí, siempre (trae el botón de calendario) |
| Recordatorio 3 h antes | Plantilla `cita_recordatorio` con botones **Confirmar** / **Cancelar cita** | Solo si el WhatsApp no salió |
| Snoop cancela la cita | Plantilla `cita_cancelada` con botón **Reservar otra cita** | Sí |
| Se libera un horario y le toca a alguien de la lista de espera | Plantilla `lista_espera_turno` con botones **Confirmar cita** / **No puedo** | Sí, con enlace a la página del turno |
| El cliente toca Confirmar / Cancelar | La cita cambia en la agenda y le contestamos con un texto (gratis) | — |

Encuestas y "ya te toca tu corte" siguen solo por correo.

**Si WhatsApp no está configurado, o Meta rechaza un mensaje, no pasa nada:** la cita se guarda y el correo sale igual. `/api/salud` muestra `whatsapp.envio` y `whatsapp.webhook`.

Los pedidos de perfumes no cambian: el cliente manda el pedido a Eduardo o Aarón desde su propio WhatsApp con el botón del catálogo. Eso ya es gratis y les llega directo.

## Por qué Meta directo y no Twilio

- Meta no cobra mensualidad. Cobra por cada plantilla entregada (utilidad en México: unos centavos de dólar por mensaje; tabla oficial: https://developers.facebook.com/docs/whatsapp/pricing). Las respuestas de texto que mandamos después de que el cliente toca un botón son gratis.
- Twilio cobra lo mismo que Meta **más** su comisión por mensaje y la renta del número.
- El código usa la Graph API `v23.0` (constante `VERSION_GRAPH` en `src/worker/lib/whatsapp.ts`).

## Pasos (los hace Cheke)

### 1. App y número
1. Entra a https://developers.facebook.com/apps → **Crear app** → caso de uso **Conectarte con clientes por WhatsApp**. Ligala a un portafolio comercial (créalo como "Renew Style" si no hay).
2. En **WhatsApp → Configuración de la API** Meta te da un número de prueba. Agrega tu celular como destinatario para probar sin costo.
3. Para producción, **Agregar número de teléfono**: un número que hoy **no** tenga WhatsApp (un chip nuevo sirve). Nombre visible: **Renew Style**. Meta revisa el nombre.
4. En **WhatsApp Manager → Configuración de pagos** agrega una tarjeta. Sin tarjeta solo funciona el número de prueba.

### 2. Plantillas (WhatsApp Manager → Plantillas de mensajes → Crear)
Las tres: categoría **Utilidad**, idioma **Español (MEX)**, nombre exacto como abajo.

**`cita_agendada`**
- Cuerpo:
  ```
  Hola {{1}}, tu cita en Renew Style quedó agendada.

  📅 {{2}}, {{3}}
  ✂️ {{4}}
  📍 {{5}}

  Si no puedes llegar, cancélala desde el enlace para que alguien más aproveche el horario.
  ```
  Ejemplos: `Ana`, `Lunes, 4 de enero`, `11:00 a.m.`, `Corte clásico`, `Av. Siempre Viva 123`
- Pie: `Renew Style`
- Botón **Visitar sitio web** → texto `Ver mi cita`, URL **dinámica** `https://somosstyle.com/cita/{{1}}`, ejemplo `0b9f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b`

**`cita_recordatorio`**
- Cuerpo:
  ```
  Hola {{1}}, te esperamos hoy a las {{2}} para tu {{3}} en Renew Style. ¿Nos confirmas que vienes?
  ```
  Ejemplos: `Ana`, `11:00 a.m.`, `Corte clásico`
- Pie: `Renew Style`
- Botones **Respuesta rápida**, en este orden: `Confirmar`, `Cancelar cita`

**`cita_cancelada`**
- Cuerpo:
  ```
  Hola {{1}}, la barbería tuvo que cancelar tu cita del {{2}} a las {{3}}. Lamentamos el cambio; puedes reservar otro horario cuando quieras.
  ```
  Ejemplos: `Ana`, `Lunes, 4 de enero`, `11:00 a.m.`
- Botón **Visitar sitio web** → texto `Reservar otra cita`, URL **estática** `https://somosstyle.com/reservar`

**`lista_espera_turno`** (también Utilidad y Español (MEX))
- Cuerpo:
  ```
  Hola {{1}}, esta es la actualización de tu solicitud en la lista de espera de Renew Style.

  Horario asignado a tu solicitud:
  📅 {{2}}, {{3}}
  ✂️ {{4}}

  Queda apartado a tu nombre hasta las {{5}}. Si no recibimos respuesta, pasa a la siguiente persona de la lista.
  ```
  Ejemplos: `Ana`, `Lunes, 4 de enero`, `11:00 a.m.`, `Corte clásico`, `9:45 a.m. de hoy`
- Pie: `Renew Style`
- Botones **Respuesta rápida**, en este orden: `Confirmar cita`, `No puedo`
- La categoría final la decide Meta. Si la pasa a Marketing sigue funcionando, pero cuesta más; se puede pedir revisión durante 60 días.
- Mientras no esté aprobada, el aviso de la lista de espera sale solo por correo.

### 3. Token permanente
1. https://business.facebook.com/settings → **Usuarios del sistema** → **Agregar** (rol Administrador).
2. **Asignar activos**: la app y la cuenta de WhatsApp (control total).
3. **Generar token** → la app → caducidad **Nunca** → permisos `whatsapp_business_messaging` y `whatsapp_business_management`.

### 4. Secretos en Cloudflare
Workers & Pages → `somosstyle` → **Settings → Variables and Secrets → Add** (tipo **Secret**, no en Build):

| Nombre | De dónde sale |
| --- | --- |
| `WHATSAPP_TOKEN` | El token del paso 3 |
| `WHATSAPP_PHONE_ID` | WhatsApp → Configuración de la API → **Identificador del número de teléfono** (no el número) |
| `WHATSAPP_APP_SECRET` | Configuración de la app → Básica → **Clave secreta de la app** |
| `WHATSAPP_VERIFY_TOKEN` | Una palabra larga que tú inventes; la vuelves a pegar en el paso 5 |

### 5. Webhook (para los botones Confirmar / Cancelar)
1. App → WhatsApp → **Configuración** → Webhook → **Editar**.
2. URL de devolución: `https://somosstyle.com/api/whatsapp/webhook`; token de verificación: el mismo `WHATSAPP_VERIFY_TOKEN`.
3. En **Campos del webhook**, suscribe `messages`.
4. Configuración de la app → Básica: URL de política de privacidad `https://somosstyle.com/privacidad.html`. Luego pon la app en modo **Publicado** (Live): en modo desarrollo Meta no manda los toques de botón de números reales.

### 6. Probar
- `https://somosstyle.com/api/salud` debe mostrar `"whatsapp":{"envio":true,"webhook":true}`.
- Reserva una cita con tu número: llega el WhatsApp de confirmación y el correo.
- Para el recordatorio, reserva con más de 3 horas de anticipación para una cita del mismo día; el cron lo manda cuando falten 3 horas o menos.

## Número de Snoop en coexistencia (app WhatsApp Business + API)

Meta solo deja conectar un número que ya usa la app WhatsApp Business con **Embedded Signup**, y eso pide que la app
de Meta (la de JEPDigital) sea **Tech Provider**. Es gratis: se siguen pagando solo los mensajes de plantilla.

### 1. Mientras Meta revisa (lo hace Cheke)

1. **Snoop:** instala WhatsApp Business con el chip nuevo (versión 2.24.17 o mayor), nombre `Renew Style`, foto y horario,
   y úsalo con normalidad. Meta rechaza números recién creados; cuenta con unos 7 días de uso antes del alta.
2. **Verificar JEPDigital:** business.facebook.com → Configuración del negocio → Centro de seguridad → Iniciar verificación.
   Pide razón social, dirección, teléfono, sitio web con el mismo nombre y a veces un documento (constancia del SAT, comprobante de domicilio).
3. **Tech Provider:** developers.facebook.com → tu app → WhatsApp → *Become a Tech Provider*. Sigue los pasos hasta App Review.
4. **App Review:** en *Revisión de la app → Permisos y funciones* pide **acceso avanzado** a `whatsapp_business_messaging`
   y `whatsapp_business_management`. Usa los dos videos de abajo. Ícono: `snoopstyle/icono-meta-1024.png`; política: `https://somosstyle.com/privacidad.html`.
5. **Facebook Login for Business → Configuraciones → Crear**: plantilla *WhatsApp Embedded Signup*, tipo de token
   *System-user access token*, activos *WhatsApp accounts*, permisos los dos de arriba. Copia el **ID de configuración**.
6. **App → WhatsApp → Configuración → Campos del webhook:** además de `messages`, suscribe `account_update`, `history`,
   `smb_app_state_sync` y `smb_message_echoes` (el Worker los acepta y no los guarda).
7. **Cloudflare → somosstyle → Settings → Variables and Secrets**, ambos como *Secret*:
   `META_APP_ID` (ID de la app) y `WHATSAPP_CONFIG_ID` (ID de configuración del paso 5).

### 2. Videos para App Review

Graba la pantalla de la computadora, sin audio, con subtítulos o notas en inglés si Meta los pide.

- **Video 1, `whatsapp_business_messaging`:** entra a `https://somosstyle.com/reservar`, aparta una cita con tu número,
  y muestra en tu teléfono el mensaje `cita_agendada` que llega. Luego, en Equipo → Agenda → la cita → **Enviar recordatorio**,
  muestra que llega y toca **Confirmar**: la cita cambia a confirmada y llega la respuesta.
- **Video 2, `whatsapp_business_management`:** en WhatsApp Manager crea una plantilla de Utilidad (por ejemplo `cita_prueba`),
  envíala a revisión y muestra que queda en la lista. Después, en Equipo, toca **Conectar con Meta** y recorre el
  flujo de alta hasta la pantalla de elegir cuenta (puedes cerrar ahí).

### 3. El alta (cuando Meta apruebe)

1. Con el teléfono de Snoop a la mano y la app WhatsApp Business abierta, entra como admin a **Inicio (Más en el celular) → Conecta el WhatsApp
   del negocio → Conectar con Meta**.
2. En la ventana de Meta: elige el portafolio, escribe el número del chip. WhatsApp le manda a Snoop un mensaje de Facebook
   Business: tocar **Conectar**, **Conectar a la plataforma**, **Confirmar** (compartir historial) y pegar el código en la ventana.
3. Al terminar, el Worker cambia el código por un token, suscribe la cuenta a la app y arranca la sincronización de
   contactos e historial (Meta da 24 h para hacerlo; por eso es automático). Deja la app abierta unos minutos.
4. Si la tarjeta dice "Falta un último ajuste", abre **Detalle para soporte**, copia `phoneId` y ponlo como `WHATSAPP_PHONE_ID` en Cloudflare (Secret).
5. En business.facebook.com → Usuarios del sistema → tu usuario → **Asignar activos** → la cuenta de WhatsApp nueva con control total,
   para que `WHATSAPP_TOKEN` pueda enviar desde ella. Luego toca **Revisar conexión** (tarjeta "Respuestas de WhatsApp") en Inicio (Más en el celular).
6. Las plantillas viven en cada cuenta: si la cuenta es nueva, crea otra vez `cita_agendada`, `cita_recordatorio` y `cita_cancelada`
   (sección de arriba) y espera la aprobación antes de apagar el número temporal.
7. Agrega un método de pago a la cuenta nueva en WhatsApp Manager (como Tech Provider no se comparte línea de crédito).

## Lista de espera por turnos

Código en `src/worker/routes/espera.ts`; tabla `espera_ofertas` (migración `20261223000000_turnos_espera.sql`).

1. Se libera un horario (cancelan, se mueve una cita, se quita un bloqueo o cambia el horario). Se le aparta a la primera
   persona de la fila que quepa, por orden de llegada, y le llegan el WhatsApp y el correo. Cada horario se ofrece a una sola persona.
2. Mientras está apartado (15 minutos, `MINUTOS_TURNO`) no aparece en la reserva pública. Desde el panel sí se puede agendar encima.
3. **Confirmar cita** crea la cita y manda la confirmación de siempre (con anticipo, manda el enlace para pagarlo).
4. **No puedo**, o 15 minutos sin respuesta: pasa a la siguiente persona. Quien dijo que no puede sigue en la fila para otra
   hora de ese día; quien no contestó sale de la fila y puede volver a anotarse.
5. Si contesta tarde y el horario sigue libre, se le da. Si ya se ocupó, regresa a la fila.
6. Si nadie lo toma, el horario vuelve a la reserva pública.

Los avisos salen de 8:00 a 21:00; lo que se libera de noche se avisa a las 8. Solo se ofrecen horarios a más de 75 minutos.
Máximo 3 avisos por persona y día. El cron corre cada minuto para vencer los turnos.
