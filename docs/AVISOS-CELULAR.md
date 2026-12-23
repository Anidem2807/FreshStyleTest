# Avisos al celular de cada cita nueva

Cuando alguien reserva, al barbero de esa cita le llega una notificación en el celular (como la de cualquier app),
aunque tenga Somos Style cerrada. Es Web Push estándar: gratis y sin servicios extra.

## Cómo se activa (cada persona, en cada celular)
1. Agenda → campana (arriba) o la tarjeta "¿Te avisamos de cada cita nueva?".
2. **Activar avisos en este celular** y aceptar el permiso.
3. **Probar aviso** para ver que llega.

- **Android:** Chrome, desde la página o la app instalada.
- **iPhone (iOS 16.4+):** primero Safari → Compartir → **Agregar a inicio**, y activar desde el ícono nuevo. En Safari normal iOS no deja.
- Un administrador puede prender **"También las citas de los demás"** para recibir las de todos los barberos.

## Cuándo llega
- Reserva en línea sin anticipo: al reservar.
- Reserva con anticipo de Mercado Pago: cuando se aprueba el pago.
- Cita agendada desde el panel por otra persona (el admin en la agenda de Aarón): le llega a ese barbero, no a quien la agendó.
- El cliente confirma o cancela (enlace del correo o botón de WhatsApp): "Cita confirmada" / "Cita cancelada". Reemplaza al aviso anterior de esa cita.
- Alguien del equipo cancela una cita desde el panel: "Cita cancelada" al barbero de la cita y a los admins con "las de todos" (a quien la canceló no le llega).
- Al tocar el aviso se abre la agenda en el día de la cita.

## Técnico
- Migración `20261220020000_avisos_celular.sql` (solo agrega `push_suscripciones` y `push_vapid`, con RLS y sin acceso público).
- Las llaves VAPID las crea el Worker la primera vez y las guarda en `push_vapid`: no hay secretos que dar de alta.
  Si se borran, cada quien vuelve a activar los avisos.
- Envío y cifrado (RFC 8291 / 8292) en `src/worker/lib/push.ts`; rutas en `src/worker/routes/avisosCelular.ts`;
  la notificación la muestra `public/sw.js`. Suscripciones vencidas (404/410) se borran solas.
- Solo se manda a servicios de avisos de navegadores (Google, Apple, Mozilla, Microsoft).
- Sin la migración aplicada, la reserva sigue igual y simplemente no hay avisos.
