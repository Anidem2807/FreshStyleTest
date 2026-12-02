import { Icono } from '../components/Icono';

// Portada pública: los dos negocios, a un toque.
export function Inicio() {
  return (
    <main class="pantalla sin-nav">
      <div class="contenido entra" style="padding-top:calc(24px + var(--safe-t))">
        <header style="text-align:center;margin:16px 0 28px">
          <img src="/brand-header.jpg" alt="" width="220" style="width:60%;max-width:220px;height:auto;border-radius:var(--shape-lg)" />
          <h1 class="marca display-s" style="margin:20px 0 4px;font-size:2rem">SNOOPSTYLE</h1>
          <p class="muted" style="margin:0">Barbería Renew Style · Perfumería FreshStyle</p>
        </header>
        <nav class="portada" aria-label="Elige">
          <a class="grande barberia tocable" href="/reservar">
            <span class="ico"><Icono n="tijeras" /></span>
            <span>
              <b>Reserva tu cita</b>
              <small>Renew Style · Marina Mazatlán 892, Zapopan</small>
            </span>
          </a>
          <a class="grande perfumeria tocable" href="/catalogo">
            <span class="ico"><Icono n="frasco" /></span>
            <span>
              <b>Perfumes FreshStyle</b>
              <small>Más de 140 aromas en 16, 25, 35 y 60 ml</small>
            </span>
          </a>
        </nav>
        <p style="text-align:center;margin-top:32px">
          <a class="btn tocable" href="/entrar">Acceso del equipo</a>
        </p>
      </div>
    </main>
  );
}
