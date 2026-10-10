import TopicReviewPage from './TopicReviewPage.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { auditLog, pendingTitles, users } from '../data/mockData.js';
import { Breadcrumb, Badge, Card, Field, PageHeader, ScoreRing, SectionTitle, StatCard, StatusPill, Table } from '../components/UI.jsx';
import { announcementApi, fypTitleApi, templateFileApi } from '../services/api';
import { focusFirstInvalid, getApiFieldErrors } from '../services/formValidation.js';

function uploadRequirement(file) {
  if (!file) return 'Choose a file to upload.';
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt', '.zip'].includes(extension)) return 'Choose a PDF, DOC, DOCX, PPT, PPTX, XLS, XLSX, TXT, or ZIP file.';
  if (!file.size) return 'Choose a file that is not empty.';
  if (file.size > 25 * 1024 * 1024) return 'File size cannot exceed 25 MB.';
  return '';
}

const fileAudiences = ['Students', 'Lecturers', 'Collaborators'];
const fileAudienceLabel = role => role === 'Lecturers' ? 'Supervisors' : role;

function CoordinatorHeroHeader({ eyebrow, title, description, breadcrumb, action, backAction, inlineBackWithTitle = false }) {
  return (
    <section className="project-browser-hero compact-project-hero coordinator-module-hero">
      <div className={`project-browser-hero-inner coordinator-hero-inner${action ? ' hero-inner-with-action' : ''}`}>
        <div>
          {eyebrow && <p className="coordinator-hero-eyebrow">{eyebrow}</p>}
          {backAction && !inlineBackWithTitle && <div className="hero-back-row">{backAction}</div>}
          {inlineBackWithTitle ? (
            <div className="coordinator-title-with-back-row">
              {backAction}
              <h1>{title}</h1>
            </div>
          ) : (
            <h1>{title}</h1>
          )}
          {description && <p>{description}</p>}
          {breadcrumb && <span><Breadcrumb>{breadcrumb}</Breadcrumb></span>}
        </div>
        {action && <div className="coordinator-hero-action">{action}</div>}
      </div>
    </section>
  );
}

function ReviewDisplayField({ label, value, className = '', multiline = false }) {
  return (
    <div className={`review-display-field${multiline ? ' multiline' : ''}${className ? ` ${className}` : ''}`}>
      <span>{label}</span>
      {multiline ? <p>{value}</p> : <strong>{value}</strong>}
    </div>
  );
}

export { default as CoordinatorDashboard } from './CoordinatorDashboard.jsx';

export function TitleReviewPage({ routeParams = {} }) {
  return <TopicReviewPage projectId={routeParams.titleId} />;
}

export { default as DeadlinePage } from './DeadlinePage.jsx';

