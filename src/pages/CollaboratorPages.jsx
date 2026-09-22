import { useEffect, useState } from 'react';
import { Breadcrumb, Card, Field, PageHeader, SectionTitle } from '../components/UI.jsx';
import { collaboratorProgressApi } from '../services/api.js';

function formatProgressDate(value) {
  if (!value) return 'Pending';
  return new Intl.DateTimeFormat('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

export function CollaboratorProposals() {
  const [progress, setProgress] = useState({
    summary: { total_projects: 0, in_progress: 0, completed: 0, not_started: 0 },
    projects: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    collaboratorProgressApi.getMyProjects()
      .then((data) => {
        if (active) setProgress(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Unable to load project progress.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="project-browser-page collaborator-progress-page">
      <section className="project-browser-hero compact-project-hero">
        <div className="project-browser-hero-inner">
          <h1>Project Progress</h1>
          <p>Semester 2, 2025/2026</p>
          <span><Breadcrumb>Collaborator • Progress Tracking</Breadcrumb></span>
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

        <Card className="collaborator-projects-card">
          <SectionTitle
            title="My related projects"
            subtitle="Progress is updated automatically when a student submits a project milestone."
          />

          {loading && <div className="collaborator-progress-state">Loading project progress…</div>}
          {!loading && error && <div className="collaborator-progress-state error">{error}</div>}
          {!loading && !error && progress.projects.length === 0 && (
            <div className="collaborator-progress-state">
              <strong>No related projects yet</strong>
              <p>Projects appear here after the coordinator approves a student's request using your account email.</p>
            </div>
          )}

          {!loading && !error && progress.projects.length > 0 && (
            <div className="collaborator-project-list">
              {progress.projects.map((project) => (
                <article className="collaborator-project-progress" key={project.project_allocation_id}>
                  <div className="collaborator-project-heading">
                    <h3>{project.project_title}</h3>
                    <span className={'collaborator-project-status ' + project.overall_status.toLowerCase().replace(' ', '-')}>
                      {project.overall_status}
                    </span>
                  </div>

                  <dl className="collaborator-project-contacts" aria-label="Project contacts">
                    <div className="collaborator-project-contact">
                      <dt>Student</dt>
                      <dd>
                        <span className="collaborator-contact-name">
                          {project.student_name}
                          {project.matric_number && <span className="collaborator-contact-matric"> ({project.matric_number})</span>}
                        </span>
                        {project.student_email ? <a href={'mailto:' + project.student_email}>{project.student_email}</a> : <span className="collaborator-contact-unavailable">Email not available</span>}
                      </dd>
                    </div>
                    <div className="collaborator-project-contact">
                      <dt>Supervisor</dt>
                      <dd>
                        <span className="collaborator-contact-name">{project.supervisor_name || 'Not assigned'}</span>
                        {project.supervisor_email ? <a href={'mailto:' + project.supervisor_email}>{project.supervisor_email}</a> : <span className="collaborator-contact-unavailable">Email not available</span>}
                      </dd>
                    </div>
                  </dl>

                  <div className="collaborator-progress-line">
                    <div>
                      <span>Submission progress</span>
                      <strong>{project.submitted_count} of {project.total_milestones} submitted</strong>
                    </div>
                    <strong>{project.progress_percentage}%</strong>
                  </div>
                  <div
                    className="collaborator-progress-track"
                    role="progressbar"
                    aria-label="Submission progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={project.progress_percentage}
                    aria-valuetext={project.submitted_count + ' of ' + project.total_milestones + ' milestones submitted'}
                  >
                    <span style={{ width: project.progress_percentage + '%' }} />
                  </div>

                  <ul className="collaborator-milestone-list" aria-label="Project milestones">
                    {project.milestones.map((milestone) => (
                      <li className={'collaborator-milestone ' + (milestone.is_submitted ? 'submitted' : '')} key={milestone.type}>
                        <span className="collaborator-milestone-icon" aria-hidden="true">{milestone.is_submitted ? '✓' : '○'}</span>
                        <div>
                          <strong>{milestone.label}</strong>
                          <span>
                            {milestone.is_submitted && milestone.submitted_at && <span className="sr-only">Submitted </span>}
                            {milestone.is_submitted ? (milestone.submitted_at ? formatProgressDate(milestone.submitted_at) : 'Submitted') : 'Pending'}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}

export function CollaboratorProfile({ setCurrentPage }) {
  const [profile, setProfile] = useState({
    fullName: 'Low En Dong',
    organization: 'Industry Collaboration Partner',
    email: 'lowendong@gmail.com',
    phone: '+60 12-345 6789',
    role: 'Collaborator',
    availability: 'Tue & Thu, 3:00 PM – 5:00 PM',
    location: 'Remote / External Partner',
    expertise: 'Software system development, requirement analysis, dashboard review, and project feedback.',
    collaborationRole: 'Provide feedback on student progress, review project submissions, and support project evaluation.',
    notes: 'Prefer projects with clear scope, realistic timeline, and measurable outcomes.',
  });

  const updateProfile = (field, value) => setProfile((current) => ({ ...current, [field]: value }));

  return (
    <div className="page-stack collaborator-profile-page">
      <PageHeader
        eyebrow="Collaborator Profile"
        title="My collaborator profile"
        description="Edit the profile information used for collaboration feedback and project review."
        backAction={<button className="secondary-btn back-inline-btn back-only-btn" onClick={() => setCurrentPage('collaboratorProposals')}>←</button>}
      />

      <div className="collaborator-profile-page-clean">
        <div className="collaborator-profile-layout-clean">
        <Card className="collaborator-profile-side-clean">
          <div className="collaborator-profile-avatar-clean">LE</div>
          <h2>{profile.fullName}</h2>
          <p>Industry Collaborator</p>
          <div className="profile-side-line"><span>✉</span><strong>{profile.email}</strong></div>
          <div className="profile-side-line"><span>◎</span><strong>{profile.location}</strong></div>
          <div className="profile-side-line"><span>♧</span><strong>{profile.role}</strong></div>
          <button className="secondary-btn full">▧ Edit Photo</button>
        </Card>

        <Card className="collaborator-profile-form-clean">
          <div className="collaborator-profile-save-row">
            <button className="primary-btn">▣ Save Profile</button>
          </div>

          <div className="profile-form-section-clean">
            <h3>1. Basic Information</h3>
            <div className="form-grid two">
              <Field label="Full Name">
                <input value={profile.fullName} onChange={(event) => updateProfile('fullName', event.target.value)} />
              </Field>
              <Field label="Email Address">
                <input value={profile.email} onChange={(event) => updateProfile('email', event.target.value)} />
              </Field>
              <Field label="Phone Number">
                <input value={profile.phone} onChange={(event) => updateProfile('phone', event.target.value)} />
              </Field>
              <Field label="Organization">
                <input value={profile.organization} onChange={(event) => updateProfile('organization', event.target.value)} />
              </Field>
              <Field label="Role">
                <input value={profile.role} onChange={(event) => updateProfile('role', event.target.value)} />
              </Field>
              <Field label="Availability">
                <input value={profile.availability} onChange={(event) => updateProfile('availability', event.target.value)} />
              </Field>
            </div>
          </div>

          <div className="profile-form-section-clean">
            <h3>2. Collaboration Details</h3>
            <div className="form-grid two">
              <Field label="Expertise Area">
                <textarea value={profile.expertise} onChange={(event) => updateProfile('expertise', event.target.value)} />
              </Field>
              <Field label="Collaboration Role">
                <textarea value={profile.collaborationRole} onChange={(event) => updateProfile('collaborationRole', event.target.value)} />
              </Field>
            </div>
          </div>

          <div className="profile-form-section-clean">
            <h3>3. Additional Notes <span>(Optional)</span></h3>
            <Field label="">
              <textarea value={profile.notes} onChange={(event) => updateProfile('notes', event.target.value)} />
            </Field>
          </div>
        </Card>
        </div>
      </div>
    </div>
  );
}
