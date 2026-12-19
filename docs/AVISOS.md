# Avisos de la app que le tocan a soporte

La app le habla al dueño, al admin y a los vendedores en segunda persona y sin términos técnicos.
Cuando falta configuración, muestra un texto neutro ("avísale a soporte"). Esta tabla dice qué
significa cada aviso y qué hay que hacer.

| Lo que ve el usuario | Dónde | Qué significa | Qué hacer |
|---|---|---|---|
| "No se puede entrar por ahora. Avísale a soporte." | Entrar | El Worker no devuelve la URL o la llave publicable de Supabase en `/api/config`. | Revisa `SUPABASE_URL` y `SUPABASE_ANON_KEY` en Cloudflare. |
| "Mercado Pago aún no está conectado. Pide a soporte que lo active…" | Agenda → Anticipo | Falta el Access Token de Mercado Pago. | Pon `MP_ACCESS_TOKEN` (y `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET`) como secretos en Cloudflare. |
| "Mercado Pago rechazó la conexión. Pide a soporte que la revise." | Agenda → Anticipo | Mercado Pago no acepta el Access Token guardado. | Genera uno nuevo en Mercado Pago y cámbialo en `MP_ACCESS_TOKEN`. |
| "…modo de prueba: los pagos no son reales" | Agenda → Anticipo | El Access Token es de prueba (`TEST-…`). | Para probar, paga con una tarjeta de prueba en ventana de incógnito. Para cobrar de verdad, usa el token de producción. |
| "WhatsApp aún no está configurado. Avísale a soporte." | Inicio (Más en el celular) → Respuestas de WhatsApp | Faltan `WHATSAPP_TOKEN` o `WHATSAPP_PHONE_ID`. | Ver `WHATSAPP.md`, paso 4. |
| "No encontramos tu cuenta de WhatsApp Business. Escribe su ID…" | Inicio (Más en el celular) → Respuestas de WhatsApp | El token no ve la cuenta (WABA) que tiene el número. | Copia el ID de la cuenta de WhatsApp Business desde WhatsApp Manager. |
| "La conexión con Meta aún no está configurada. Avísale a soporte." | Inicio (Más en el celular) → Conecta el WhatsApp del negocio | Faltan `META_APP_ID`, `WHATSAPP_CONFIG_ID` o `WHATSAPP_APP_SECRET`. | Ver `WHATSAPP.md`, sección de coexistencia. Mientras falten, la tarjeta no aparece. |
| "Falta un último ajuste… Avísale a soporte." | Inicio (Más en el celular) → Conecta el WhatsApp del negocio | El alta devolvió un número distinto al de `WHATSAPP_PHONE_ID`. | Abre "Detalle para soporte", copia `phoneId` y ponlo como `WHATSAPP_PHONE_ID` en Cloudflare. Luego toca "Revisar conexión". |
| "Meta no aceptó la conexión. Intenta de nuevo." | Inicio (Más en el celular) → Conecta el WhatsApp del negocio | Falló el cambio del código por token. El mensaje de Meta queda en "Detalle para soporte". | Revisa `WHATSAPP_APP_SECRET` y que la app de Meta esté aprobada. |
| "Aún nadie atiende citas…" | Agenda | Ninguna cuenta activa tiene horario de barbero. | En Equipo, activa "Atiende citas" en la cuenta de quien da los cortes. |

"Detalle para soporte" es una sección plegada en las tarjetas de WhatsApp con la respuesta completa
del servidor. Solo sirve para diagnosticar; el usuario no necesita abrirla.
