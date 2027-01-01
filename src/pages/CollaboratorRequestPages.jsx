import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Breadcrumb, Card, Field, StatusPill, Table } from '../components/UI.jsx';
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
  const request = data?.request;
  const locked = ['pending', 'approved', 'active'].includes(request?.status);
  function applyRequestData(result) {
    setData(result);
    if (result.request) {
      setForm({ name: result.request.name, email: result.request.email, consent_confirmed: true });
    }
  }
  async function load() {
    setError('');
    try {
      applyRequestData(await collaboratorRequestApi.getMine());
    } catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault();
    if (locked || busy) return;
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
      applyRequestData(await collaboratorRequestApi.submit(form));
    } catch (err) {
      const inputErrors = getApiFieldErrors(err, { name: 'name', email: 'email', consent_confirmed: 'consent_confirmed' });
      if (Object.keys(inputErrors).length) {
        setFieldErrors(inputErrors);
        focusFirstInvalid(document.querySelector('.collaboration-contact-form'));
      } else setError(err.message);
    }
    finally { setBusy(false); }
  }
  const update = (field, value) => {
    setForm(current => ({ ...current, [field]: value }));
    if (typeof value === 'boolean' ? value : value.trim()) setFieldErrors(current => ({ ...current, [field]: '' }));
  };
  const projectIsUnconfirmed = Boolean(data && !data.project && !error);
  return <Shell title="My Collaborator" breadcrumb="Collaborator" contentClassName={projectIsUnconfirmed ? 'collaboration-request-content-unconfirmed' : ''}>
    {projectIsUnconfirmed ? (
      <div className="form-alert error">Your collaborator can be added after your FYP project is confirmed.</div>
    ) : <Card>
      {error && <p role="alert" className="collaboration-error">{error} <button className="secondary-btn small" onClick={load}>Retry</button></p>}
      {!data && !error && <p>Loading…</p>}
      {data?.project && <>
        <div className="student-collaborator-heading">
          <h2>{data.project.title}</h2>
          {request && <StatusPill status={request.status} />}
        </div>
        {request?.status !== 'active' && request?.review_note && <p className="collaboration-review-note">{request.review_note}</p>}
        {request?.status === 'approved' && <p className="collaboration-review-note">Ask your collaborator to open Sign Up, select Collaborator, and verify this email to set their password.</p>}
        <form className="collaboration-contact-form" onSubmit={submit}>
          <Field label="Collaborator name" required={!locked} error={fieldErrors.name}><input ref={element => { fieldRefs.current.name = element; }} required maxLength={160} value={form.name} disabled={locked || busy} onChange={e => update('name', e.target.value)} /></Field>
          <Field label="Collaborator email" required={!locked} error={fieldErrors.email}><input ref={element => { fieldRefs.current.email = element; }} required type="email" maxLength={255} value={form.email} disabled={locked || busy} onChange={e => update('email', e.target.value)} /></Field>
          {!locked && <>
            <div className={`field${fieldErrors.consent_confirmed ? ' field-invalid' : ''}`}>
              <label className="collaboration-consent"><input ref={element => { fieldRefs.current.consent_confirmed = element; }} required type="checkbox" checked={form.consent_confirmed} onChange={e => update('consent_confirmed', e.target.checked)} disabled={busy}
                aria-invalid={Boolean(fieldErrors.consent_confirmed)} aria-describedby={fieldErrors.consent_confirmed ? 'collaborator-consent-error' : undefined}
                onInvalid={event => {
                  event.preventDefault();
                  setFieldErrors(current => ({ ...current, consent_confirmed: 'Confirm that this person has agreed to collaborate and share their contact details.' }));
                  if (!event.currentTarget.form?.querySelector('[aria-invalid="true"]')) event.currentTarget.focus();
                }} />
                <span>This person has agreed to collaborate and share their contact details.<span className="field-required-mark" aria-hidden="true"> *</span></span>
              </label>
              {fieldErrors.consent_confirmed && <small className="field-error" id="collaborator-consent-error">{fieldErrors.consent_confirmed}</small>}
            </div>
            <button className="primary-btn" disabled={busy}>{busy ? 'Submitting…' : request ? 'Resubmit' : 'Submit'}</button>
          </>}
          {locked && request.status !== 'pending' && <p className="collaboration-change-hint"><span aria-hidden="true">?</span>Contact the coordinator if you need to change your collaborator.</p>}
        </form>
      </>}
    </Card>}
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

const COLLABORATOR_REQUESTS_PER_PAGE = 15;

function approvalStatus(status) {
  return status === 'active' ? 'approved' : status;
}

function CollaboratorRequestDialog({ title, context, className = '', saving = false, onClose, children }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const contextId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <dialog ref={dialogRef} className={`applicant-decision-dialog collaborator-request-dialog ${className}`}
      aria-labelledby={titleId} aria-describedby={contextId} aria-busy={saving}
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <h2 id={titleId}>{title}</h2>
      <p id={contextId} className="applicant-decision-project">{context}</p>
      {children}
    </dialog>, document.body,
  );
}

function CollaboratorReviewDialog({ review, saving, error, onCancel, onConfirm }) {
  const { request, requests, decision } = review;
  const approving = decision === 'approved';
  const action = approving ? 'Approve' : 'Reject';
  const title = requests ? 'Approve all pending requests?' : `${action} request?`;
  const context = request ? <>
    <strong className="collaborator-review-project">{request.project_title}</strong>
    <span>Collaborator: {request.name}</span>
  </> : `${requests.length} pending ${requests.length === 1 ? 'request' : 'requests'} across all pages.`;

  return (
    <CollaboratorRequestDialog title={title} context={context}
      saving={saving} onClose={onCancel}>
      {error && <p className="form-alert error" role="alert">{error}</p>}
      <div className="applicant-decision-footer">
        <button type="button" className="secondary-btn" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className={approving ? 'primary-btn' : 'danger-btn'} disabled={saving} onClick={onConfirm}>
          {saving ? 'Saving…' : requests ? 'Approve All' : action}
        </button>
      </div>
    </CollaboratorRequestDialog>
  );
}

