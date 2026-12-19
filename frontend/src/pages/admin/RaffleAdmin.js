import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ProfileFields from '../../components/ProfileFields';
import ProvinceSelect from '../../components/ProvinceSelect';
import { useApi } from '../../hooks';
import { api, money, DEMO, numbersLabel, dateTime } from '../../api';
import PackEditor from '../../components/PackEditor';
import PromoEditor from '../../components/PromoEditor';
import SalesProgress from '../../components/SalesProgress';
import SearchPanel from '../../components/SearchPanel';
import ActivityLog from '../../components/ActivityLog';
import MediaUpload from '../../components/MediaUpload';
import ProvincesEditor from '../../components/ProvincesEditor';
import LegalPanel from '../../components/LegalPanel';
import { missingBeforeOpening } from '../../legal';

const emailLabel = { none: 'Sin email', pending: 'Pendiente', sent: 'Enviado', failed: 'Falló' };

const freeLabel = { unconfirmed: 'Sin confirmar', confirmed: 'Confirmada', void: 'Anulada' };

const orderLabel = {
  pending: 'Pendiente', approved: 'Pagada', manual: 'Manual',
  rejected: 'Rechazada', needs_review: 'Revisar',
  refunded: 'Reintegrada', charged_back: 'Contracargo',
};

// Buscador de compras: sin mayúsculas ni acentos, y los números solo con sus dígitos
const plain = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const digits = (v) => String(v ?? '').replace(/\D/g, '');

function matchesOrder(o, q) {
  const words = plain(q).trim().split(/\s+/).filter((w) => /[a-z0-9@]/.test(w)); // "$" suelto u otros signos no cuentan
  if (!words.length) return true;
  const text = plain([
    o.buyerName, o.buyerEmail, o.buyerDni, o.buyerPhone, o.courseTitle, o.mpPaymentId, o.promoName, o.promoCode,
    o.locality, orderLabel[o.status], o.chances && `${o.chances} chances`,
  ].join(' '));
  const nums = [o.buyerDni, o.buyerPhone, Math.round(Number(o.amount)), o.mpAmount && Math.round(Number(o.mpAmount)), o.chances].map(digits);
  // Cada palabra tiene que aparecer en algún dato (así "gonzalez 35000" encuentra esa compra)
  return words.every((w) => {
    if (text.includes(w)) return true;
    const d = digits(w);
    if (!d || d.length !== w.replace(/[.\s$,-]/g, '').length) return false; // solo números (acepta "$ 35.000")
    if (nums.some((n) => n && n.includes(d))) return true;
    // Un número del sorteo: busca a quién le tocó
    const n = Number(d);
    return o.firstNumber != null && n >= o.firstNumber && n <= o.lastNumber;
  });
}

// Orden de los filtros rápidos (solo se muestran los estados que tienen compras)
const orderFilterKeys = ['approved', 'pending', 'needs_review', 'manual', 'rejected', 'refunded', 'charged_back'];

const eventLabel = { ...orderLabel, approved: 'Pago acreditado', manual: 'Venta manual' };

// Estado del pago según Mercado Pago
const mpStatusLabel = {
  approved: 'Acreditado', pending: 'Sin pagar', in_process: 'En proceso', rejected: 'Rechazado',
  cancelled: 'Cancelado', refunded: 'Reintegrado', charged_back: 'Contracargo',
};

