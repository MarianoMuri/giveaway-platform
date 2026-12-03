// Muestra un video: reproductor propio si es un archivo subido; si es un link (YouTube u otro), un enlace para verlo.
const isFile = (u) => /\/api\/media\//.test(u) || /\.(mp4|mov|webm)(\?|$)/i.test(u);

export default function PrizeVideo({ url, label = 'Ver el video' }) {
  if (!url) return null;
  if (isFile(url)) {
    return <video className="prize-video" src={url} controls preload="metadata" playsInline style={{ width: '100%', maxHeight: 360, borderRadius: 8, background: '#000' }} />;
  }
  return <a href={url} target="_blank" rel="noreferrer" className="small">{label} ▶</a>;
}
