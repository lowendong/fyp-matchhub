import { useEffect, useRef, useState } from 'react';
import { Breadcrumb, Card, Field } from '../components/UI.jsx';
import { collaboratorRequestApi } from '../services/api.js';
import { focusFirstInvalid, getApiFieldErrors } from '../services/formValidation.js';

function Shell({ title, children, contentClassName = '', breadcrumb = 'Collaborators' }) {
  return <div className="project-browser-page">
    <section className="project-browser-hero compact-project-hero">
      <div className="project-browser-hero-inner"><h1>{title}</h1><span><Breadcrumb>{breadcrumb}</Breadcrumb></span></div>
    </section>
    <section className={`project-browser-content collaboration-request-content${contentClassName ? ` ${contentClassName}` : ''}`}>{children}</section>
  </div>;
}

export function StudentCollaboratorPage() {
  const fieldRefs = useRef({});
  const [fieldErrors, setFieldErrors] = useState({});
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
    const nextErrors = {};
    if (!form.name.trim()) nextErrors.name = 'Enter the collaborator’s name.';
    if (!form.email.trim()) nextErrors.email = 'Enter the collaborator’s email.';
    if (!form.consent_confirmed) nextErrors.consent_confirmed = 'Confirm that this person has agreed to collaborate and share their contact details.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('');
      fieldRefs.current[Object.keys(nextErrors)[0]]?.focus();
      return;
    }
    setBusy(true); setError('');
    try {
      setData(await collaboratorRequestApi.submit(form));
    } catch (err) {
      const inputErrors = getApiFieldErrors(err, { name: 'name', email: 'email', consent_confirmed: 'consent_confirmed' });
      if (Object.keys(inputErrors).length) {
        setFieldErrors(inputErrors);
        focusFirstInvalid(document.querySelector('.collaboration-contact-form'));
      } else setError(err.message);
    }
    finally { setBusy(false); }
  }
  const locked = ['approved', 'active'].includes(data?.request?.status);
  const update = (field, value) => {
    setForm(current => ({ ...current, [field]: value }));
    if (typeof value === 'boolean' ? value : value.trim()) setFieldErrors(current => ({ ...current, [field]: '' }));
  };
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
          <Field label="Collaborator name" error={fieldErrors.name}><input ref={element => { fieldRefs.current.name = element; }} required maxLength={160} value={form.name} disabled={locked || busy} onChange={e => update('name', e.target.value)} /></Field>
          <Field label="Collaborator email" error={fieldErrors.email}><input ref={element => { fieldRefs.current.email = element; }} required type="email" maxLength={255} value={form.email} disabled={locked || busy} onChange={e => update('email', e.target.value)} /></Field>
          {!locked && <>
            <div className={`field${fieldErrors.consent_confirmed ? ' field-invalid' : ''}`}>
              <label className="collaboration-consent"><input ref={element => { fieldRefs.current.consent_confirmed = element; }} required type="checkbox" checked={form.consent_confirmed} onChange={e => update('consent_confirmed', e.target.checked)} disabled={busy}
                aria-invalid={Boolean(fieldErrors.consent_confirmed)} aria-describedby={fieldErrors.consent_confirmed ? 'collaborator-consent-error' : undefined}
                onInvalid={event => {
                  event.preventDefault();
                  setFieldErrors(current => ({ ...current, consent_confirmed: 'Confirm that this person has agreed to collaborate and share their contact details.' }));
                  if (!event.currentTarget.form?.querySelector('[aria-invalid="true"]')) event.currentTarget.focus();
                }} />This person has agreed to collaborate and share their contact details.</label>
              {fieldErrors.consent_confirmed && <small className="field-error" id="collaborator-consent-error">{fieldErrors.consent_confirmed}</small>}
            </div>
            <button className="primary-btn" disabled={busy}>{busy ? 'Submitting…' : data.request ? 'Update and submit' : 'Submit'}</button>
          </>}
          {locked && <p className="collaboration-change-hint"><span aria-hidden="true">?</span>Contact the coordinator if you need to change your collaborator.</p>}
        </form>
      </>}
      </Card>
    </>}
  </Shell>;
}

