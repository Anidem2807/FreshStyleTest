import { useEffect, useState } from 'preact/hooks';
import type { Aviso } from '../../shared/tipos';
import { api, yo } from '../api';
import { Cargando, Icono } from '../components/ui';

const ESTADO: Record<Aviso['estado'], string> = { enviado: 'Enviado', simulado: 'Simulado', fallido: 'Falló', sin_plan: 'No incluido en tu plan' };
const EVENTO: Record<string, string> = { nueva: 'Cita nueva', confirmada: 'Confirmación', cancelada: 'Cancelación', recordatorio: 'Recordatorio', resumen: 'Resumen' };

export function Avisos() {
  const [avisos, setAvisos] = useState<Aviso[] | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  useEffect(() => { api<Aviso[]>('/api/p/avisos').then(setAvisos); }, []);
  const neg = yo.value!.negocio;
  return (
    <div class="columna">
      <h1 tabIndex={-1} data-tour="avisos-titulo">Bandeja de avisos</h1>
      <p class="tenue" style={{ margin: 0 }}>
        {neg.demo ? 'En la demostración nada sale de verdad: aquí ves exactamente qué correo o WhatsApp le habría llegado a cada quien. Agenda una cita desde tu página pública y vuelve aquí.' : 'Todo lo que se mandó por correo o WhatsApp, a quién y si llegó.'}
      </p>
      {!avisos && <Cargando />}
      {avisos && !avisos.length && <div class="vacio">Aún no hay avisos. Aparecen cuando alguien agenda, confirma o cancela.</div>}
      <div class="lista rejilla-items">
        {avisos?.map((a) => (
          <button class="item tocable" style={{ display: 'grid', gap: 6 }} onClick={() => setAbierto(abierto === a.id ? null : a.id)} aria-expanded={abierto === a.id}>
            <span class="fila">
              <Icono n={a.canal === 'correo' ? 'mail' : 'chat'} />
              <b class="crece">{a.para === 'cliente' ? 'Cliente' : a.para} · {EVENTO[a.evento] ?? a.evento}</b>
              <span class={`etiqueta e-${a.estado}`}>{ESTADO[a.estado]}</span>
            </span>
            <small class="tenue">{a.destino ? `${a.destino} · ` : ''}{new Date(a.creado_en).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</small>
            {abierto === a.id ? <span class="aviso chico" style={{ whiteSpace: 'pre-line' }}>{a.asunto && <b>{a.asunto}{'\n\n'}</b>}{a.cuerpo}</span> : <small>{a.asunto}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}
