import { useState } from 'react';
import { useApi } from '../hooks';
import { api } from '../api';
import { missingBeforeOpening } from '../legal';

// Requisitos legales del sorteo: provincias donde no se ofrece y, solo si hace falta, un texto de bases propio.
// Por defecto el sorteo usa las bases y condiciones generales del sitio (las aprueba el abogado del cliente).
export default function LegalPanel({ raffle, run }) {
  const { data: provinces } = useApi('/provinces');
  const [terms, setTerms] = useState(raffle.terms || '');
  const [excluded, setExcluded] = useState(raffle.excludedProvinces || []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // aviso junto al botón: el general sale arriba de la página, fuera de la vista
  const missing = missingBeforeOpening({ terms });

  const toggle = (code) => setExcluded((list) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const ok = await run(
      () => api(`/admin/raffles/${raffle.id}`, { method: 'PATCH', auth: true, body: { terms, excludedProvinces: excluded } }),
      'Requisitos legales guardados'
    );
    setResult(ok ? { type: 'ok', text: '✓ Guardado' } : { type: 'alert', text: 'No se pudo guardar. Mirá el aviso al principio de la página.' });
    setBusy(false);
  };

  return (
    <details className="card legal" open={raffle.status === 'draft' || missingBeforeOpening(raffle).length > 0}>
      <summary><strong>Requisitos legales y provincias</strong>{missing.length > 0 && <span className="alert small"> · Falta cargar {missing.join(' y ')}</span>}</summary>
      <form onSubmit={save} className="mt-sm">
        <label>Bases y condiciones propias de este premio (opcional)
          <textarea rows="6" value={terms} onChange={(e) => setTerms(e.target.value)} />
        </label>
        <p className="small muted">
          Dejalo vacío para usar las bases y condiciones generales del sitio. Si escribís algo acá, este premio muestra ese texto en lugar del general.
        </p>

        <h3>No ofrecer el premio en</h3>
        <p className="small muted">
          Mendoza, Neuquén, Río Negro, Salta, Tierra del Fuego y Jujuy tienen reglas propias para promociones con premios (autorización previa, tasas o escribano).
          Formosa suele excluirse por práctica de mercado. Dejalas tildadas hasta que el abogado resuelva el trámite de cada una.
        </p>
        <div className="province-grid">
          {(provinces || []).map((p) => (
            <label key={p.code} className="check">
              <input type="checkbox" checked={excluded.includes(p.code)} onChange={() => toggle(p.code)} />
              <span className="small">{p.name}</span>
            </label>
          ))}
        </div>
        <div className="row mt" style={{ gap: '1rem', alignItems: 'center' }}>
          <button className="btn" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
          {result && <span className={result.type} role="status">{result.text}</span>}
        </div>
      </form>
    </details>
  );
}
