# Mi cuenta

En `/equipo/cuenta` (abajo de Módulos, o la tecla M en la computadora) cada persona del equipo cambia su contraseña,
administra su huella o Face ID (ver `HUELLA.md`) y cierra su sesión.

Para cambiar la contraseña hay que escribir la actual. Al cambiarla se cierra la sesión en los demás dispositivos; en el
que se usó sigue abierta. Los avisos al celular y las huellas activadas no cambian.

Quien olvidó su contraseña le pide una nueva al administrador (*Equipo* → la persona → *Contraseña*).

El cambio va directo del navegador a Supabase Auth, sin tablas ni secretos nuevos. Para que Supabase también exija la
contraseña actual a quien no use esta pantalla, se puede encender *Require current password when updating* en
Authentication → Providers → Email; la app ya la manda.