function CollaboratorProjectDialog({ request, onClose }) {
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    collaboratorRequestApi.getRequestProject(request.id)
      .then(result => { if (active) setProject(result); })
      .catch(err => { if (active) setError(err.message || 'Unable to load project details.'); });
    return () => { active = false; };
  }, [request.id]);

  return (
    <CollaboratorRequestDialog title="Project details" context={project?.project_title || request.project_title}
      className="collaborator-request-project-dialog" onClose={onClose}>
      {!project && !error && <p role="status">Loading project details…</p>}
      {error && <p className="form-alert error" role="alert">{error}</p>}
      {project && <>
        <section className="collaborator-details-section"><h3>Description</h3><p>{project.description || 'Not specified.'}</p></section>
        <section className="collaborator-details-section"><h3>Expected outcome</h3><p>{project.expected_outcome || 'Not specified.'}</p></section>
      </>}
      <div className="applicant-decision-footer">
        <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
      </div>
    </CollaboratorRequestDialog>
  );
}

export function CoordinatorCollaboratorsPage() {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('pending');
  const [page, setPage] = useState(1);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [projectTarget, setProjectTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    try { setRows((await collaboratorRequestApi.list()).requests); }
    catch (err) { setError(err.message); }
  }
  useEffect(() => {
    load();
    window.addEventListener('pageDataChanged', load);
    return () => window.removeEventListener('pageDataChanged', load);
  }, []);
  function openReview(target) {
    setError('');
    setReviewTarget(target);
  }
  async function confirmReview() {
    if (saving || !reviewTarget) return;
    const { request, requests, decision } = reviewTarget;
    setError(''); setSaving(true);
    try {
      const results = request ? [await collaboratorRequestApi.review(request, decision)]
        : (await collaboratorRequestApi.approveAll(requests)).requests;
      const updated = new Map(results.map(row => [row.id, row]));
      setRows(current => current.map(row => updated.get(row.id) || row));
      setReviewTarget(null);
    } catch (err) { setError(err.message || 'Unable to save the decision.'); }
    finally { setSaving(false); }
  }
  const pending = rows?.filter(row => row.status === 'pending') || [];
  const visible = rows?.filter(row => filter === 'all' || approvalStatus(row.status) === filter) || [];
  const pageCount = Math.max(1, Math.ceil(visible.length / COLLABORATOR_REQUESTS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * COLLABORATOR_REQUESTS_PER_PAGE;
  const pageRows = visible.slice(start, start + COLLABORATOR_REQUESTS_PER_PAGE);

  return <Shell title="Collaborator Approvals">
    <Card className="coordinator-collaborator-requests">
      <div className="collaboration-review-heading">
        <h2>Pending Approval Requests</h2>
        <Field label="Status"><select value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="all">All requests</option>
        </select></Field>
      </div>
      {error && !reviewTarget && <p role="alert" className="collaboration-error">{error}</p>}
      <Table
        columns={['Student', 'Project', 'Collaborator', 'Status', 'Actions']}
        rows={pageRows}
        emptyMessage={rows ? 'No requests in this status.' : error ? 'Requests are unavailable.' : 'Loading requests…'}
        renderRow={row => (
          <tr key={row.id}>
            <td>{row.student_name}</td>
            <td><button type="button" className="table-link-name collaborator-request-project-link"
              title="View project details" onClick={() => setProjectTarget(row)}>{row.project_title}</button></td>
            <td>
              {row.name}
              <a className="table-subtext" href={'mailto:' + row.email}>{row.email}</a>
              {row.organization && <small className="table-subtext">{row.organization}</small>}
            </td>
            <td><StatusPill status={approvalStatus(row.status)} /></td>
            <td>
              {row.status !== 'rejected' && <div className="applicant-decision-actions collaboration-review-actions">
                {row.status === 'pending' && <button type="button" className="applicant-decision-btn approve" disabled={saving}
                  aria-label="Approve" title="Approve" onClick={() => openReview({ decision: 'approved', request: row })}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
                </button>}
                <button type="button" className="applicant-decision-btn reject" disabled={saving}
                  aria-label="Reject" title="Reject"
                  onClick={() => openReview({ decision: 'rejected', request: row })}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                </button>
              </div>}
            </td>
          </tr>
        )}
      />
      {pageCount > 1 && <div className="collaboration-request-pagination" aria-label="Request pages" role="group">
          <button type="button" className="secondary-btn small" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span>Page {currentPage} of {pageCount}</span>
          <button type="button" className="secondary-btn small" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
      </div>}
      {(filter === 'pending' || filter === 'all') && <div className="collaboration-approve-all">
        <button type="button" className="primary-btn small" disabled={saving || pending.length === 0}
          onClick={() => openReview({ decision: 'approved', requests: pending.map(({ id, submitted_at }) => ({ id, submitted_at })) })}>
          Approve All
        </button>
      </div>}
    </Card>
    {reviewTarget && <CollaboratorReviewDialog review={reviewTarget} saving={saving} error={error}
      onCancel={() => { setError(''); setReviewTarget(null); }}
      onConfirm={confirmReview} />}
    {projectTarget && <CollaboratorProjectDialog key={projectTarget.id} request={projectTarget} onClose={() => setProjectTarget(null)} />}
  </Shell>;
}
