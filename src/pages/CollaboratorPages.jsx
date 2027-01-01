import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Breadcrumb, Card, Field, PageHeader, SectionTitle } from '../components/UI.jsx';
import ProfilePhotoEditor from '../components/ProfilePhotoEditor.jsx';
import { authStorage, collaboratorProfileApi, collaboratorProgressApi } from '../services/api.js';
import { formatMalaysiaTime } from '../services/deadlinePolicy.js';
import { focusFirstInvalid, getApiFieldErrors, validateNativeFields } from '../services/formValidation.js';

function formatProgressDate(value) {
  if (!value) return 'Pending';
  return formatMalaysiaTime(value, { compact: true, includeTimezone: false });
}

export function CollaboratorProposals({ currentUser, routeParams = {} }) {
  const projectId = routeParams.projectId;
  const tableRef = useRef(null);
  const listScroll = useRef(null);
  const loaded = useRef(false);
  const [progress, setProgress] = useState({
    summary: { total_projects: 0, in_progress: 0, completed: 0, not_started: 0 },
    projects: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (projectId) return undefined;
    let active = true;
    let fetching = false;
    if (!loaded.current) setLoading(true);
    setError('');
    async function load() {
      if (fetching) return;
      fetching = true;
      try {
        const data = await collaboratorProgressApi.getMyProjects();
        if (active) { setProgress(data); loaded.current = true; setError(''); }
      } catch (requestError) {
        if (active) setError(requestError.message || 'Unable to load project progress.');
      } finally {
        fetching = false;
        if (active) setLoading(false);
      }
    }
    load();
    const interval = setInterval(load, 15000);
    window.addEventListener('focus', load);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('focus', load);
    };
  }, [projectId, currentUser?.id, retry]);

  useLayoutEffect(() => {
    if (!projectId && !loading && listScroll.current) {
      const { top, left, tableLeft } = listScroll.current;
      if (tableRef.current) tableRef.current.scrollLeft = tableLeft;
      window.scrollTo({ top, left, behavior: 'instant' });
      listScroll.current = null;
    }
  }, [projectId, loading]);

  if (projectId) return <CollaboratorProjectDetails projectId={projectId} />;

  const welcomeName = currentUser?.full_name?.trim()
    || currentUser?.name?.trim()
    || [currentUser?.first_name?.trim(), currentUser?.last_name?.trim()].filter(Boolean).join(' ')
    || 'Collaborator';

  return (
    <div className="project-browser-page collaborator-progress-page">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>Welcome {welcomeName}!</h1>
          <span><Breadcrumb>Progress Tracking • My related projects</Breadcrumb></span>
        </div>
      </section>

      <section className="project-browser-content collaborator-progress-content">
        <div className="collaborator-progress-overview" aria-label="Project progress summary">
          <Card className="collaborator-progress-stat">
            <span>Related projects</span>
            <strong>{progress.summary.total_projects}</strong>
          </Card>
          <Card className="collaborator-progress-stat">
            <span>In progress</span>
            <strong>{progress.summary.in_progress}</strong>
          </Card>
          <Card className="collaborator-progress-stat">
            <span>Completed</span>
            <strong>{progress.summary.completed}</strong>
          </Card>
        </div>

        <Card className="collaborator-projects-card collaborator-project-table-card">
          <SectionTitle title="My related projects" />

          {loading && <div className="collaborator-progress-state">Loading project progress…</div>}
          {!loading && error && <div className="collaborator-progress-state error" role="alert">{error}<button type="button" className="secondary-btn small" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
          {!loading && !error && progress.projects.length === 0 && (
            <div className="collaborator-progress-state">
              <strong>No related projects yet</strong>
              <p>Projects appear here after the coordinator approves a student's request using your account email.</p>
            </div>
          )}

          {!loading && !error && progress.projects.length > 0 && (
            <div className="collaborator-project-table-wrap" ref={tableRef}>
              <table className="collaborator-project-table" aria-label="My related projects">
                <thead><tr><th scope="col">No</th><th scope="col">Project title</th><th scope="col">Student</th><th scope="col">Supervisor</th></tr></thead>
                <tbody>{progress.projects.map((project, index) => <tr key={project.project_allocation_id}>
                  <td>{index + 1}</td>
                  <td><Link
                    className="collaborator-project-title-link"
                    to={`/collaborator/progress/projects/${encodeURIComponent(project.project_allocation_id)}`}
                    state={{ fromProjectList: true }}
                    onClick={() => { listScroll.current = { top: window.scrollY, left: window.scrollX, tableLeft: tableRef.current?.scrollLeft || 0 }; }}
                  >{project.project_title}</Link></td>
                  <td><div className="collaborator-table-contact"><span>{project.student_name}</span>{project.student_email ? <a href={`mailto:${project.student_email}`}>{project.student_email}</a> : <small>Email not available</small>}</div></td>
                  <td><div className="collaborator-table-contact"><span>{project.supervisor_name || 'Not assigned'}</span>{project.supervisor_email ? <a href={`mailto:${project.supervisor_email}`}>{project.supervisor_email}</a> : <small>Email not available</small>}</div></td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}

function ProjectContacts({ project }) {
  return <dl className="collaborator-project-contacts" aria-label="Project contacts">
    <div className="collaborator-project-contact">
      <dt>Student</dt>
      <dd><span className="collaborator-contact-name">{project.student_name}{project.matric_number && <span className="collaborator-contact-matric"> ({project.matric_number})</span>}</span>
        {project.student_email ? <a href={`mailto:${project.student_email}`}>{project.student_email}</a> : <span className="collaborator-contact-unavailable">Email not available</span>}
      </dd>
    </div>
    <div className="collaborator-project-contact">
      <dt>Supervisor</dt>
      <dd><span className="collaborator-contact-name">{project.supervisor_name || 'Not assigned'}</span>
        {project.supervisor_email ? <a href={`mailto:${project.supervisor_email}`}>{project.supervisor_email}</a> : <span className="collaborator-contact-unavailable">Email not available</span>}
      </dd>
    </div>
  </dl>;
}

function PhaseProgress({ phase }) {
  return <section className="collaborator-phase-progress">
    <div className="collaborator-progress-line">
      <div><h4>{phase.label}</h4><span>{phase.submitted_count} of {phase.total_milestones} submitted</span></div>
      <strong>{phase.progress_percentage}%</strong>
    </div>
    <div className="collaborator-progress-track" role="progressbar" aria-label={`${phase.label} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={phase.progress_percentage} aria-valuetext={`${phase.submitted_count} of ${phase.total_milestones} milestones submitted`}>
      <span style={{ width: `${phase.progress_percentage}%` }} />
    </div>
    <ul className="collaborator-milestone-list" aria-label={`${phase.label} milestones`}>
      {phase.milestones.map(milestone => <li className={`collaborator-milestone${milestone.is_submitted ? ' submitted' : ''}`} key={milestone.type}>
        <span className="collaborator-milestone-icon" aria-hidden="true">{milestone.is_submitted ? '✓' : '○'}</span>
        <div><strong>{milestone.label}</strong><span>{milestone.is_submitted && milestone.submitted_at && <span className="sr-only">Submitted </span>}{milestone.is_submitted ? (milestone.submitted_at ? formatProgressDate(milestone.submitted_at) : 'Submitted') : 'Pending'}</span></div>
      </li>)}
    </ul>
  </section>;
}

function CollaboratorProjectDetails({ projectId }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }, [projectId]);
  useEffect(() => {
    let active = true;
    let fetching = false;
    setProject(null); setLoading(true); setError('');
    async function load() {
      if (fetching) return;
      fetching = true;
      try {
        const data = await collaboratorProgressApi.getProjectDetails(projectId);
        if (active) { setProject(data); setError(''); }
      } catch (err) {
        if (active) { setProject(null); setError(err.message || 'Unable to load project details.'); }
      } finally { fetching = false; if (active) setLoading(false); }
    }
    load();
    const interval = setInterval(load, 15000);
    window.addEventListener('focus', load);
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', load); };
  }, [projectId, retry]);

  const requirements = project ? [
    ['Required skills', project.required_skills], ['Preferred skills', project.preferred_skills],
    ['Prerequisite courses', project.prerequisite_courses], ['Tools', project.tools],
  ].filter(([, value]) => value?.trim()) : [];

  return <div className="project-browser-page collaborator-progress-page">
    <section className="project-browser-hero compact-project-hero">
      <div className="project-browser-hero-inner">
        <div className="collaborator-details-hero-heading">
          <button type="button" className="secondary-btn collaborator-details-back" aria-label="Back to project list" onClick={() => location.state?.fromProjectList ? navigate(-1) : navigate('/collaborator/progress')}>←</button>
          <h1>Project Details</h1>
        </div>
        <span><Breadcrumb>Project Details</Breadcrumb></span>
      </div>
    </section>
    <section className="project-browser-content collaborator-progress-content">
      {loading && <Card><div className="collaborator-progress-state">Loading project details…</div></Card>}
      {!loading && error && <Card><div className="collaborator-progress-state error" role="alert">{error}<button type="button" className="secondary-btn small" onClick={() => setRetry(value => value + 1)}>Retry</button></div></Card>}
      {!loading && !error && project && <>
        <Card className="collaborator-projects-card collaborator-project-details-card">
          <h2>{project.project_title}</h2>
          {project.project_area && <p className="collaborator-project-area">{project.project_area}</p>}
          <ProjectContacts project={project} />
          <section className="collaborator-details-section"><h3>Description</h3><p>{project.description || 'No description provided.'}</p></section>
          <section className="collaborator-details-section"><h3>Expected outcome</h3><p>{project.expected_outcome || 'No expected outcome provided.'}</p></section>
          {requirements.length > 0 && <section className="collaborator-details-section"><h3>Requirements</h3>
            <div className="collaborator-details-requirements">{requirements.map(([label, value]) => <div key={label}><h4>{label}</h4><p>{value}</p></div>)}</div>
          </section>}
        </Card>
        <Card className="collaborator-projects-card collaborator-project-details-card">
          <div className="collaborator-project-heading"><h3>Project progress</h3><span className={`collaborator-project-status ${project.overall_status.toLowerCase().replace(' ', '-')}`}>{project.overall_status}</span></div>
          {/* A backend that is not updated yet sends no phases. */}
          {project.phases
            ? project.phases.map(phase => <PhaseProgress phase={phase} key={phase.phase} />)
            : <p className="collaborator-progress-state">Unable to load project progress.</p>}
        </Card>
      </>}
    </section>
  </div>;
}

const collaboratorProfileFields = {
  full_name: ['Full name', 160], organization: ['Organization', 255],
  job_title: ['Position / Role', 160], phone_number: ['Phone number', 50],
  organization_address: ['Organization address', 500], availability: ['Availability', 500],
  expertise: ['Expertise / Areas of interest', 5000],
};

export function CollaboratorProfile({ setCurrentPage, currentUser }) {
  const formRef = useRef(null);
  const [profile, setProfile] = useState(Object.fromEntries(Object.keys(collaboratorProfileFields).map(key => [key, ''])));
  const [email, setEmail] = useState(currentUser?.email || '');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);

  function fillProfile(data) {
    setProfile(Object.fromEntries(Object.keys(collaboratorProfileFields).map(key => [key, data[key] || ''])));
    setEmail(data.email || currentUser?.email || '');
  }

  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError('');
    collaboratorProfileApi.getMyProfile().then(data => {
      if (active) fillProfile(data);
    }).catch(err => {
      if (active) setLoadError(err.message || 'Unable to load your profile.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [currentUser?.id, retry]);

  function updateField(key, value) {
    setProfile(current => ({ ...current, [key]: value }));
    setFieldErrors(current => { const next = { ...current }; delete next[key]; return next; });
  }

  async function saveProfile(event) {
    event.preventDefault();
    setError(''); setMessage('');
    if (loading || loadError || saving || !validateNativeFields(formRef)) return;
    if (!profile.organization.trim()) {
      setFieldErrors({ organization: 'Organization is required.' });
      focusFirstInvalid(formRef);
      return;
    }
    setSaving(true); setFieldErrors({});
    try {
      const saved = await collaboratorProfileApi.updateMyProfile(profile);
      fillProfile(saved);
      const parts = saved.full_name.trim().split(/\s+/);
      authStorage.updateUser({ first_name: parts[0].slice(0, 80), last_name: parts.slice(1).join(' ').slice(0, 80), full_name: saved.full_name, name: saved.full_name });
      setMessage('Collaborator profile saved successfully.');
    } catch (err) {
      const errors = getApiFieldErrors(err, Object.fromEntries(Object.keys(collaboratorProfileFields).map(key => [key, key])));
      if (Object.keys(errors).length) { setFieldErrors(errors); focusFirstInvalid(formRef); }
      else setError(err.message || 'Unable to save your profile.');
    } finally { setSaving(false); }
  }

  function inputField(key) {
    const [label, maxLength] = collaboratorProfileFields[key];
    const required = key === 'full_name' || key === 'organization';
    return <Field label={label} required={required} error={fieldErrors[key]}>
      <input value={profile[key]} type={key === 'phone_number' ? 'tel' : 'text'} maxLength={maxLength} required={required} onChange={event => updateField(key, event.target.value)} />
    </Field>;
  }

  return <div className="page-stack lecturer-profile-student-layout collaborator-profile-student-layout">
    <PageHeader title="My Profile" />
    {loading && <p role="status">Loading profile…</p>}
    {loadError && <div className="form-alert error" role="alert">{loadError} <button type="button" className="secondary-btn small" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
    {error && <div className="form-alert error" role="alert">{error}</div>}
    {message && <div className="form-alert success" role="status">{message}</div>}
    <div className="two-column wide-left student-profile-form-layout lecturer-profile-form-layout">
      <form ref={formRef} className="lecturer-profile-left-column" noValidate onSubmit={saveProfile}>
        <Card className="lecturer-profile-main-card">
          <fieldset className="collaborator-profile-fields" disabled={loading || Boolean(loadError) || saving}>
            <div className="form-grid lecturer-profile-form-grid">
              {inputField('full_name')}{inputField('organization')}
              <Field label="Email address"><input type="email" value={email} readOnly /></Field>
              {inputField('phone_number')}{inputField('job_title')}{inputField('organization_address')}{inputField('availability')}
            </div>
            <Field label={collaboratorProfileFields.expertise[0]} error={fieldErrors.expertise}>
              <textarea className="organized-textarea" rows={4} maxLength={5000} value={profile.expertise} onChange={event => updateField('expertise', event.target.value)} />
            </Field>
          </fieldset>
        </Card>
        <div className="sticky-actions align-right lecturer-profile-actions">
          <button type="button" className="secondary-btn" disabled={saving} onClick={() => setCurrentPage('collaboratorProposals')}>Cancel</button>
          <button type="submit" className="primary-btn" disabled={loading || Boolean(loadError) || saving}>{saving ? 'Saving...' : 'Save Profile'}</button>
        </div>
      </form>
      <aside className="student-profile-sidebar lecturer-profile-sidebar">
        <ProfilePhotoEditor api={collaboratorProfileApi} currentUser={currentUser} name={profile.full_name || `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim()} onMessage={setMessage} onError={setError} />
      </aside>
    </div>
  </div>;
}