// <input type="datetime-local"> trabaja en hora local, sin zona: se convierte desde/hacia ISO
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function RaffleAdmin() {
  const { id } = useParams();
  const { data: raffles, reload: reloadRaffles } = useApi('/admin/raffles', { auth: true });
  const [segBy, setSegBy] = useState('province');
  const { data: seg } = useApi(`/admin/raffles/${id}/segments?by=${segBy}`, { auth: true, interval: 60000 });
  const { data: stats, reload: reloadStats } = useApi(`/admin/raffles/${id}/stats`, { auth: true, interval: 20000 });
  // Se traen todas las compras y el filtro por estado y el buscador se aplican acá, al instante
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const { data: allOrders, reload: reloadOrders } = useApi(`/admin/orders?raffleId=${id}`, { auth: true });
  const emptyManual = { chances: '', courseId: '', amount: '', name: '', phone: '', dni: '', email: '', province: '', locality: '' };
  const [manual, setManual] = useState(emptyManual);
  const { data: courses } = useApi('/admin/courses', { auth: true });
  const { data: freeList, reload: reloadFree } = useApi(`/admin/raffles/${id}/free-entries`, { auth: true });
  const [history, setHistory] = useState({}); // historial de estados por compra (se carga al abrirlo)
  const [closeAt, setCloseAt] = useState(null); // null = sin tocar (se muestra el valor guardado)
  const [drawAt, setDrawAt] = useState(null); // idem para la fecha de la transmisión
  const [drawBusy, setDrawBusy] = useState(false);
  const [nameForm, setNameForm] = useState(null); // { title, prize, imageUrl } mientras se edita; null = sin cambios
  const [nameBusy, setNameBusy] = useState(false);
  const [nameResult, setNameResult] = useState(null);
  const [drawResult, setDrawResult] = useState(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [closeResult, setCloseResult] = useState(null);
  const [readiness, setReadiness] = useState(null);
  const [checking, setChecking] = useState(false);
  const [winnerInput, setWinnerInput] = useState('');
  const [redoReason, setRedoReason] = useState('');
  const [winner, setWinner] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [csvText, setCsvText] = useState(null);
  const [msg, setMsg] = useState(null);

  const raffle = (raffles || []).find((r) => String(r.id) === id);
  if (!raffle) return <div className="container"><p className="muted">Cargando…</p></div>;

  const refresh = () => { reloadRaffles(); reloadStats(); reloadOrders(); reloadFree(); };

  const countByStatus = (allOrders || []).reduce((acc, o) => ({ ...acc, [o.status]: (acc[o.status] || 0) + 1 }), {});
  const orders = (allOrders || []).filter((o) => (!filter || o.status === filter) && matchesOrder(o, query));
  const run = async (fn, ok) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ type: 'ok', text: ok });
      refresh();
      return true;
    } catch (e) {
      setMsg({ type: 'alert', text: e.message });
      return false;
    }
  };

  const toggleFree = () =>
    run(() => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { freeEntryEnabled: !raffle.freeEntryEnabled } }),
      raffle.freeEntryEnabled ? 'Participación gratuita desactivada' : 'Participación gratuita activada');
  const toggleFlag = (key, on, off) =>
    run(() => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { [key]: !raffle[key] } }), raffle[key] ? off : on);
  const voidFree = (f) => {
    if (!window.confirm(`¿Anular la participación de ${f.name} (DNI ${f.dni})? Su número no se vuelve a usar.`)) return;
    run(() => api(`/admin/free-entries/${f.id}/void`, { method: 'POST', auth: true }), 'Participación anulada');
  };

  const setM = (k) => (e) => setManual({ ...manual, [k]: e.target.value });

  const toggleHistory = async (o) => {
    if (history[o.id]) return setHistory(({ [o.id]: _, ...rest }) => rest);
    try {
      setHistory((h) => ({ ...h, [o.id]: { loading: true } }));
      const data = await api(`/admin/orders/${o.id}/history`, { auth: true });
      setHistory((h) => ({ ...h, [o.id]: data }));
    } catch (e) {
      setHistory(({ [o.id]: _, ...rest }) => rest);
      setMsg({ type: 'error', text: e.message });
    }
  };

  // Reenvía el email de confirmación; permite corregir la dirección
  const resendEmail = (o) => {
    const email = window.prompt('Reenviar el email de confirmación a:', o.buyerEmail === '-' ? '' : o.buyerEmail);
    if (email === null) return;
    run(() => api(`/admin/orders/${o.id}/resend-email`, { method: 'POST', auth: true, body: { email } }), `Email reenviado a ${email}`);
  };

  // Consulta a Mercado Pago cuánto se cobró y en qué estado está el pago (sin entrar a la cuenta)
  const checkMp = (o) => {
    setMsg(null);
    api(`/admin/orders/${o.id}/check-mp`, { method: 'POST', auth: true })
      .then((r) => {
        let text;
        if (!r.found) text = `${o.buyerName}: Mercado Pago no tiene ningún pago para esta compra (no llegó a pagar).`;
        else if (r.approved) text = `${o.buyerName}: pago acreditado por ${money(r.payment.amount)}. Se asignaron los números y se envía el email.`;
        else if (r.payment.status !== 'approved') text = `${o.buyerName}: Mercado Pago informa ${mpStatusLabel[r.payment.status] || r.payment.status}. No se cobró nada (monto de la compra: ${money(r.payment.amount)}).`;
        else text = `${o.buyerName}: Mercado Pago informa ${mpStatusLabel[r.payment.status] || r.payment.status}, cobrado ${money(r.payment.amount)}${r.payment.paidAmount && Math.abs(r.payment.paidAmount - r.payment.amount) > 0.01 ? ` (el comprador pagó ${money(r.payment.paidAmount)})` : ''}.`;
        setMsg({ type: 'ok', text });
        refresh();
      })
      .catch((e) => setMsg({ type: 'alert', text: e.message }));
  };

  // Aprobar a mano una compra en "Revisar" (el backend solo lo permite si el pago está acreditado)
  const approveReview = (o) => {
    if (!window.confirm(`¿Aprobar la compra de ${o.buyerName} por ${money(o.amount)}? Se le asignan ${o.chances} números y se le envía el email.`)) return;
    run(() => api(`/admin/orders/${o.id}/approve-review`, { method: 'POST', auth: true }), `Compra de ${o.buyerName} aprobada`);
  };

  // Vuelve a poner en cola todos los emails fallidos; se envían de a poco, al ritmo que acepta el proveedor
  const retryFailedEmails = () =>
    run(() => api(`/admin/raffles/${id}/emails/retry-failed`, { method: 'POST', auth: true }), 'Los emails fallidos volvieron a la cola de envío');

  const setStatus = (status) =>
    run(() => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { status } }), status === 'closed' ? 'Venta deshabilitada' : 'Estado actualizado');

  // Sin las bases cargadas no se puede abrir la venta (el backend lo valida igual)
  const legalMissing = missingBeforeOpening(raffle);

  // La fecha de cierre ya pasó: para volver a vender hay que quitarla (o poner una nueva)
  const saleClosedByDate = raffle.status === 'active' && raffle.salesCloseAt && new Date(raffle.salesCloseAt) <= new Date();
  const enableSales = () => {
    if (saleClosedByDate && !window.confirm(`La fecha de cierre (${dateTime(raffle.salesCloseAt)}) ya pasó. Para habilitar la venta se va a quitar esa fecha. Podés poner una nueva después. ¿Continuar?`)) return;
    return run(
      () => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { status: 'active', ...(saleClosedByDate ? { salesCloseAt: null } : {}) } }),
      'Venta habilitada'
    );
  };

  const saveCloseAt = async (e) => {
    e.preventDefault();
    const value = closeAt === null ? toLocalInput(raffle.salesCloseAt) : closeAt;
    setCloseBusy(true);
    setCloseResult(null);
    const ok = await run(
      () => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { salesCloseAt: value ? new Date(value).toISOString() : null } }),
      value ? 'Fecha de cierre guardada' : 'Se quitó la fecha de cierre'
    );
    if (ok) setCloseAt(null);
    setCloseResult(ok
      ? { type: 'ok', text: value ? '✓ Guardado' : '✓ Fecha quitada' }
      : { type: 'alert', text: 'No se pudo guardar. Mirá el aviso al principio de la página.' });
    setCloseBusy(false);
  };

  const saveName = async (e) => {
    e.preventDefault();
    const title = (nameForm?.title ?? raffle.title).trim();
    const prize = (nameForm?.prize ?? raffle.prize).trim();
    const description = (nameForm?.description ?? raffle.description ?? '').trim();
    const imageUrl = (nameForm?.imageUrl ?? raffle.imageUrl ?? '').trim();
    const videoUrl = (nameForm?.videoUrl ?? raffle.videoUrl ?? '').trim();
    if (!title || !prize) { setNameResult({ type: 'alert', text: 'El nombre y el premio no pueden quedar vacíos.' }); return; }
    setNameBusy(true);
    setNameResult(null);
    const ok = await run(
      () => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { title, prize, description, imageUrl, videoUrl } }),
      'Nombre, premio, descripción, foto y video guardados'
    );
    if (ok) setNameForm(null);
    setNameResult(ok ? { type: 'ok', text: '✓ Guardado' } : { type: 'alert', text: 'No se pudo guardar. Mirá el aviso al principio de la página.' });
    setNameBusy(false);
  };

  const saveDrawAt = async (e) => {
    e.preventDefault();
    const value = drawAt === null ? toLocalInput(raffle.drawDate) : drawAt;
    if (!value) { setDrawResult({ type: 'alert', text: 'Poné una fecha y hora para la transmisión.' }); return; }
    setDrawBusy(true);
    setDrawResult(null);
    const ok = await run(
      () => api(`/admin/raffles/${id}`, { method: 'PATCH', auth: true, body: { drawDate: new Date(value).toISOString() } }),
      'Fecha de la transmisión guardada'
    );
    if (ok) setDrawAt(null);
    setDrawResult(ok ? { type: 'ok', text: '✓ Guardado' } : { type: 'alert', text: 'No se pudo guardar. Mirá el aviso al principio de la página.' });
    setDrawBusy(false);
  };

  // Le pregunta a Mercado Pago por las compras sin pago registrado y carga las que faltaban
  const consult = async () => {
    setChecking(true);
    setMsg(null);
    try {
      setReadiness(await api(`/admin/raffles/${id}/readiness`, { method: 'POST', auth: true }));
      refresh();
    } catch (err) {
      setMsg({ type: 'alert', text: err.message });
    } finally {
      setChecking(false);
    }
  };

  const sellManual = (e) => {
    e.preventDefault();
    let order;
    run(
      async () => {
        order = await api('/admin/orders/manual', {
          method: 'POST',
          auth: true,
          body: {
            raffleId: raffle.id,
            chances: Number(manual.chances),
            courseId: Number(manual.courseId),
            amount: Number(manual.amount),
            buyer: { name: manual.name, phone: manual.phone, dni: manual.dni, email: manual.email, province: manual.province, locality: manual.locality },
          },
        });
      },
      'Venta registrada'
    ).then((ok) => {
      if (!ok) return;
      setMsg({ type: 'ok', text: `Venta registrada: números ${numbersLabel(order)}` });
      setManual(emptyManual);
    });
  };

  const drawWinner = async (e) => {
    e.preventDefault();
    if (!confirming) return setConfirming(true);
    setConfirming(false);
    try {
      setWinner(await api(`/admin/raffles/${id}/winner`, { method: 'POST', auth: true, body: { number: Number(winnerInput), ...(raffle.status === 'drawn' ? { reason: redoReason } : {}) } }));
      refresh();
    } catch (err) {
      setMsg({ type: 'alert', text: err.message });
    }
  };

  const exportCsv = async () => {
    const res = await api(`/admin/raffles/${id}/export.csv`, { auth: true, raw: true });
    if (DEMO) return setCsvText(await res.text()); // el visor de la demo no permite descargas
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `compradores-premio-${id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };


  return (
    <div className="container">
      <Link to="/admin" className="small">← Todos los premios</Link>
      <div className="row between mt-sm">
        <div>
          <h1>{raffle.title}</h1>
          <p className="muted">{raffle.prize}</p>
        </div>
        <div className="row">
          {raffle.status === 'draft' && <button className="btn" disabled={legalMissing.length > 0} title={legalMissing.length ? `Falta cargar ${legalMissing.join(' y ')}` : undefined} onClick={() => setStatus('active')}>Publicar y abrir venta</button>}
          {raffle.status === 'active' && !saleClosedByDate && <button className="btn btn-ghost" onClick={() => setStatus('closed')}>Deshabilitar venta</button>}
          {(raffle.status === 'closed' || saleClosedByDate) && <button className="btn btn-ghost" disabled={legalMissing.length > 0} title={legalMissing.length ? `Falta cargar ${legalMissing.join(' y ')}` : undefined} onClick={enableSales}>Habilitar venta</button>}
          <button className="btn btn-ghost" onClick={toggleFree}>{raffle.freeEntryEnabled ? 'Desactivar participación gratuita' : 'Activar participación gratuita'}</button>
          {raffle.status !== 'draft' && <Link className="btn btn-ghost" to={`/premio/${id}`} target="_blank">Ver página</Link>}
        </div>
      </div>

      {raffle.status !== 'draft' && raffle.status !== 'drawn' && (
        <p className={`small ${saleClosedByDate || raffle.status === 'closed' ? 'muted' : 'ok'}`}>
          Venta: <strong>{raffle.status === 'active' && !saleClosedByDate ? 'habilitada' : 'deshabilitada'}</strong>
          {saleClosedByDate ? ` (cerró el ${dateTime(raffle.salesCloseAt)})` : ''}
        </p>
      )}

      {msg && <p className={msg.type}>{msg.text}</p>}

      {raffle.status !== 'drawn' && <LegalPanel raffle={raffle} run={run} />}

      <div className="stats">
        <div className="card stat"><span>Recaudado</span><strong>{money(stats?.revenue || 0)}</strong></div>
        <div className="card stat"><span>Chances vendidas</span><strong>{(stats?.chancesSold || 0).toLocaleString('es-AR')}</strong></div>
        <div className="card stat"><span>Compras</span><strong>{stats?.purchases || 0}</strong></div>
        <div className="card stat"><span>Participaciones gratuitas</span><strong>{stats?.freeEntries || 0}</strong></div>
        <div className="card stat"><span>Pendientes de pago</span><strong>{stats?.pending || 0}</strong></div>
        {stats?.reversed > 0 && <div className="card stat"><span>Anuladas (reintegro / contracargo)</span><strong>{stats.reversed}</strong></div>}
        {stats?.review > 0 && <div className="card stat"><span>Para revisar</span><strong className="gold">{stats.review}</strong></div>}
      </div>
      {seg && (
        <section className="card">
          <div className="row between">
            <h3>Dónde compran</h3>
            <label className="small">Ver por
              <select value={segBy} onChange={(e) => setSegBy(e.target.value)}>
                <option value="province">Provincia</option>
                <option value="locality">Localidad</option>
              </select>
            </label>
          </div>
          <p className="small muted">Solo cuentan compras acreditadas. Los datos de localidad, edad, género y ocupación son opcionales: quien no los completó figura en “Sin dato”.</p>
          {seg.rows.length === 0 ? <p className="muted">Todavía no hay compras.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>{{ province: 'Provincia', locality: 'Localidad' }[segBy]}</th><th>Compras</th><th>Chances</th><th>Recaudado</th><th>% de la plata</th><th>Gratis</th></tr></thead>
                <tbody>
                  {seg.rows.map((p) => (
                    <tr key={p.code || 'sin-dato'}>
                      <td>{p.name}</td>
                      <td>{p.purchases}</td>
                      <td>{p.chances.toLocaleString('es-AR')}</td>
                      <td className="nowrap">{money(p.revenue)}</td>
                      <td>{Math.round(p.share * 100)}%</td>
                      <td>{p.freeEntries}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {stats?.emailsFailed > 0 && (
        <div className="alert row between">
          <span><strong>{stats.emailsFailed.toLocaleString('es-AR')}</strong> {stats.emailsFailed === 1 ? 'email falló' : 'emails fallaron'} después de varios intentos: esos compradores no recibieron sus números.</span>
          <button className="btn btn-ghost" onClick={retryFailedEmails}>Reenviar todos los fallidos</button>
        </div>
      )}
      {stats?.emailsPending > 1 && <p className="muted">{stats.emailsPending.toLocaleString('es-AR')} emails en cola de envío: salen de a poco, al ritmo que acepta el proveedor.</p>}
      {stats?.winnerVoided && <p className="alert">Atención: el número ganador cargado quedó anulado por un reintegro o contracargo. Hay que elegir al ganador de nuevo.</p>}
      {raffle.chancesGoal && <SalesProgress raffle={{ ...raffle, chancesSold: stats?.chancesSold || 0 }} />}

      <section className="card">
        <h3>Dónde se ve este premio</h3>
        <p className="muted small">No se borra nada: podés volver a mostrarlo cuando quieras.</p>
        <p>
          Lista de Angelo (transmisión en vivo): <strong>{raffle.liveHidden ? 'oculto' : 'visible'}</strong>{' '}
          <button className="btn btn-ghost btn-sm" onClick={() => toggleFlag('liveHidden', 'Ahora Angelo no lo ve', 'Ahora Angelo lo ve')}>
            {raffle.liveHidden ? 'Mostrar a Angelo' : 'Ocultar a Angelo'}
          </button>
        </p>
        <p>
          Página de inicio (pública): <strong>{raffle.publicHidden ? 'oculto' : 'visible'}</strong>{' '}
          <button className="btn btn-ghost btn-sm" onClick={() => toggleFlag('publicHidden', 'Ya no aparece en la página de inicio', 'Vuelve a aparecer en la página de inicio')}>
            {raffle.publicHidden ? 'Mostrar en el inicio' : 'Ocultar del inicio'}
          </button>
        </p>
        {raffle.publicHidden && <p className="small muted">Quien tenga el link directo todavía puede abrirlo.</p>}
      </section>

      <section className="card">
        <h3>Nombre, premio, descripción, foto y video</h3>
        <form className="row" onSubmit={saveName}>
          <label>Nombre del premio
            <input maxLength={200} value={nameForm?.title ?? raffle.title} onChange={(e) => setNameForm((f) => ({ ...(f || { title: raffle.title, prize: raffle.prize, description: raffle.description || '', imageUrl: raffle.imageUrl || '', videoUrl: raffle.videoUrl || '' }), title: e.target.value }))} />
          </label>
          <label>Premio
            <input maxLength={200} value={nameForm?.prize ?? raffle.prize} onChange={(e) => setNameForm((f) => ({ ...(f || { title: raffle.title, prize: raffle.prize, description: raffle.description || '', imageUrl: raffle.imageUrl || '', videoUrl: raffle.videoUrl || '' }), prize: e.target.value }))} />
          </label>
          <label>Descripción (el texto que se ve debajo del premio en la página)
            <textarea rows={7} maxLength={3000} value={nameForm?.description ?? raffle.description ?? ''} onChange={(e) => setNameForm((f) => ({ ...(f || { title: raffle.title, prize: raffle.prize, description: raffle.description || '', imageUrl: raffle.imageUrl || '', videoUrl: raffle.videoUrl || '' }), description: e.target.value }))} />
          </label>
          <MediaUpload kind="image" label="Foto del premio" value={nameForm?.imageUrl ?? raffle.imageUrl ?? ''} onChange={(v) => setNameForm((f) => ({ ...(f || { title: raffle.title, prize: raffle.prize, description: raffle.description || '', imageUrl: raffle.imageUrl || '', videoUrl: raffle.videoUrl || '' }), imageUrl: v }))} />
          <MediaUpload kind="video" label="Video del premio (opcional)" value={nameForm?.videoUrl ?? raffle.videoUrl ?? ''} onChange={(v) => setNameForm((f) => ({ ...(f || { title: raffle.title, prize: raffle.prize, description: raffle.description || '', imageUrl: raffle.imageUrl || '', videoUrl: raffle.videoUrl || '' }), videoUrl: v }))} />
          <button className="btn btn-ghost" disabled={nameBusy || !nameForm}>{nameBusy ? 'Guardando…' : 'Guardar nombre, premio, descripción, foto y video'}</button>
          {nameResult && <span className={nameResult.type} role="status">{nameResult.text}</span>}
        </form>
      </section>

      <ProvincesEditor raffle={raffle} onSaved={refresh} />

      <PackEditor raffleId={id} />

      <PromoEditor raffleId={id} mode={raffle.promoMode} onModeChange={reloadRaffles} />

      <SearchPanel raffleId={id} />

      <section className="card readiness">
        <h3>Cierre de venta y control previo a la transmisión</h3>
        <form className="row" onSubmit={saveDrawAt}>
          <label>Fecha y hora de la transmisión (se muestra en la portada)
            <input type="datetime-local" value={drawAt === null ? toLocalInput(raffle.drawDate) : drawAt} onChange={(e) => setDrawAt(e.target.value)} />
          </label>
          <button className="btn btn-ghost" disabled={drawBusy}>{drawBusy ? 'Guardando…' : 'Guardar fecha de la transmisión'}</button>
          {drawResult && <span className={drawResult.type} role="status">{drawResult.text}</span>}
        </form>
        <form className="row" onSubmit={saveCloseAt}>
          <label>Cierre de venta (opcional)
            <input type="datetime-local" value={closeAt === null ? toLocalInput(raffle.salesCloseAt) : closeAt} onChange={(e) => setCloseAt(e.target.value)} />
          </label>
          <button className="btn btn-ghost" disabled={closeBusy}>{closeBusy ? 'Guardando…' : 'Guardar fecha'}</button>
          {closeResult && <span className={closeResult.type} role="status">{closeResult.text}</span>}
        </form>
        <p className="small muted">
          Al llegar esa fecha no se pueden comprar más chances ni sumar participaciones gratuitas. Las compras iniciadas antes y acreditadas después se respetan.
          {' '}{raffle.status === 'active' ? (raffle.salesCloseAt ? `La venta ${new Date(raffle.salesCloseAt) > new Date() ? 'cierra' : 'cerró'} el ${dateTime(raffle.salesCloseAt)}` : 'Sin fecha: la venta sigue abierta hasta que la cierres a mano.') : 'La venta está cerrada.'}
        </p>
        <button className="btn" type="button" onClick={consult} disabled={checking}>{checking ? 'Consultando…' : 'Consultar si están todos los clientes cargados'}</button>
        {readiness && (
          <div className="mt">
            <p className={readiness.ready ? 'ok' : 'alert'}>
              {readiness.ready ? 'Todo listo: la venta está cerrada y no queda nada pendiente. Se puede elegir al ganador.' : 'Todavía no está todo listo:'}
            </p>
            {!readiness.ready && <ul>{readiness.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
            <ul className="small">
              <li>Chances válidas: <strong>{readiness.validChances.toLocaleString('es-AR')}</strong> ({readiness.paidChances.toLocaleString('es-AR')} pagas + {readiness.freeChances.toLocaleString('es-AR')} gratuitas)</li>
              <li>Compras revisadas en Mercado Pago: {readiness.checked} · cargadas ahora que faltaban: <strong>{readiness.recovered}</strong></li>
              <li>Iniciadas sin pago (no cuentan): {readiness.noPayment + readiness.abandoned}</li>
              {readiness.unconfirmedFree > 0 && <li>Participaciones gratuitas sin confirmar el email (no cuentan, y ya no pueden confirmarse al cerrar): {readiness.unconfirmedFree}</li>}
            </ul>
            <p className="small muted">Consultado el {dateTime(readiness.checkedAt)} — si cambia algo, volvé a consultar.</p>
          </div>
        )}
      </section>

      <div className="two-col">
        <form className="card" onSubmit={sellManual}>
          <h3>Venta manual</h3>
          <p className="small muted">Para ventas en efectivo o por transferencia. Los números se asignan en el acto.</p>
          <div className="row">
            <label style={{ flex: 1 }}>Chances<input required type="number" min="1" value={manual.chances} onChange={setM('chances')} /></label>
            <label style={{ flex: 1 }}>Monto cobrado ($)<input required type="number" min="0" value={manual.amount} onChange={setM('amount')} /></label>
          </div>
          <label>Curso
            <select required value={manual.courseId} onChange={setM('courseId')}>
              <option value="">Elegí el curso</option>
              {(courses || []).map((c) => <option key={c.id} value={c.id}>{c.title}{c.active ? '' : ' (inactivo)'}</option>)}
            </select>
          </label>
          <label>Nombre y apellido<input required value={manual.name} onChange={setM('name')} /></label>
          <label>DNI<input required inputMode="numeric" value={manual.dni} onChange={setM('dni')} /></label>
          <label>Celular (WhatsApp)<input required inputMode="tel" value={manual.phone} onChange={setM('phone')} /></label>
          <label>Email<input required type="email" value={manual.email} onChange={setM('email')} /></label>
          <ProvinceSelect value={manual.province} onChange={(province) => setManual({ ...manual, province })} />
          <ProfileFields value={manual} onChange={setManual} />
          <button className="btn btn-block">Registrar venta</button>
        </form>

        <form className="card" onSubmit={drawWinner}>
          <h3>Cargar ganador a mano</h3>
          <p className="small muted">Para cuando el ganador se eligió por otro medio. Si lo hacés desde acá con la pantalla en vivo, no hace falta.</p>
          {raffle.status !== 'drawn' && <p className="small muted">Se carga con la venta cerrada.</p>}
          {raffle.winnerNumber && <p>Ganador cargado: <strong className="gold">{raffle.winnerNumber}</strong></p>}
          {raffle.status === 'drawn' && <label>Motivo del cambio (obligatorio)<input value={redoReason} onChange={(e) => setRedoReason(e.target.value)} /></label>}
          <label>Número que salió en el vivo<input required type="number" min="100000" value={winnerInput} onChange={(e) => { setWinnerInput(e.target.value); setConfirming(false); }} /></label>
          {confirming && <p className="alert small">¿Confirmás el {winnerInput} como ganador? El premio pasa a "Con ganador".</p>}
          <button className="btn btn-block">{confirming ? `Sí, confirmar el ${winnerInput}` : 'Cargar ganador'}</button>
          {winner && (
            <div className="ticket mt">
              <div className="small muted">Ganador del número {winner.number}</div>
              <div><strong>{winner.winner.name}</strong></div>
              <div>DNI {winner.winner.dni}</div>
              {winner.winner.phone && <div>{winner.winner.phone}</div>}
              {winner.winner.source === 'free' && <div className="small muted">Participación gratuita: contactar por email y pedir el DNI</div>}
              <div>{winner.winner.email}</div>
            </div>
          )}
        </form>
      </div>

      <div className="row between mt-lg">
        <h3>Compras</h3>
        <button className="btn btn-ghost btn-sm" onClick={exportCsv}>Exportar listado completo (Excel)</button>
      </div>
      <div className="orders-tools mt-sm">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nombre, apellido, DNI, teléfono, email, número, monto, curso…"
          aria-label="Buscar compras"
        />
        <div className="row filter-chips">
          {[['', 'Todas'], ...orderFilterKeys.map((k) => [k, orderLabel[k]])].map(([k, label]) => (
            (k === '' || countByStatus[k] || filter === k) && (
              <button key={k || 'all'} type="button" className={`chip${filter === k ? ' chip-on' : ''}`} onClick={() => setFilter(k)}>
                {label} <span className="chip-count">{k ? countByStatus[k] || 0 : (allOrders || []).length}</span>
              </button>
            )
          ))}
        </div>
        {(query || filter) && (
          <div className="small muted">
            {orders.length} {orders.length === 1 ? 'compra' : 'compras'} · {money(orders.reduce((a, o) => a + Number(o.amount), 0))}
            {' '}<button type="button" className="linklike small" onClick={() => { setQuery(''); setFilter(''); }}>Limpiar</button>
          </div>
        )}
      </div>
      {csvText && (
        <div className="card mt">
          <div className="row between">
            <strong>Exportación (CSV para Excel)</strong>
            <div className="row">
              <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(csvText).catch(() => {})}>Copiar</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setCsvText(null)}>Cerrar</button>
            </div>
          </div>
          <p className="small muted">En la versión real se descarga como archivo. La demo no permite descargas.</p>
          <textarea readOnly rows="8" value={csvText} className="mono" />
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Comprador</th><th>Curso</th><th>Números</th><th>Monto</th><th>Estado</th><th>Email</th><th>Pago MP</th></tr></thead>
          <tbody>
            {(orders || []).map((o) => (
              <tr key={o.id}>
                <td className="nowrap">{new Date(o.createdAt).toLocaleString('es-AR')}</td>
                <td>
                  {o.buyerName}
                  <div className="small muted">{o.buyerEmail}</div>
                  <div className="small muted">DNI {o.buyerDni} · {o.buyerPhone}</div>
                </td>
                <td>{o.courseTitle}</td>
                <td className={`nowrap${o.voidedAt ? ' voided' : ''}`}>{numbersLabel(o)}<div className="small muted">{o.chances} chances{o.double ? ' (Duplicá)' : ''}</div></td>
                <td>{money(o.amount)}</td>
                <td><span className={`status o-${o.status}`}>{orderLabel[o.status]}</span>{o.mpStatusDetail && o.status === 'needs_review' && <div className="small muted">{o.mpStatusDetail}</div>}
                  {o.mpPaymentId && <div className="small muted">Op. MP {o.mpPaymentId}</div>}
                  {o.voidedAt && <div className="small muted">{new Date(o.voidedAt).toLocaleString('es-AR')}<br />{o.voidReason}</div>}
                  <div><button type="button" className="linklike small" onClick={() => toggleHistory(o)}>{history[o.id] ? 'Ocultar historial' : 'Historial'}</button></div>
                  {history[o.id] && (
                    <ul className="history small">
                      {history[o.id].loading ? <li className="muted">Cargando…</li> : history[o.id].events.map((e) => (
                        <li key={e.id}><strong>{eventLabel[e.status] || e.status}</strong> · {new Date(e.createdAt).toLocaleString('es-AR')}{e.detail && e.detail !== eventLabel[e.status] && <div className="muted">{e.detail}</div>}</li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="nowrap">
                  {['approved', 'manual'].includes(o.status) ? (
                    <>
                      <span className={`status e-${o.emailStatus}`} title={o.emailLastError || ''}>{emailLabel[o.emailStatus] || '-'}</span>
                      <div><button type="button" className="linklike small" onClick={() => resendEmail(o)}>{o.emailStatus === 'none' ? 'Enviar' : 'Reenviar'}</button></div>
                    </>
                  ) : <span className="muted">-</span>}
                </td>
                <td className="small">
                  {o.mpPaymentId || '-'}
                  {o.mpStatus && (
                    <div className="mt-sm">
                      <strong>{mpStatusLabel[o.mpStatus] || o.mpStatus}</strong>{o.mpAmount != null && <> · {o.mpStatus === 'approved' ? 'cobrado' : 'monto'} {money(o.mpAmount)}</>}
                      {o.mpStatus === 'approved' && o.mpPaidAmount != null && Math.abs(Number(o.mpPaidAmount) - Number(o.mpAmount)) > 0.01 && (
                        <div className="muted">El comprador pagó {money(o.mpPaidAmount)} (intereses de cuotas o descuentos de Mercado Pago)</div>
                      )}
                    </div>
                  )}
                  {['pending', 'needs_review', 'approved'].includes(o.status) && (
                    <div><button type="button" className="linklike small" onClick={() => checkMp(o)}>Consultar Mercado Pago</button></div>
                  )}
                  {o.status === 'needs_review' && (
                    <div><button type="button" className="linklike small" onClick={() => approveReview(o)}>Aprobar compra</button></div>
                  )}
                </td>
              </tr>
            ))}
            {allOrders && orders.length === 0 && <tr><td colSpan="8" className="muted">{query || filter ? 'Ninguna compra coincide con la búsqueda.' : 'Sin compras.'}</td></tr>}
          </tbody>
        </table>
      </div>

      <h3 className="mt-lg">Participaciones gratuitas</h3>
      <p className="small muted">Sin obligación de compra: 1 número por DNI, asignado al confirmar el email. Si un DNI parece falso, podés anular la participación.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Participante</th><th>Número</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {(freeList || []).map((f) => (
              <tr key={f.id}>
                <td className="nowrap">{new Date(f.createdAt).toLocaleString('es-AR')}</td>
                <td>{f.name}<div className="small muted">{f.email}</div><div className="small muted">DNI {f.dni}</div></td>
                <td>{f.number || '-'}</td>
                <td><span className={`status free-${f.status}`}>{freeLabel[f.status]}</span></td>
                <td>{f.status !== 'void' && <button type="button" className="linklike small" onClick={() => voidFree(f)}>Anular</button>}</td>
              </tr>
            ))}
            {freeList && freeList.length === 0 && <tr><td colSpan="5" className="muted">Todavía no hay participaciones gratuitas.</td></tr>}
          </tbody>
        </table>
      </div>

      <ActivityLog raffleId={id} refreshKey={`${raffle.status}-${raffle.winnerNumber}-${stats?.chancesSold}`} />
    </div>
  );
}
