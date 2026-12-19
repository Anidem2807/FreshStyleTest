import { useState } from 'preact/hooks';
import { api, sesion } from '../api';
import { Icono } from '../components/Icono';
import { toast } from '../components/toast';
import type { PlanImportacion } from '../../shared/catalogoCsv';

const enteros = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });
const pl = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const ml = (n: number | null) => (n === null ? 'sin control' : `${enteros.format(n)} ml`);

/** Exportar el catálogo a CSV y volver a subirlo con vista previa antes de guardar. */
export function CatalogoArchivo({ onListo }: { onListo: () => void }) {
  const [bajando, setBajando] = useState(false);
  const [archivo, setArchivo] = useState<{ nombre: string; texto: string } | null>(null);
  const [plan, setPlan] = useState<PlanImportacion | null>(null);
  const [ocupado, setOcupado] = useState<'' | 'revisando' | 'aplicando'>('');

  async function exportar() {
    setBajando(true);
    try {
      const r = await fetch('/api/admin/perfumes/exportar', { headers: { Authorization: `Bearer ${sesion.value?.access_token ?? ''}` } });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || 'No se pudo exportar');
      const nombre = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'somosstyle-catalogo.csv';
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Catálogo descargado. Ábrelo en Google Sheets o Excel.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBajando(false);
    }
  }

  async function elegir(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (/\.(xlsx|xls|numbers|ods)$/i.test(f.name)) return toast('Guárdalo como CSV: en Sheets, Archivo → Descargar → CSV; en Excel, Guardar como → CSV UTF-8.');
    if (f.size > 1_000_000) return toast('El archivo es muy grande (máximo 1 MB)');
    const texto = await f.text();
    setArchivo({ nombre: f.name, texto });
    setPlan(null);
    setOcupado('revisando');
    try {
      const r = await api<{ plan: PlanImportacion }>('/api/admin/perfumes/importar', { method: 'POST', json: { csv: texto } });
      setPlan(r.plan);
    } catch (err) {
      toast((err as Error).message);
      setArchivo(null);
    } finally {
      setOcupado('');
    }
  }

  async function aplicar() {
    if (!archivo) return;
    setOcupado('aplicando');
    try {
      const r = await api<{ altas: number; cambios: number; conteos: number }>('/api/admin/perfumes/importar', { method: 'POST', json: { csv: archivo.texto, aplicar: true } });
      const partes = [r.altas && `${r.altas} nuevos`, r.cambios && `${r.cambios} actualizados`, r.conteos && `${r.conteos} existencias`].filter(Boolean);
      toast(`Catálogo importado: ${partes.join(', ') || 'sin cambios'}`);
      setArchivo(null);
      setPlan(null);
      onListo();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setOcupado('');
    }
  }

  const total = plan ? plan.altas.length + plan.cambios.length + plan.conteos.length : 0;

  return (
    <div class="form">
      <section class="card" style="display:grid;gap:8px">
        <b style="display:flex;gap:8px;align-items:center"><Icono n="descargar" /> Exportar</b>
        <small class="ayuda">Descarga todo el catálogo (números, nombres, precios por tamaño, en venta y existencia en ml) para revisarlo o editarlo en Google Sheets o Excel.</small>
        <button type="button" class="btn tonal tocable" disabled={bajando} onClick={exportar}>{bajando ? 'Preparando…' : 'Descargar catálogo (CSV)'}</button>
      </section>

      <section class="card" style="display:grid;gap:8px">
        <b style="display:flex;gap:8px;align-items:center"><Icono n="sync" /> Importar</b>
        <small class="ayuda">
          Sube el mismo archivo ya editado, guardado como CSV. Las celdas vacías no cambian nada y los perfumes que no vengan se quedan igual.
          Una fila sin ID ni número es un perfume nuevo. Si cambias “Existencia ml”, se guarda como conteo con su ajuste. Antes de guardar verás qué va a cambiar.
        </small>
        <input type="file" id="importar-csv" class="sr" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" onChange={elegir} />
        <label for="importar-csv" class={`btn ${plan ? 'tonal' : 'filled'} tocable`} aria-disabled={!!ocupado}>
          {ocupado === 'revisando' ? 'Revisando…' : archivo ? 'Elegir otro archivo' : 'Elegir archivo CSV'}
        </label>
      </section>

      {plan && archivo && (
        <section class="vista-importar" aria-live="polite">
          <b class="title-s">Vista previa de {archivo.nombre}</b>
          <div class="chips envolver">
            <span class="chip">{pl(plan.altas.length, 'nuevo', 'nuevos')}</span>
            <span class="chip">{plan.cambios.length} con cambios</span>
            <span class="chip">{pl(plan.conteos.length, 'existencia', 'existencias')}</span>
            <span class="chip">{plan.sinCambios} sin cambios</span>
            {plan.errores.length > 0 && <span class="chip alerta">{plan.errores.length} con error</span>}
          </div>

          {plan.errores.length > 0 && (
            <details open class="aviso error">
              <summary>Filas que no se van a importar</summary>
              <ul>{plan.errores.map((e, i) => <li key={i}>{e.fila ? `Fila ${e.fila}: ` : ''}{e.mensaje}</li>)}</ul>
            </details>
          )}
          {plan.altas.length > 0 && (
            <details open={plan.altas.length <= 10}>
              <summary>Perfumes nuevos ({plan.altas.length})</summary>
              <div class="lista">
                {plan.altas.map((a) => (
                  <div class="item" key={a.fila}>
                    <span class="txt"><b>{a.codigo ? `#${a.codigo} ` : ''}{a.nombre}</b><small>{a.campos.genero} · 35 ml ${a.precios[35]}{a.ml !== undefined ? ` · ${ml(a.ml)}` : ''}{a.campos.activo ? '' : ' · fuera de venta'}</small></span>
                  </div>
                ))}
              </div>
            </details>
          )}
          {plan.cambios.length > 0 && (
            <details open={plan.cambios.length <= 10}>
              <summary>Cambios ({plan.cambios.length})</summary>
              <div class="lista">
                {plan.cambios.map((x) => (
                  <div class="item" key={x.fila}>
                    <span class="txt"><b>#{x.codigo} {x.nombre}</b><small>{x.detalles.join(' · ')}</small></span>
                  </div>
                ))}
              </div>
            </details>
          )}
          {plan.conteos.length > 0 && (
            <details open={plan.conteos.length <= 10}>
              <summary>Existencias ({plan.conteos.length})</summary>
              <div class="lista">
                {plan.conteos.map((k) => {
                  const dif = k.contado - (k.esperado ?? 0);
                  return (
                    <div class="item" key={k.fila}>
                      <span class="txt"><b>#{k.codigo} {k.nombre}</b><small>Sistema: {ml(k.esperado)} → contado: {ml(k.contado)}</small></span>
                      <b class="num" style={dif < 0 ? 'color:var(--error)' : ''}>{k.esperado === null ? 'Inicio' : `${dif > 0 ? '+' : ''}${enteros.format(dif)} ml`}</b>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {total > 0 ? (
            <button type="button" class="btn filled grande ancho tocable" disabled={!!ocupado} onClick={aplicar}>
              {ocupado === 'aplicando' ? 'Guardando…' : `Aplicar ${total} ${total === 1 ? 'cambio' : 'cambios'}`}
            </button>
          ) : (
            <p class="vacio">No hay nada que cambiar con este archivo.</p>
          )}
        </section>
      )}
    </div>
  );
}