export function CoordinatorFilesPage() {
  const fileInputRef = useRef(null);
  const fileTitleRef = useRef(null);
  const visibilityInputRef = useRef(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [files, setFiles] = useState([]);
  const [fileTitle, setFileTitle] = useState('');
  const [visibleRoles, setVisibleRoles] = useState(['Students']);
  const visibility = fileAudiences.filter(role => visibleRoles.includes(role)).join(' & ');
  const [selectedFile, setSelectedFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [viewingId, setViewingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  function formatUploadedDateTime(value) {
    if (!value) return { date: '-', time: '-' };
    const timestamp = String(value);
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp);
    const date = new Date(hasTimezone ? timestamp : `${timestamp}Z`);
    if (Number.isNaN(date.getTime())) return { date: '-', time: '-' };

    return {
      date: date.toLocaleDateString('en-MY', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kuala_Lumpur',
      }),
      time: date.toLocaleTimeString('en-MY', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kuala_Lumpur',
      }),
    };
  }

  async function loadFiles() {
    try {
      setLoading(true);
      setError('');
      const data = await templateFileApi.list();
      setFiles(Array.isArray(data) ? data : []);
    } catch (loadError) {
      setError(loadError.message || 'Failed to load uploaded files.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFiles();
  }, []);

  async function addFile() {
    if (publishing) return;
    const nextErrors = {};
    if (!fileTitle.trim()) nextErrors.title = 'Enter a file title.';
    const fileRequirement = uploadRequirement(selectedFile);
    if (fileRequirement) nextErrors.file = fileRequirement;
    if (!visibleRoles.length) nextErrors.visibility = 'Select at least one audience.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('');
      (nextErrors.title ? fileTitleRef : nextErrors.file ? fileInputRef : visibilityInputRef).current?.focus();
      return;
    }

    try {
      setPublishing(true);
      setError('');
      setSuccess('');
      await templateFileApi.upload(fileTitle.trim(), visibility, selectedFile);
      setFileTitle('');
      setVisibleRoles(['Students']);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadFiles();
      setSuccess('Publish successfully.');
    } catch (uploadError) {
      const inputErrors = getApiFieldErrors(uploadError, { title: 'title', file: 'file', visibility: 'visibility' });
      if (uploadError.status === 400 && /file|format/i.test(uploadError.message)) inputErrors.file = uploadError.message;
      if (uploadError.status === 400 && /audience|visible to/i.test(uploadError.message)) inputErrors.visibility = uploadError.message;
      if (Object.keys(inputErrors).length) {
        setFieldErrors(inputErrors);
        focusFirstInvalid(document.querySelector('.file-upload-card'));
      } else setError(uploadError.message || 'Failed to publish file.');
    } finally {
      setPublishing(false);
    }
  }

  async function viewFile(file) {
    try {
      setViewingId(file.id);
      setError('');
      const blob = await templateFileApi.view(file.id);
      const viewUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = viewUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(viewUrl), 60000);
    } catch (viewError) {
      setError(viewError.message || 'Failed to open file.');
    } finally {
      setViewingId(null);
    }
  }

  async function deleteFile(file) {
    if (deletingId !== null || publishing || loading) return;
    try {
      setDeletingId(file.id);
      setDeleteError('');
      await templateFileApi.delete(file.id);
      setFiles(current => current.filter(item => item.id !== file.id));
    } catch (removeError) {
      setDeleteError(removeError.message || 'Failed to delete file.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Files Upload"
        breadcrumb="⌂ Files Upload"
      />
      <section className="project-browser-content coordinator-module-content">
        {success && <div className="form-alert success coordinator-file-publish-notice" role="status">{success}</div>}
        <Card className="file-upload-card coordinator-file-upload-clean-card">
          {error && <div className="form-alert error">{error}</div>}
          <Field label="Title" required error={fieldErrors.title}>
            <input ref={fileTitleRef} value={fileTitle} onChange={(event) => {
              setFileTitle(event.target.value);
              if (event.target.value.trim()) setFieldErrors(current => ({ ...current, title: '' }));
            }} placeholder="Example: Final Report Template 2026" />
          </Field>
          <Field label="Upload file" required error={fieldErrors.file}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip"
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                setSelectedFile(file);
                setFieldErrors(current => ({ ...current, file: file ? uploadRequirement(file) : current.file }));
              }}
            />
          </Field>
          <fieldset className={`file-visibility-field${fieldErrors.visibility ? ' field-invalid' : ''}`}>
            <legend>Visible to<span className="field-required-mark" aria-hidden="true"> *</span></legend>
            <div className="file-visibility-options">
              {fileAudiences.map((role, index) => (
                <label key={role}>
                  <input
                    ref={index === 0 ? visibilityInputRef : undefined}
                    type="checkbox"
                    checked={visibleRoles.includes(role)}
                    disabled={publishing}
                    aria-invalid={Boolean(fieldErrors.visibility)}
                    aria-describedby={fieldErrors.visibility ? 'file-visibility-error' : undefined}
                    onChange={event => {
                      const nextRoles = event.target.checked ? [...visibleRoles, role] : visibleRoles.filter(selected => selected !== role);
                      setVisibleRoles(nextRoles);
                      if (nextRoles.length) setFieldErrors(current => ({ ...current, visibility: '' }));
                    }}
                  />
                  <span>{fileAudienceLabel(role)}</span>
                </label>
              ))}
            </div>
            {fieldErrors.visibility && <small id="file-visibility-error" className="field-error" role="alert">{fieldErrors.visibility}</small>}
          </fieldset>
          <div className="sticky-actions align-right">
            <button
              type="button"
              className="primary-btn"
              disabled={publishing || deletingId !== null}
              onClick={addFile}
            >
              {publishing ? 'Publishing...' : 'Publish'}
            </button>
          </div>
        </Card>
        <Card className="coordinator-files-table-card">
          <SectionTitle title="Uploaded files" />
          {deleteError && <div className="form-alert error" role="alert">{deleteError}</div>}
          <Table
            columns={['No', 'File', 'Uploaded On', 'Visible To', 'Action']}
            rows={files}
            emptyMessage={loading ? 'Loading uploaded files...' : 'No file has been uploaded yet.'}
            renderRow={(file, index) => {
              const uploaded = formatUploadedDateTime(file.uploaded_at);
              return (
                <tr key={file.id}>
                  <td>{index + 1}</td>
                  <td>
                    <button
                      type="button"
                      className="template-link coordinator-file-name"
                      disabled={viewingId === file.id || deletingId === file.id}
                      onClick={() => viewFile(file)}
                    >
                      {viewingId === file.id ? 'Opening...' : file.title}
                    </button>
                    <span className="table-subtext">{file.original_filename}</span>
                  </td>
                  <td><span>{uploaded.date}</span><span className="table-subtext">{uploaded.time}</span></td>
                  <td>
                    <div className="coordinator-file-audiences">
                      {(file.visibility || 'Students').split(' & ').map(role => <Badge key={role} tone="gray">{fileAudienceLabel(role)}</Badge>)}
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="delete-title-icon-btn"
                      aria-label={`Delete ${file.title}`}
                      title={`Delete ${file.title}`}
                      aria-busy={deletingId === file.id}
                      disabled={deletingId !== null || publishing || loading || viewingId === file.id}
                      onClick={() => deleteFile(file)}
                    >
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10v6M14 10v6" />
                      </svg>
                    </button>
                  </td>
                </tr>
              );
            }}
          />
        </Card>
      </section>
    </div>
  );
}

