import { useState } from 'react';
import { useApi } from '../hooks';
import { api } from '../api';

// Provincias donde el sorteo NO se ofrece. Tildadas = bloqueadas. Se guarda con el botón.
export default function ProvincesEditor({ raffle, onSaved }) {
  const { data: provinces } = useApi('/provinces');
  const saved = raffle.excludedProvinces || [];
  const [sel, setSel] = useState(null); // null = sin tocar (se muestra lo guardado)
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const current = sel ?? saved;
  const dirty = sel !== null && [...sel].sort().join() !== [...saved].sort().join();

  const toggle = (code) => setSel(current.includes(code) ? current.filter((c) => c !== code) : [...current, code]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      await api(`/admin/raffles/${raffle.id}`, { method: 'PATCH', auth: true, body: { excludedProvinces: current } });
      setSel(null);
      setResult({ type: 'ok', text: '✓ Guardado' });
      if (onSaved) onSaved();
    } catch (err) {
      setResult({ type: 'alert', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3>Provincias donde NO se ofrece el sorteo</h3>
      <p className="small muted">Tildá las provincias que querés bloquear. Las que queden sin tildar pueden participar. Vale para compras y participación gratis.</p>
      <form onSubmit={save}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '.35rem .75rem', margin: '.75rem 0' }}>
          {(provinces || []).map((p) => (
            <label key={p.code} style={{ display: 'flex', alignItems: 'center', gap: '.45rem', margin: 0 }}>
              <input type="checkbox" checked={current.includes(p.code)} onChange={() => toggle(p.code)} style={{ width: 'auto' }} />
              {p.name}
            </label>
          ))}
        </div>
        <p className="small muted">Bloqueadas: {current.length}</p>
        <button className="btn btn-ghost" disabled={busy || !dirty}>{busy ? 'Guardando…' : 'Guardar provincias'}</button>{' '}
        {result && <span className={result.type} role="status">{result.text}</span>}
      </form>
    </section>
  );
}
