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
  const [fieldErrors, setFieldErrors] = useState({});
  const [files, setFiles] = useState([]);
  const [fileTitle, setFileTitle] = useState('');
  const [visibility, setVisibility] = useState('Students');
  const [selectedFile, setSelectedFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [viewingId, setViewingId] = useState(null);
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
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('');
      (nextErrors.title ? fileTitleRef : fileInputRef).current?.focus();
      return;
    }

    try {
      setPublishing(true);
      setError('');
      setSuccess('');
      await templateFileApi.upload(fileTitle.trim(), visibility, selectedFile);
      setFileTitle('');
      setVisibility('Students');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadFiles();
      setSuccess(`File published successfully. Visible to ${visibility.toLowerCase()}.`);
    } catch (uploadError) {
      const inputErrors = getApiFieldErrors(uploadError, { title: 'title', file: 'file', visibility: 'visibility' });
      if (uploadError.status === 400 && /file|format/i.test(uploadError.message)) inputErrors.file = uploadError.message;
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

  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Files Upload"
        breadcrumb="⌂ FYP Coordinator • Upload Files"
      />
      <section className="project-browser-content coordinator-module-content">
        <Card className="file-upload-card coordinator-file-upload-clean-card">
          <SectionTitle title="Upload new file" />
          {error && <div className="form-alert error">{error}</div>}
          {success && <div className="form-alert success">{success}</div>}
          <Field label="File title" error={fieldErrors.title}>
            <input ref={fileTitleRef} value={fileTitle} onChange={(event) => {
              setFileTitle(event.target.value);
              if (event.target.value.trim()) setFieldErrors(current => ({ ...current, title: '' }));
            }} placeholder="Example: Final Report Template 2026" />
          </Field>
          <Field label="Upload file" error={fieldErrors.file}>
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
          <Field label="Visible to" error={fieldErrors.visibility}>
            <select value={visibility} onChange={(event) => { setVisibility(event.target.value); setFieldErrors(current => ({ ...current, visibility: '' })); }}>
              <option value="Students">Students</option>
              <option value="Lecturers">Lecturers</option>
              <option value="Students & Lecturers">Students & Lecturers</option>
            </select>
          </Field>
          <div className="sticky-actions align-right">
            <button
              type="button"
              className="primary-btn"
              disabled={publishing}
              onClick={addFile}
            >
              {publishing ? 'Publishing...' : 'Publish'}
            </button>
          </div>
        </Card>
        <Card className="coordinator-files-table-card">
          <SectionTitle title="Uploaded files" />
          <Table
            columns={['No', 'File', 'Uploaded On', 'Visible To']}
            rows={files}
            renderRow={(file, index) => {
              const uploaded = formatUploadedDateTime(file.uploaded_at);
              return (
                <tr key={file.id}>
                  <td>{index + 1}</td>
                  <td>
                    <button
                      type="button"
                      className="template-link coordinator-file-name"
                      disabled={viewingId === file.id}
                      onClick={() => viewFile(file)}
                    >
                      {viewingId === file.id ? 'Opening...' : file.title}
                    </button>
                    <span className="table-subtext">{file.original_filename}</span>
                  </td>
                  <td><span>{uploaded.date}</span><span className="table-subtext">{uploaded.time}</span></td>
                  <td><Badge tone="green">{file.visibility || 'Students'}</Badge></td>
                </tr>
              );
            }}
          />
          {loading && <p className="empty-note">Loading uploaded files...</p>}
          {!loading && files.length === 0 && <p className="empty-note">No file has been uploaded yet.</p>}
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
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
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
    if (publishing) return;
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

      if (editingId) {
        await announcementApi.update(editingId, payload);
        setSuccess('Announcement updated successfully.');
      } else {
        await announcementApi.create(payload);
        setSuccess('Announcement published successfully.');
      }

      setEditingId(null);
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

  function editAnnouncement(announcement) {
    setFieldErrors({});
    setEditingId(announcement.id);
    setForm({
      title: announcement.title,
      audience: announcement.audience,
      message: announcement.message,
    });
    setError('');
    setSuccess('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setFieldErrors({});
    setEditingId(null);
    setForm({ title: '', audience: 'All Department', message: '' });
    setError('');
  }

  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Announcement"
        breadcrumb="⌂ FYP Coordinator • Announcements"
      />
      <section className="project-browser-content coordinator-module-content">
        <Card className="announcement-editor-card">
          <SectionTitle title={editingId ? 'Edit announcement' : 'Create announcement'} />
          {error && <div className="form-alert error">{error}</div>}
          {success && <div className="form-alert success">{success}</div>}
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
                <option>Final Year Students</option>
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
            {editingId && <button type="button" className="secondary-btn" onClick={cancelEdit}>Cancel</button>}
            <button
              type="button"
              className="primary-btn"
              disabled={publishing}
              onClick={publishAnnouncement}
            >
              {publishing ? 'Saving...' : editingId ? 'Update Announcement' : 'Publish Announcement'}
            </button>
          </div>
        </Card>
        <Card>
          <SectionTitle title="Published announcements" />
          <Table
            columns={['Title', 'Audience', 'Date', 'Action']}
            rows={announcements}
            renderRow={(announcement) => (
              <tr key={announcement.id}>
                <td><span className="announcement-table-title">{announcement.title}</span></td>
                <td>{announcement.audience}</td>
                <td>{formatAnnouncementDate(announcement.created_at)}</td>
                <td><button type="button" className="secondary-btn small" onClick={() => editAnnouncement(announcement)}>Edit</button></td>
              </tr>
            )}
          />
          {loading && <p className="empty-note">Loading announcements...</p>}
          {!loading && announcements.length === 0 && <p className="empty-note">No announcement has been published yet.</p>}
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
