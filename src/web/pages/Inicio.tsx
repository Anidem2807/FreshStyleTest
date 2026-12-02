import { Icono } from '../components/Icono';

// Portada pública: los dos negocios, a un toque.
export function Inicio() {
  return (
    <main class="pagina entrar-anim">
      <header style="text-align:center;margin:24px 0 20px">
        <img src="/brand-header.jpg" alt="" style="max-width:220px;width:60%;border-radius:16px" />
        <h1 class="marca" style="font-size:28px;margin:16px 0 4px">SNOOPSTYLE</h1>
        <p class="sub">Barbería Renew Style · Perfumería FreshStyle</p>
      </header>
      <nav class="portada">
        <a class="grande barberia" href="/reservar">
          <Icono n="tijeras" />
          <span>
            <b>Reserva tu cita</b>
            <small>Renew Style · Marina Mazatlán 892, Zapopan</small>
          </span>
        </a>
        <a class="grande perfumeria" href="/catalogo">
          <Icono n="frasco" />
          <span>
            <b>Perfumes FreshStyle</b>
            <small>Más de 140 aromas en 16, 25, 35 y 60 ml</small>
          </span>
        </a>
      </nav>
      <p class="sub" style="text-align:center;margin-top:32px">
        <a href="/entrar">Acceso del equipo</a>
      </p>
    </main>
  );
}
