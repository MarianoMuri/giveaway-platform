import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../../hooks';
import { api, dateShort } from '../../api';
import MediaUpload from '../../components/MediaUpload';

const empty = { prize: '', title: '', winnerName: '', winnerNumber: '', wonAt: '', imageUrl: '', videoUrl: '', published: true };

export default function Winners() {
  const { data: list, reload } = useApi('/admin/winners', { auth: true });
  const [editing, setEditing] = useState(null); // null = cerrado · 'new' · id
  const [form, setForm] = useState(empty);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  function open(w) {
    setError(null);
    if (!w) { setForm(empty); setEditing('new'); return; }
    setForm({
      prize: w.prize || '', title: w.title || '', winnerName: w.winnerName || '', winnerNumber: w.winnerNumber || '',
      wonAt: w.wonAt ? String(w.wonAt).slice(0, 10) : '', imageUrl: w.imageUrl || '', videoUrl: w.videoUrl || '', published: w.published,
    });
    setEditing(w.id);
  }

  async function save(e) {
    e.preventDefault();
    setError(null);
    if (!form.prize.trim()) { setError('Poné qué se sorteó (el premio).'); return; }
    setBusy(true);
    try {
      const body = { ...form, wonAt: form.wonAt ? new Date(`${form.wonAt}T12:00:00`).toISOString() : null };
      if (editing === 'new') await api('/admin/winners', { method: 'POST', auth: true, body });
      else await api(`/admin/winners/${editing}`, { method: 'PATCH', auth: true, body });
      setEditing(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(w) {
    try { await api(`/admin/winners/${w.id}`, { method: 'PATCH', auth: true, body: { published: !w.published } }); reload(); } catch (err) { setError(err.message); }
  }

  async function remove(w) {
    if (!window.confirm(`¿Borrar "${w.prize}" de los ganadores? No se puede deshacer.`)) return;
    try { await api(`/admin/winners/${w.id}`, { method: 'DELETE', auth: true }); reload(); } catch (err) { setError(err.message); }
  }

  return (
    <div className="container">
      <p><Link to="/admin">← Volver</Link></p>
      <h1>Ganadores anteriores</h1>
      <p className="muted">Lo que cargues acá se ve en la página de inicio, en “Ganadores anteriores”.</p>
      {error && !editing && <p className="alert" role="alert">{error}</p>}

      {editing ? (
        <form className="card row" onSubmit={save}>
          <h3>{editing === 'new' ? 'Nuevo ganador' : 'Editar ganador'}</h3>
          <label>Premio *<input maxLength={200} value={form.prize} onChange={set('prize')} placeholder="Ej: Moto KTM 390" /></label>
          <label>Nombre del sorteo<input maxLength={200} value={form.title} onChange={set('title')} /></label>
          <label>Nombre del ganador<input maxLength={120} value={form.winnerName} onChange={set('winnerName')} /></label>
          <label>Número ganador<input maxLength={20} value={form.winnerNumber} onChange={set('winnerNumber')} /></label>
          <label>Fecha<input type="date" value={form.wonAt} onChange={set('wonAt')} /></label>
          <MediaUpload kind="image" label="Foto (entrega del premio, ganador…)" value={form.imageUrl} onChange={(v) => setForm((f) => ({ ...f, imageUrl: v }))} />
          <MediaUpload kind="video" label="Video (opcional)" value={form.videoUrl} onChange={(v) => setForm((f) => ({ ...f, videoUrl: v }))} />
          <label><input type="checkbox" checked={form.published} onChange={set('published')} /> Mostrar en la página</label>
          {error && <p className="alert" role="alert">{error}</p>}
          <div>
            <button className="btn" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>{' '}
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>Cancelar</button>
          </div>
        </form>
      ) : (
        <p><button className="btn" onClick={() => open(null)}>+ Agregar ganador</button></p>
      )}

      <div className="card" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Premio</th><th>Ganador</th><th>Fecha</th><th>Se ve</th><th /></tr></thead>
          <tbody>
            {(list || []).map((w) => (
              <tr key={w.id}>
                <td>{w.prize}</td>
                <td>{w.winnerName || '-'}</td>
                <td>{w.wonAt ? dateShort(w.wonAt) : '-'}</td>
                <td>{w.published ? 'Sí' : 'Oculto'}</td>
                <td>
                  <button className="btn btn-ghost" onClick={() => open(w)}>Editar</button>{' '}
                  <button className="btn btn-ghost" onClick={() => toggle(w)}>{w.published ? 'Ocultar' : 'Mostrar'}</button>{' '}
                  <button className="btn btn-ghost" onClick={() => remove(w)}>Borrar</button>
                </td>
              </tr>
            ))}
            {list && list.length === 0 && <tr><td colSpan={5} className="muted">Todavía no cargaste ganadores.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
