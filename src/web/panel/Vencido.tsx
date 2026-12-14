import { PLANES } from '../../shared/planes';
import { api, esAdmin, yo } from '../api';
import { dinero } from '../formato';
import { avisar } from '../components/ui';
import { CONTACTO } from '../pages/Ayuda';

/** Prueba o cortesía terminada: nada se borra, pero hay que elegir plan y pagar para seguir. */
export function Vencido() {
  const n = yo.value!.negocio;
  const elegir = async (plan: string) => {
    try {
      const r = await api<typeof n>('/api/p/negocio', { method: 'PUT', json: { plan } });
      yo.value = { ...yo.value!, negocio: { ...n, ...r } };
      avisar('Plan elegido. Te contactamos para el pago.');
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  return (
    <div class="columna">
      <h1 tabIndex={-1}>{n.cortesia ? 'Terminó tu periodo de cortesía' : 'Terminó tu prueba gratis'}</h1>
      <p class="tenue">Tus citas, tu equipo y tus finanzas siguen guardados, y tu página de reservas sigue recibiendo citas. Para volver a usar el panel, elige un plan.</p>
      {!esAdmin() && <p class="aviso">Pídele a quien administra el negocio que active un plan.</p>}
      {esAdmin() && PLANES.map((p) => (
        <label class="opcion">
          <input type="radio" name="plan" checked={n.plan === p.id} onChange={() => elegir(p.id)} />
          <span class="crece"><b>{p.nombre}</b> · {dinero(p.precio)}/mes<br /><small class="tenue">{p.lema}</small></span>
        </label>
      ))}
      {esAdmin() && (
        <div class="tarjeta tonal columna">
          <b>Pagar</b>
          <p style={{ margin: 0 }}>El cobro con tarjeta llega pronto. Mientras, págalo por transferencia y lo activamos el mismo día.</p>
          {CONTACTO.whatsapp ? <a class="boton" href={`https://wa.me/52${CONTACTO.whatsapp}?text=${encodeURIComponent(`Hola, quiero pagar el plan de ${n.nombre} (${n.slug})`)}`}>Escribir por WhatsApp</a> : <a class="boton" href="/ayuda#contacto">Ver contacto</a>}
        </div>
      )}
    </div>
  );
}