const collaboratorPathways = [
  { source: 'ranked_title', label: 'Pathway 1 · Ranked title' },
  { source: 'own_proposal', label: 'Pathway 2 · Propose Own Title' },
];

export function LecturerCollaboratorsPage({ currentUser }) {
  const [rows, setRows] = useState([]);
  const [pathway, setPathway] = useState('ranked_title');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    let fetching = false;
    setLoading(true);
    setError('');
    async function load() {
      if (fetching) return;
      fetching = true;
      try {
        const result = await collaboratorRequestApi.getSupervisedCollaborators();
        if (active) { setRows(result.requests); setError(''); }
      } catch (err) {
        if (active) setError(err.message || 'Unable to load approved collaborators.');
      } finally {
        fetching = false;
        if (active) setLoading(false);
      }
    }
    load();
    const interval = setInterval(load, 15000);
    window.addEventListener('focus', load);
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', load); };
  }, [currentUser?.id, reload]);

  const visible = rows.filter(row => row.source_type === pathway);
  const selectedPathway = collaboratorPathways.find(item => item.source === pathway);

  return <Shell title="Collaboration" breadcrumb="Collaboration • Collaborators">
    <Card className="lecturer-collaborators-card">
      <div className="lecturer-collaborators-heading">
        <div>
          <h2>Collaborators</h2>
        </div>
        <div className="proposal-list-tabsC lecturer-collaborator-tabs" role="group" aria-label="Collaboration pathways">
          {collaboratorPathways.map(item => <button
            key={item.source}
            type="button"
            className={pathway === item.source ? 'primary-btn small' : 'secondary-btn small'}
            aria-pressed={pathway === item.source}
            aria-controls="lecturer-collaborators-table"
            onClick={() => setPathway(item.source)}
          >{item.label}</button>)}
        </div>
      </div>
      {error && <p role="alert" className="collaboration-error">{error} <button type="button" className="secondary-btn small" onClick={() => setReload(value => value + 1)}>Retry</button></p>}
      {!error && <div className="lecturer-collaborators-table-wrap" aria-busy={loading}>
        <table className="lecturer-collaborators-table" id="lecturer-collaborators-table" aria-label={`${selectedPathway.label} approved collaborators`}>
          <thead><tr><th scope="col">No</th><th scope="col">Student</th><th scope="col">Title</th><th scope="col">Collaborator</th><th scope="col">Email</th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan="5" className="empty-table-message">Loading approved collaborators…</td></tr>
              : visible.length === 0 ? <tr><td colSpan="5" className="empty-table-message">No approved collaborators.</td></tr>
                : visible.map((row, index) => <tr key={row.id}>
                  <td>{index + 1}</td>
                  <td><span>{row.student_name}</span>{row.matric_number && <small className="lecturer-collaborator-matric">{row.matric_number}</small>}</td>
                  <td>{row.project_title}</td>
                  <td>{row.name}</td>
                  <td><a href={`mailto:${row.email}`}>{row.email}</a></td>
                </tr>)}
          </tbody>
        </table>
      </div>}
    </Card>
  </Shell>;
}

export function CoordinatorCollaboratorsPage() {
  const noteRefs = useRef({});
  const [noteErrors, setNoteErrors] = useState({});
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
      setNoteErrors(current => ({ ...current, [row.id]: 'Enter a reason before rejecting or removing approval.' }));
      setError('');
      noteRefs.current[row.id]?.focus();
      return;
    }
    setNoteErrors(current => ({ ...current, [row.id]: '' }));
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
            <Field label="Review note (required to reject or remove approval)" error={noteErrors[row.id]}><textarea ref={element => { noteRefs.current[row.id] = element; }} rows={2} maxLength={2000} value={notes[row.id] || ''} onChange={e => {
              setNotes(current => ({ ...current, [row.id]: e.target.value }));
              if (e.target.value.trim()) setNoteErrors(current => ({ ...current, [row.id]: '' }));
            }} disabled={busy !== null} /></Field>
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
