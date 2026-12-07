# WhatsApp en Somos Style

La agenda de Renew Style manda avisos por **WhatsApp Cloud API de Meta** (directo, sin Twilio) y sigue mandando correo con Resend.

| Momento | WhatsApp | Correo |
| --- | --- | --- |
| Cita agendada (web, panel o anticipo pagado) | Plantilla `cita_agendada` con botón **Ver mi cita** | Sí, siempre (trae el botón de calendario) |
| Recordatorio 3 h antes | Plantilla `cita_recordatorio` con botones **Confirmar** / **Cancelar cita** | Solo si el WhatsApp no salió |
| Snoop cancela la cita | Plantilla `cita_cancelada` con botón **Reservar otra cita** | Sí |
| El cliente toca Confirmar / Cancelar | La cita cambia en la agenda y le contestamos con un texto (gratis) | — |

Encuestas, "ya te toca tu corte" y lista de espera siguen solo por correo: Meta los cuenta como marketing y cuestan más.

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
- Botón **Visitar sitio web** → texto `Ver mi cita`, URL **dinámica** `https://snoopstyle.jep.digital/cita/{{1}}`, ejemplo `0b9f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b`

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
- Botón **Visitar sitio web** → texto `Reservar otra cita`, URL **estática** `https://snoopstyle.jep.digital/reservar`

### 3. Token permanente
1. https://business.facebook.com/settings → **Usuarios del sistema** → **Agregar** (rol Administrador).
2. **Asignar activos**: la app y la cuenta de WhatsApp (control total).
3. **Generar token** → la app → caducidad **Nunca** → permisos `whatsapp_business_messaging` y `whatsapp_business_management`.

### 4. Secretos en Cloudflare
Workers & Pages → `freshstyletest` → **Settings → Variables and Secrets → Add** (tipo **Secret**, no en Build):

| Nombre | De dónde sale |
| --- | --- |
| `WHATSAPP_TOKEN` | El token del paso 3 |
| `WHATSAPP_PHONE_ID` | WhatsApp → Configuración de la API → **Identificador del número de teléfono** (no el número) |
| `WHATSAPP_APP_SECRET` | Configuración de la app → Básica → **Clave secreta de la app** |
| `WHATSAPP_VERIFY_TOKEN` | Una palabra larga que tú inventes; la vuelves a pegar en el paso 5 |

### 5. Webhook (para los botones Confirmar / Cancelar)
1. App → WhatsApp → **Configuración** → Webhook → **Editar**.
2. URL de devolución: `https://snoopstyle.jep.digital/api/whatsapp/webhook`; token de verificación: el mismo `WHATSAPP_VERIFY_TOKEN`.
3. En **Campos del webhook**, suscribe `messages`.
4. Configuración de la app → Básica: URL de política de privacidad `https://snoopstyle.jep.digital/privacidad.html`. Luego pon la app en modo **Publicado** (Live): en modo desarrollo Meta no manda los toques de botón de números reales.

### 6. Probar
- `https://snoopstyle.jep.digital/api/salud` debe mostrar `"whatsapp":{"envio":true,"webhook":true}`.
- Reserva una cita con tu número: llega el WhatsApp de confirmación y el correo.
- Para el recordatorio, reserva con más de 3 horas de anticipación para una cita del mismo día; el cron lo manda cuando falten 3 horas o menos.
