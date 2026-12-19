import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../../hooks';
import { api, dateShort, setToken } from '../../api';
import MpStatus from '../../components/MpStatus';
import MediaUpload from '../../components/MediaUpload';

const statusLabel = { draft: 'Borrador', active: 'A la venta', closed: 'Venta cerrada', drawn: 'Con ganador' };
const empty = { title: '', prize: '', description: '', imageUrl: '', videoUrl: '', chancesGoal: '', drawDate: '', salesCloseAt: '', youtubeUrl: '' };

export default function Dashboard() {
  const nav = useNavigate();
  const { data: raffles, reload } = useApi('/admin/raffles', { auth: true });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function create(e) {
    e.preventDefault();
    setError(null);
    try {
      const r = await api('/admin/raffles', {
        method: 'POST',
        auth: true,
        body: {
          ...form,
          chancesGoal: form.chancesGoal ? Number(form.chancesGoal) : null,
          drawDate: form.drawDate ? new Date(form.drawDate).toISOString() : null,
          salesCloseAt: form.salesCloseAt ? new Date(form.salesCloseAt).toISOString() : null,
        },
      });
      setForm(empty);
      setCreating(false);
      reload();
      nav(`/admin/sorteo/${r.id}`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="container">
      <div className="row between">
        <h1>Premios</h1>
        <div className="row">
          <Link to="/admin/en-vivo" target="_blank" rel="noopener" className="btn btn-ghost">Transmisión en vivo ↗</Link>
          <Link to="/admin/ganadores" className="btn btn-ghost">Ganadores</Link>
          <Link to="/admin/cursos" className="btn btn-ghost">Cursos</Link>
          <Link to="/admin/arrepentimientos" className="btn btn-ghost">Arrepentimientos</Link>
          <button className="btn" onClick={() => setCreating(!creating)}>{creating ? 'Cancelar' : '+ Nuevo premio'}</button>
          <button className="btn btn-ghost" onClick={() => { setToken(null); nav('/admin/login'); }}>Salir</button>
        </div>
      </div>

      <MpStatus />

      {creating && (
        <form className="card form-grid" onSubmit={create}>
          <label>Título<input required value={form.title} onChange={set('title')} placeholder="Una moto para vos" /></label>
          <label>Premio<input required value={form.prize} onChange={set('prize')} placeholder="Chevrolet Onix 0km" /></label>
          <label>Meta de chances (opcional, para la barra de progreso)<input type="number" min="1" value={form.chancesGoal} onChange={set('chancesGoal')} placeholder="10000" /></label>
          <label>Fecha y hora de la transmisión<input type="datetime-local" value={form.drawDate} onChange={set('drawDate')} /></label>
          <label>Cierre de venta (opcional)<input type="datetime-local" value={form.salesCloseAt} onChange={set('salesCloseAt')} /></label>
          <MediaUpload kind="image" label="Foto del premio" value={form.imageUrl} onChange={(v) => setForm((f) => ({ ...f, imageUrl: v }))} />
          <MediaUpload kind="video" label="Video del premio (opcional)" value={form.videoUrl} onChange={(v) => setForm((f) => ({ ...f, videoUrl: v }))} />
          <label>Link del vivo de YouTube<input value={form.youtubeUrl} onChange={set('youtubeUrl')} /></label>
          <label className="full">Descripción<textarea rows="2" value={form.description} onChange={set('description')} /></label>
          <p className="small muted full">El premio se crea como borrador con los packs sugeridos. Los editás y lo publicás desde su página. Usa las bases y condiciones generales del sitio.</p>
          {error && <p className="alert full">{error}</p>}
          <button className="btn full">Crear premio</button>
        </form>
      )}

      <div className="table-wrap">
        <table>
          <thead><tr><th>Nombre</th><th>Premio</th><th>Fecha</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {(raffles || []).map((r) => (
              <tr key={r.id}>
                <td>{r.title}</td>
                <td>{r.prize}</td>
                <td className="nowrap">{dateShort(r.drawDate)}</td>
                <td><span className={`status s-${r.status}`}>{statusLabel[r.status]}</span></td>
                <td><Link to={`/admin/sorteo/${r.id}`}>Administrar →</Link></td>
              </tr>
            ))}
            {raffles && raffles.length === 0 && <tr><td colSpan="5" className="muted">Todavía no hay premios.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
