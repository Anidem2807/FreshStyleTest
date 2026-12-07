import { useState } from 'preact/hooks';
import { TemaToggle } from '../components/Tema';
import { Compartir } from '../components/Compartir';
import { Icono } from '../components/Icono';
import { Adorno, Banda } from '../components/Marca';

// Portada pública: los dos negocios, a un toque.
export function Inicio() {
  const [qr, setQr] = useState(false);
  return (
    <main class="pantalla sin-nav">
      <div class="contenido entra" style="padding-top:calc(24px + var(--safe-t))">
        <header style="margin:8px 0 20px">
          <h1 class="sr">Somos Style</h1>
          <Banda v="somos"><p>Barbería RenewStyle · Perfumería FreshStyle</p></Banda>
        </header>
        <nav class="portada" aria-label="Elige">
          <a class="grande barberia tocable" href="/reservar">
            <span class="ico"><Icono n="tijeras" /></span>
            <span>
              <span class="nombre-marca">renew style</span>
              <b>Reserva tu cita</b>
              <small>Renew Style · Marina Mazatlán 892, Zapopan</small>
            </span>
          </a>
          <a class="grande perfumeria tocable" href="/catalogo">
            <span class="ico"><Icono n="frasco" /></span>
            <span>
              <span class="nombre-marca">fresh style</span>
              <b>Perfumes</b>
              <small>Más de 140 aromas en 16, 25, 35 y 60 ml</small>
            </span>
          </a>
        </nav>
        <Adorno />
        <p style="text-align:center;margin-top:16px">
          <a class="btn tocable" href="/entrar">Acceso del equipo</a>
        </p>
        <button type="button" class="banda-compartir tocable" style="margin-top:16px" onClick={() => setQr(true)}>
          <Icono n="qr" />
          <span><b>Comparte con un QR</b><small>Para que tus amigos reserven o vean los perfumes</small></span>
          <Icono n="siguiente" />
        </button>
        <div class="pie-tema"><TemaToggle conTexto /></div>
      </div>
      <Compartir abierta={qr} onCerrar={() => setQr(false)} elegir inicial="inicio" />
    </main>
  );
}
