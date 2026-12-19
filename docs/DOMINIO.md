# Mudanza a somosstyle.com

Somos Style pasa de `snoopstyle.jep.digital` a `somosstyle.com`. El dominio viejo no se apaga: sus páginas
redirigen al nuevo y su `/api/*` sigue respondiendo (webhooks, apps instaladas y QR impresos siguen funcionando).

## Estado al 19 dic 2026

- `somosstyle.com` registrado en Hostinger, con los nameservers de Cloudflare (`heidi` y `tom`, los mismos de `jep.digital`).
- En Resend, `somosstyle.com` ya está **Verified** (DKIM y `send.somosstyle.com`).
- La zona trae registros de "este dominio no recibe correo": MX nulo (`0 .`), SPF `-all` en la raíz y DMARC `p=reject`.
  Los correos de Resend pasan igual porque van firmados con DKIM de `somosstyle.com`, pero conviene cambiar el MX nulo
  por Email Routing (paso 4) para que las respuestas a `citas@` lleguen a algún lado.

## Pasos

### Antes de fusionar el PR

1. **Cloudflare → somosstyle.com → Overview**: la zona debe decir **Active**. En **DNS**, la raíz (`somosstyle.com`) no debe
   tener registros A, AAAA ni CNAME (el Worker los crea). El registro de `www` se queda, con la nube naranja.
2. **Supabase → Authentication → URL Configuration**: *Site URL* `https://somosstyle.com`. En *Redirect URLs* agrega
   `https://somosstyle.com/**` y deja la del dominio viejo hasta terminar la mudanza.
3. **Cloudflare → Turnstile → el widget de Somos Style → Hostnames**: que estén `somosstyle.com` y `www.somosstyle.com`.
4. (Recomendado) **Cloudflare → somosstyle.com → Email → Email Routing**: actívalo y crea `citas@somosstyle.com`
   reenviando a tu correo. Cloudflare reemplaza el MX nulo por los suyos. No toques los registros de `send.` ni `resend._domainkey`.

### Fusionar

5. Fusionar el PR publica solo (Workers Builds). El deploy conecta `somosstyle.com` al Worker con su certificado.
   Desde ese momento los correos y WhatsApp mandan enlaces a `somosstyle.com` y salen de `citas@somosstyle.com`.
6. Comprobación: `https://somosstyle.com/api/salud` responde `ok` y `/reservar` abre.

### Redirecciones (Cloudflare → Rules → Redirect Rules)

7. En la zona **jep.digital**, regla "Somos Style al dominio nuevo":
   - Expresión: `(http.host eq "snoopstyle.jep.digital" and not starts_with(http.request.uri.path, "/api/"))`
   - Tipo dinámico: `concat("https://somosstyle.com", http.request.uri.path)`, código **301**, *Preserve query string* activado.
8. En la zona **somosstyle.com**, regla "www sin www":
   - Expresión: `(http.host eq "www.somosstyle.com")`
   - Tipo dinámico: `concat("https://somosstyle.com", http.request.uri.path)`, código **301**, *Preserve query string* activado.

### Equipo

9. Antes de cambiar de dominio, cada vendedor abre la app vieja con señal para que suban las **ventas pendientes**
   (se guardan en el teléfono por dominio y el dominio nuevo no las ve).
10. Todos entran de nuevo en `https://somosstyle.com/entrar` (la sesión no pasa de un dominio a otro) y, si tenían la app
    instalada, la instalan otra vez desde el dominio nuevo.

### Webhooks

- **Mercado Pago**: no hay que hacer nada; cada pago lleva su `notification_url` con `APP_URL`.
- **WhatsApp (Meta)**: en la app de Meta → WhatsApp → Configuración cambia la URL de devolución a
  `https://somosstyle.com/api/whatsapp/webhook` y la política de privacidad a `https://somosstyle.com/privacidad.html`.
  Mientras tanto la URL vieja sigue funcionando.

### Después

- Google Search Console: agregar `somosstyle.com` (verificación por DNS en Cloudflare) y enviar `https://somosstyle.com/sitemap.xml`.
- Perfil de Empresa de Google y redes: cambiar el enlace a `https://somosstyle.com/reservar`.
- El dominio viejo se puede dejar conectado indefinidamente: no cuesta nada y mantiene vivos los QR impresos.