export function CoordinatorAnnouncementsPage() {
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [form, setForm] = useState({ title: '', audience: 'All Department', message: '' });
  const [announcements, setAnnouncements] = useState([]);
  const [expandedAnnouncementId, setExpandedAnnouncementId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  function formatAnnouncementDate(value) {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? '-'
      : date.toLocaleString('en-MY', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Kuala_Lumpur',
        });
  }

  async function loadAnnouncements() {
    try {
      setLoading(true);
      setError('');
      const data = await announcementApi.listForCoordinator();
      setAnnouncements(Array.isArray(data) ? data : []);
    } catch (loadError) {
      setError(loadError.message || 'Failed to load announcements.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnnouncements();
  }, []);

  async function publishAnnouncement() {
    if (publishing || deletingId !== null) return;
    const nextErrors = {};
    if (!form.title.trim()) nextErrors.title = 'Enter an announcement title.';
    if (!form.message.trim()) nextErrors.message = 'Write an announcement message.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('');
      (nextErrors.title ? titleRef : messageRef).current?.focus();
      return;
    }

    try {
      setPublishing(true);
      setError('');
      setSuccess('');
      const payload = {
        title: form.title.trim(),
        audience: form.audience,
        message: form.message.trim(),
      };

      await announcementApi.create(payload);
      setSuccess('Announcement published successfully.');
      setForm({ title: '', audience: 'All Department', message: '' });
      await loadAnnouncements();
    } catch (publishError) {
      const inputErrors = getApiFieldErrors(publishError, { title: 'title', message: 'message', audience: 'audience' });
      if (Object.keys(inputErrors).length) {
        setFieldErrors(inputErrors);
        focusFirstInvalid(document.querySelector('.announcement-editor-card'));
      } else setError(publishError.message || 'Failed to publish announcement.');
    } finally {
      setPublishing(false);
    }
  }

  async function deleteAnnouncement(announcement) {
    if (deletingId !== null || publishing || loading) return;
    try {
      setDeletingId(announcement.id);
      setDeleteError('');
      setSuccess('');
      await announcementApi.delete(announcement.id);
      setAnnouncements(current => current.filter(item => item.id !== announcement.id));
      setExpandedAnnouncementId(current => current === announcement.id ? null : current);
      setSuccess('Announcement deleted successfully.');
    } catch (removeError) {
      setDeleteError(removeError.message || 'Failed to delete announcement.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Announcement"
        breadcrumb="⌂ FYP Coordinator • Announcements"
      />
      <section className="project-browser-content coordinator-module-content">
        {success && <div className="form-alert success coordinator-announcement-notice" role="status">{success}</div>}
        <Card className="announcement-editor-card">
          {error && <div className="form-alert error">{error}</div>}
          <div className="form-grid two">
            <Field label="Announcement title" error={fieldErrors.title}>
              <input ref={titleRef} value={form.title} onChange={(event) => {
                setForm({ ...form, title: event.target.value });
                if (event.target.value.trim()) setFieldErrors(current => ({ ...current, title: '' }));
              }} placeholder="Example: Student Ranking Reminder" />
            </Field>
            <Field label="Target audience" error={fieldErrors.audience}>
              <select value={form.audience} onChange={(event) => { setForm({ ...form, audience: event.target.value }); setFieldErrors(current => ({ ...current, audience: '' })); }}>
                <option>All Department</option>
                <option>Software Engineering</option>
                <option>Artificial Intelligence</option>
                <option>Information System</option>
                <option>Computer System & Network</option>
                <option>Multimedia</option>
              </select>
            </Field>
          </div>
          <Field label="Message" error={fieldErrors.message}>
            <textarea ref={messageRef} value={form.message} onChange={(event) => {
              setForm({ ...form, message: event.target.value });
              if (event.target.value.trim()) setFieldErrors(current => ({ ...current, message: '' }));
            }} placeholder="Write announcement message here." rows={5} />
          </Field>
          <div className="sticky-actions align-right">
            <button
              type="button"
              className="primary-btn"
              disabled={publishing || deletingId !== null}
              onClick={publishAnnouncement}
            >
              {publishing ? 'Saving...' : 'Publish'}
            </button>
          </div>
        </Card>
        <Card className="announcement-list-card">
          <SectionTitle title="Published announcements" />
          {deleteError && <div className="form-alert error" role="alert">{deleteError}</div>}
          <div className="deadline-table-wrap announcement-table-wrap">
            <table className="deadline-events-table announcement-events-table" aria-label="Published announcements">
              <thead><tr>
                <th scope="col" className="deadline-arrow-cell"><span className="sr-only">Message details</span></th>
                <th scope="col">Title</th>
                <th scope="col" className="announcement-audience-cell">Audience</th>
                <th scope="col" className="announcement-date-cell">Date</th>
                <th scope="col" className="deadline-delete-cell">Action</th>
              </tr></thead>
              {loading || announcements.length === 0 ? <tbody><tr><td colSpan={5} className="empty-table-message">
                {loading ? 'Loading announcements...' : 'No announcement has been published yet.'}
              </td></tr></tbody> : announcements.map(announcement => {
                const expanded = expandedAnnouncementId === announcement.id;
                return <tbody key={announcement.id} data-announcement-id={announcement.id}>
                  <tr className={`deadline-event-row announcement-event-row${expanded ? ' expanded' : ''}`}>
                    <td className="deadline-arrow-cell">
                      <button type="button" className="deadline-toggle" aria-expanded={expanded} aria-controls={`announcement-detail-${announcement.id}`}
                        aria-label={`${expanded ? 'Hide' : 'Show'} message for ${announcement.title}`} disabled={publishing || deletingId !== null || loading}
                        onClick={() => setExpandedAnnouncementId(expanded ? null : announcement.id)}>
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
                      </button>
                    </td>
                    <th scope="row" className="deadline-title-cell"><span className="announcement-table-title">{announcement.title}</span></th>
                    <td className="announcement-audience-cell">{announcement.audience === 'Final Year Students' ? 'All Department' : announcement.audience}</td>
                    <td className="announcement-date-cell">{formatAnnouncementDate(announcement.created_at)}</td>
                    <td className="deadline-delete-cell">
                      <button type="button" className="delete-title-icon-btn" aria-label={`Delete ${announcement.title}`} title={`Delete ${announcement.title}`}
                        aria-busy={deletingId === announcement.id} disabled={publishing || deletingId !== null || loading} onClick={() => deleteAnnouncement(announcement)}>
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10v6M14 10v6" /></svg>
                      </button>
                    </td>
                  </tr>
                  {expanded && <tr className="deadline-detail-row"><td colSpan={5}>
                    <div className="deadline-event-details announcement-message-details" id={`announcement-detail-${announcement.id}`}>
                      <p className="announcement-published-message">{announcement.message}</p>
                    </div>
                  </td></tr>}
                </tbody>;
              })}
            </table>
          </div>
        </Card>
      </section>
    </div>
  );
}

export { default as PanelAssignmentPage } from './PanelAssignmentPage.jsx';

export function UserAccountsPage() {
  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Users"
        breadcrumb="⌂ FYP Coordinator • Users"
        action={<button className="primary-btn">Add User</button>}
      />
      <section className="project-browser-content coordinator-module-content">
        <Card>
          <Table
            columns={['Name', 'Email', 'Role', 'Status', 'Action']}
            rows={users}
            renderRow={(user) => (
              <tr key={user.email}>
                <td><strong>{user.name}</strong></td>
                <td>{user.email}</td>
                <td><Badge tone="blue">{user.role}</Badge></td>
                <td><StatusPill status={user.status} /></td>
                <td><button className="secondary-btn small">Edit</button></td>
              </tr>
            )}
          />
        </Card>
      </section>
    </div>
  );
}

export function AdminDashboard({ setCurrentPage }) {
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="System Administration"
        title="Maintain accounts, settings, and system records"
        description="Admin view for technical maintenance, user account control, and audit trail monitoring."
        action={<button className="primary-btn" onClick={() => setCurrentPage('users')}>Manage Users</button>}
      />
      <div className="stats-grid four">
        <StatCard label="Active users" value="184" helper="All roles" tone="blue" />
        <StatCard label="Pending collaborators" value="2" helper="Need verification" tone="amber" />
        <StatCard label="System records" value="1,246" helper="Audit entries" tone="purple" />
        <StatCard label="Storage usage" value="38%" helper="Document uploads" tone="green" />
      </div>
      <RecordsPage compact />
    </div>
  );
}

export function RecordsPage({ compact = false }) {
  return (
    <Card>
      {!compact && <PageHeader eyebrow="Audit Trail" title="System records" description="Important actions are recorded to improve transparency and traceability." />}
      <Table
        columns={['Action', 'Actor', 'Module', 'Date']}
        rows={auditLog}
        renderRow={(log) => (
          <tr key={`${log.action}-${log.date}`}>
            <td><strong>{log.action}</strong></td>
            <td>{log.actor}</td>
            <td>{log.module}</td>
            <td>{log.date}</td>
          </tr>
        )}
      />
    </Card>
  );
}
