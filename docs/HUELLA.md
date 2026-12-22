# Entrar con huella o Face ID

El equipo puede entrar con la huella, Face ID o el PIN de su dispositivo en lugar de escribir la contraseña.
Usa las passkeys de Supabase Auth; no hay tablas propias ni servicios nuevos. La contraseña sigue funcionando siempre.

## Configuración (Supabase → Authentication → Passkeys)

- **Relying Party ID**: `somosstyle.com`
- **Relying Party Origins**: `https://somosstyle.com`

**No cambies el Relying Party ID.** Las huellas quedan amarradas a ese dominio: si cambia, todas dejan de servir y cada
persona tiene que activar la suya otra vez. Si algún día cambia el dominio, actualiza también `DOMINIO` en `src/web/huella.ts`.

Supabase marca esta función como experimental. Si se apaga en su panel, el botón desaparece solo y se entra con contraseña.

## Uso

- **Activar**: entrar con contraseña → menú del equipo (abajo de Módulos) → *Entrar con huella o Face ID* → *Activar en este dispositivo*. Se hace una vez por dispositivo.
- **Entrar**: en `/entrar`, tocar *Entrar con huella o Face ID*.
- **Celular perdido**: entrar desde otro dispositivo y tocar *Quitar*. Eso impide volver a entrar con esa huella, pero no
  cierra una sesión que ya estuviera abierta en ese celular; tocar *Salir* cierra la sesión en todos los dispositivos.

Solo aparece en `somosstyle.com`, no en el dominio anterior.
