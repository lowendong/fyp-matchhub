import { useEffect, useState } from 'react';
import { Breadcrumb, Card, Field } from '../components/UI.jsx';
import { collaboratorRequestApi } from '../services/api.js';

function Shell({ title, children, contentClassName = '' }) {
  return <div className="project-browser-page">
    <section className="project-browser-hero compact-project-hero">
      <div className="project-browser-hero-inner"><h1>{title}</h1><span><Breadcrumb>Collaborators</Breadcrumb></span></div>
    </section>
    <section className={`project-browser-content collaboration-request-content${contentClassName ? ` ${contentClassName}` : ''}`}>{children}</section>
  </div>;
}

export function StudentCollaboratorPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', consent_confirmed: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setError('');
    try {
      const result = await collaboratorRequestApi.getMine();
      setData(result);
      if (result.request) setForm({ name: result.request.name, email: result.request.email, consent_confirmed: true });
    } catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      setData(await collaboratorRequestApi.submit(form));
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const locked = ['approved', 'active'].includes(data?.request?.status);
  const update = (field, value) => setForm(current => ({ ...current, [field]: value }));
  const projectIsUnconfirmed = Boolean(data && !data.project && !error);
  const collaboratorIsActive = data?.request?.status === 'active';
  return <Shell title="My Collaborator" contentClassName={projectIsUnconfirmed ? 'collaboration-request-content-unconfirmed' : ''}>
    {projectIsUnconfirmed ? (
      <div className="form-alert error">Your collaborator can be added after your FYP project is confirmed.</div>
    ) : <>
      {data?.project && <div className="form-alert success">
        {collaboratorIsActive ? <><strong>Status: active</strong><br />Your collaborator can now sign in and view this project's progress.</> : 'Add the person who has already agreed to collaborate with you. The coordinator will review their details.'}
      </div>}
      <Card>
      {error && <p role="alert" className="collaboration-error">{error} <button className="secondary-btn small" onClick={load}>Retry</button></p>}
      {!data && !error && <p>Loading…</p>}
      {data?.project && <>
        <h2>{data.project.title}</h2>
        {data.request && !collaboratorIsActive && <div className="collaboration-request-status">
          <strong>Status: {data.request.status}</strong>
          {data.request.review_note && <p>{data.request.review_note}</p>}
          {data.request.status === 'approved' && <p>Approved. Ask your collaborator to open Sign Up, select Collaborator, and verify this email to set their password.</p>}
        </div>}
        <form className="collaboration-contact-form" onSubmit={submit}>
          <Field label="Collaborator name"><input required maxLength={160} value={form.name} disabled={locked || busy} onChange={e => update('name', e.target.value)} /></Field>
          <Field label="Collaborator email"><input required type="email" maxLength={255} value={form.email} disabled={locked || busy} onChange={e => update('email', e.target.value)} /></Field>
          {!locked && <>
            <label className="collaboration-consent"><input required type="checkbox" checked={form.consent_confirmed} onChange={e => update('consent_confirmed', e.target.checked)} disabled={busy} />This person has agreed to collaborate and share their contact details.</label>
            <button className="primary-btn" disabled={busy}>{busy ? 'Submitting…' : data.request ? 'Update and submit' : 'Submit'}</button>
          </>}
          {locked && <p className="collaboration-change-hint"><span aria-hidden="true">?</span>Contact the coordinator if you need to change your collaborator.</p>}
        </form>
      </>}
      </Card>
    </>}
  </Shell>;
}

export function CoordinatorCollaboratorsPage() {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('pending');
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  async function load() {
    try { setRows((await collaboratorRequestApi.list()).requests); }
    catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);
  async function review(row, decision) {
    if (decision === 'rejected' && !notes[row.id]?.trim()) {
      setError('Enter a reason before rejecting or removing approval.'); return;
    }
    setError(''); setBusy(row.id);
    try {
      const result = await collaboratorRequestApi.review(row.id, decision, notes[row.id] || '');
      setRows(current => current.map(item => item.id === row.id ? result : item));
    } catch (err) { setError(err.message); }
    finally { setBusy(null); }
  }
  const visible = rows?.filter(row => filter === 'all' || row.status === filter) || [];
  return <Shell title="Collaborator Requests">
    <Card>
      <div className="collaboration-review-heading">
        <div><h2>Student requests</h2></div>
        <Field label="Status"><select value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="pending">Pending</option>
          <option value="active">Active</option><option value="rejected">Rejected</option><option value="all">All requests</option>
        </select></Field>
      </div>
      {error && <p role="alert" className="collaboration-error">{error}</p>}
      {!rows && !error && <p>Loading…</p>}
      {rows && visible.length === 0 && <p>No requests in this status.</p>}
      <div className="collaborator-project-list">
        {visible.map(row => <article className="collaborator-project-progress" key={row.id}>
          <div className="collaborator-project-heading"><div><strong>{row.student_name}</strong><h3>{row.project_title}</h3></div><span className="collaborator-project-status">{row.status}</span></div>
          <p><strong>{row.name}</strong> · <a href={'mailto:' + row.email}>{row.email}</a>{row.organization ? ' · ' + row.organization : ''}</p>
          {row.review_note && <p>Review note: {row.review_note}</p>}
          {row.status !== 'rejected' && <>
            <Field label="Review note (required to reject or remove approval)"><textarea rows={2} maxLength={2000} value={notes[row.id] || ''} onChange={e => setNotes(current => ({ ...current, [row.id]: e.target.value }))} disabled={busy !== null} /></Field>
            <div className="collaboration-review-actions">
              {row.status === 'pending' && <button className="primary-btn" disabled={busy !== null} onClick={() => review(row, 'approved')}>Approve</button>}
              <button className="secondary-btn" disabled={busy !== null} onClick={() => review(row, 'rejected')}>{row.status === 'pending' ? 'Reject' : 'Remove approval'}</button>
            </div>
          </>}
        </article>)}
      </div>
    </Card>
  </Shell>;
}
