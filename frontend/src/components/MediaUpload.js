import { useState } from 'react';
import { api } from '../api';

// Campo para foto o video: se sube el archivo desde la compu/celular (o se pega un link, p. ej. de YouTube).
// kind: 'image' | 'video'. Devuelve la URL por onChange.
export default function MediaUpload({ kind, label, value, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const isImage = kind === 'image';

  async function pick(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api('/admin/media', { method: 'POST', auth: true, body: fd });
      if (r.kind !== kind) setError(isImage ? 'Elegí una foto (JPG, PNG o WebP).' : 'Elegí un video (MP4, MOV o WebM).');
      else onChange(r.url);
    } catch (err) {
      setError(err.message && err.status ? err.message : 'No se pudo subir el archivo. Probá con uno más liviano.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="media-upload">
      <label>{label}
        <input
          type="file"
          accept={isImage ? 'image/jpeg,image/png,image/webp' : 'video/mp4,video/quicktime,video/webm'}
          onChange={pick}
          disabled={busy}
        />
      </label>
      <p className="small muted">
        {isImage ? 'JPG, PNG o WebP · hasta 8 MB.' : 'MP4, MOV o WebM · hasta 30 MB (cortito). Para videos largos pegá un link de YouTube abajo.'}
      </p>
      {busy && <p className="small muted" role="status">Subiendo…</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {value && isImage && <img src={value} alt="Vista previa" style={{ maxWidth: 220, borderRadius: 8, display: 'block', margin: '6px 0' }} />}
      {value && !isImage && /\/api\/media\//.test(value) && (
        <video src={value} controls preload="metadata" playsInline style={{ maxWidth: 260, borderRadius: 8, display: 'block', margin: '6px 0' }} />
      )}
      <label className="small">O pegá un link
        <input maxLength={500} placeholder="https://…" value={value || ''} onChange={(e) => onChange(e.target.value)} />
      </label>
      {value && <button type="button" className="btn btn-ghost" onClick={() => onChange('')}>Quitar</button>}
    </div>
  );
}
