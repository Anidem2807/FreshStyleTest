import { afterEach, describe, expect, it, vi } from 'vitest';
import { tocanTareas } from '../../src/worker/index';
import { avisarEspera, horaDeAvisar } from '../../src/worker/routes/espera';
import { respuestasDe, waEspera } from '../../src/worker/lib/whatsapp';

// Lista de espera por turnos: el horario liberado se ofrece a una persona a la vez.
const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_URL: 'https://somosstyle.com',
  ZONA_HORARIA: 'America/Mexico_City', WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_ID: '123',
} as any;
const TOKEN = '0b9f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const SNOOP = { id: '11111111-0000-4000-8000-000000000001', nombre: 'Snoop', rol: 'barbero', permisos: [], sucursal_id: null };
const AHORA = new Date('2027-01-11T15:00:00Z'); // lunes 9:00 en México
const persona = (n: number, ofertas: { inicio: string; estado: string }[] = []) => ({
  id: `lista-${n}`, token: `t${n}`, dia: '2027-01-11', barbero_id: null, servicios: { nombre: 'Corte', duracion_min: 45, barberos: null },
  clientes: { nombre: `Persona ${n}`, telefono: `331234567${n}`, email: null, sin_whatsapp: false }, espera_ofertas: ofertas,
});

/** Abre de 11:00 a 11:45: solo cabe una cita. */
function simular(fila: ReturnType<typeof persona>[], falla?: string) {
  const ofertas: any[] = [];
  const wa: any[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const metodo = init?.method ?? 'GET';
    if (url.host === 'graph.facebook.com') { wa.push(JSON.parse(String(init!.body))); return Response.json({}); }
    const tabla = url.pathname.replace('/rest/v1/', '');
    if (tabla === 'espera_ofertas' && metodo === 'POST') {
      if (falla) return Response.json({ code: falla, message: 'choque' }, { status: 409 });
      ofertas.push(JSON.parse(String(init!.body)));
      return Response.json({ id: 'o1', token: TOKEN });
    }
    if (metodo !== 'GET') return new Response(null, { status: 204 });
    if (tabla === 'lista_espera') return Response.json(fila);
    if (tabla === 'perfiles') return Response.json([SNOOP]);
    if (tabla === 'horario_semanal') return Response.json([{ dia: 1, abre: '11:00:00', cierra: '11:45:00', turnos: null }]);
    return Response.json(url.searchParams.get('clave') ? null : []);
  });
  return { ofertas, wa };
}
afterEach(() => vi.unstubAllGlobals());

describe('Lista de espera por turnos', () => {
  it('un solo horario: solo le avisa a la primera persona y se lo guarda 15 minutos', async () => {
    const { ofertas, wa } = simular([persona(1), persona(2)]);
    expect(await avisarEspera(env, undefined, AHORA)).toBe(1);
    expect(ofertas).toEqual([{ lista_id: 'lista-1', barbero_id: SNOOP.id, inicio: '2027-01-11T17:00:00.000Z', fin: '2027-01-11T17:45:00.000Z', vence: '2027-01-11T15:15:00.000Z' }]);
    expect(wa.map((m) => m.to.slice(-10))).toEqual(['3312345671']);
  });
  it('no le repite el mismo horario a quien ya lo dejó pasar: le toca a la siguiente', async () => {
    const { ofertas } = simular([persona(1, [{ inicio: '2027-01-11T17:00:00+00:00', estado: 'rechazada' }]), persona(2)]);
    await avisarEspera(env, undefined, AHORA);
    expect(ofertas.map((o) => o.lista_id)).toEqual(['lista-2']);
  });
  it('si otro proceso ya apartó el horario, no avisa', async () => {
    const { wa } = simular([persona(1)], '23P01');
    expect(await avisarEspera(env, undefined, AHORA)).toBe(0);
    expect(wa).toEqual([]);
  });
  it('de noche no avisa', async () => {
    const { ofertas } = simular([persona(1)]);
    expect(await avisarEspera(env, undefined, new Date('2027-01-11T09:00:00Z'))).toBe(0);
    expect(ofertas).toEqual([]);
    expect(horaDeAvisar(env.ZONA_HORARIA, new Date('2027-01-11T14:00:00Z'))).toBe(true);
    expect(horaDeAvisar(env.ZONA_HORARIA, new Date('2027-01-12T03:00:00Z'))).toBe(false);
  });
  it('la plantilla lleva la hora límite y los botones el token del turno; el webhook los entiende', async () => {
    const { wa } = simular([]);
    await waEspera(env, '3312345678', { nombre: 'Ana López', servicio: 'Corte', inicio: '2027-01-11T17:00:00Z', vence: '2027-01-11T15:15:00Z', oferta: TOKEN });
    const [cuerpo, si, no] = wa[0].template.components;
    expect(wa[0].template.name).toBe('lista_espera_turno');
    expect(cuerpo.parameters.map((p: any) => p.text)).toHaveLength(5);
    expect(cuerpo.parameters[4].text).toMatch(/^9:15.*de hoy$/);
    const toques = [si, no].map((b) => ({ from: '5213312345678', type: 'button', button: { payload: b.parameters[0].payload } }));
    expect(respuestasDe({ entry: [{ changes: [{ value: { messages: toques } }] }] }).map((r) => [r.accion, r.token])).toEqual([['tomar', TOKEN], ['pasar', TOKEN]]);
  });
  it('recordatorios cada 15 minutos; los demás minutos son de la lista de espera', () => {
    expect([0, 1, 14, 15, 30, 44, 45].map((m) => tocanTareas(Date.UTC(2027, 0, 11, 15, m)))).toEqual([true, false, false, true, true, false, true]);
  });
});
