import { useEffect, useMemo, useRef, useState } from 'react';
import { auditLog, pendingTitles, users } from '../data/mockData.js';
import { Badge, Card, Field, PageHeader, ScoreRing, SectionTitle, StatCard, StatusPill, Table } from '../components/UI.jsx';
import { announcementApi, deadlineApi, fypTitleApi, panelApi, templateFileApi } from '../services/api';

function panelStatusTone(status) {
  if (status === 'Ready' || status === 'Published') return 'green';
  if (status === 'Needs review') return 'amber';
  return 'gray';
}

function formatDate(dateString) {
  if (!dateString) return 'Not selected';
  const date = new Date(`${dateString}T00:00:00`);
  return date.toLocaleDateString('en-MY', { day: '2-digit', month: 'short', year: 'numeric' });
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
          {breadcrumb && <span>{breadcrumb}</span>}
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

export function CoordinatorDashboard({ setCurrentPage }) {
  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Dashboard"
        breadcrumb="⌂ FYP Coordinator • Dashboard"
      />
      <section className="project-browser-content coordinator-module-content">
        <div className="stats-grid four coordinator-stats-grid">
          <StatCard label="Pending title review" value="3" helper="Need decision" tone="amber" />
          <StatCard label="Approved titles" value="42" helper="Published to students" tone="green" />
          <StatCard label="Files uploaded" value="8" helper="Visible in student template page" tone="blue" />
          <StatCard label="Panels assigned" value="27" helper="Monitoring and viva" tone="purple" />
        </div>
        <div className="two-column coordinator-dashboard-grid">
          <Card>
            <SectionTitle title="Coordinator tasks" />
            <div className="coordinator-action-list">
              <button onClick={() => setCurrentPage('titleReview')}>
                <span>Title Review</span>
                <strong>Approve, reject, or review duplicate title risk.</strong>
              </button>
              <button onClick={() => setCurrentPage('deadlines')}>
                <span>Deadline</span>
                <strong>Choose dates and publish important deadlines.</strong>
              </button>
              <button onClick={() => setCurrentPage('coordinatorFiles')}>
                <span>Upload Files</span>
                <strong>Upload templates and briefing materials for students.</strong>
              </button>
              <button onClick={() => setCurrentPage('coordinatorAnnouncements')}>
                <span>Announcements</span>
                <strong>Post updates that appear on the student dashboard.</strong>
              </button>
              <button onClick={() => setCurrentPage('panelAssignment')}>
                <span>Panel Assignment</span>
                <strong>Assign monitoring and viva panels to each project.</strong>
              </button>
            </div>
          </Card>
          <Card>
            <SectionTitle title="Recent records" />
            <div className="audit-list compact">
              {auditLog.map((log) => (
                <div key={`${log.action}-${log.date}`}>
                  <strong>{log.action}</strong>
                  <span>{log.actor} • {log.module} • {log.date}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
}

export function TitleReviewPage() {
  const [submittedTitles, setSubmittedTitles] = useState([]);
  const [selectedTitle, setSelectedTitle] = useState(null);

  function convertSubmittedTitle(title) {
    return {
      id: title.id,
      title: title.title,
      supervisor: title.lecturer_name || 'Unknown Lecturer',
      submitted: title.submitted_at
        ? new Date(title.submitted_at).toLocaleDateString()
        : '-',
      similarity: title.similarity_score ?? 0,
      duplicateRisk: title.duplicate_risk || 'Low',

      requiredSkills: title.required_skills || '',
      preferredSkills: title.preferred_skills || '',
      potentialCollaborator: title.potential_collaborator || '',
      tools: title.tools || '',
      prerequisiteCourses: title.prerequisite_courses || '',
      description: title.description || '',
      expectedOutcome: title.expected_outcome || '',
      quota: title.quota || 2,
      allocated: title.allocated_count || 0,
    };
  }

  async function loadSubmittedTitles() {
    try {
      const data = await fypTitleApi.getSubmittedTitles();
      const converted = data.map(convertSubmittedTitle);
      setSubmittedTitles(converted);
    } catch (error) {
      alert(error.message || 'Failed to load submitted titles.');
    }
  }

  useEffect(() => {
    loadSubmittedTitles();
  }, []);

  async function handleApproveTitle(titleId) {
    try {
      await fypTitleApi.approveTitle(titleId);

      alert('Title approved successfully.');

      setSelectedTitle(null);
      await loadSubmittedTitles();
    } catch (error) {
      alert(error.message || 'Failed to approve title.');
    }
  }

  async function handleRejectTitle(titleId) {
    const reason = window.prompt('Enter rejection reason:') || '';

    try {
      await fypTitleApi.rejectTitle(titleId, reason);

      alert('Title rejected successfully.');

      setSelectedTitle(null);
      await loadSubmittedTitles();
    } catch (error) {
      alert(error.message || 'Failed to reject title.');
    }
  }

  if (selectedTitle) {
    return (
      <div className="project-browser-page coordinator-module-page">
        <CoordinatorHeroHeader
          title="Title Review"
          breadcrumb="⌂ FYP Coordinator • Title Review"
          backAction={
            <button
              type="button"
              className="secondary-btn back-inline-btn back-only-btn"
              onClick={() => setSelectedTitle(null)}
            >
              ←
            </button>
          }
          inlineBackWithTitle
        />

        <section className="project-browser-content coordinator-module-content">
          <div className="two-column wide-left">
            <Card className="coordinator-review-detail-card">
              <SectionTitle title="Project title details" />

              <div className="review-info-grid readonly-review-grid coordinator-review-form-grid">
                <ReviewDisplayField
                  className="full-span project-title-full-row"
                  label="Project title"
                  value={selectedTitle.title}
                />
              </div>

              <div className="review-info-grid coordinator-submission-info-grid">
                <ReviewDisplayField label="Review ID" value={selectedTitle.id} />
                <ReviewDisplayField label="Supervisor" value={selectedTitle.supervisor} />
                <ReviewDisplayField label="Submitted on" value={selectedTitle.submitted} />
                <ReviewDisplayField label="Duplicate risk" value={selectedTitle.duplicateRisk} />
              </div>

              <div className="review-info-grid readonly-review-grid coordinator-review-form-grid">
                <ReviewDisplayField
                  label="No of Student"
                  value={`${selectedTitle.allocated} / ${selectedTitle.quota}`}
                />

                <ReviewDisplayField
                  label="Required skills"
                  value={selectedTitle.requiredSkills || '-'}
                />

                <ReviewDisplayField
                  label="Preferred skills"
                  value={selectedTitle.preferredSkills || '-'}
                />

                <ReviewDisplayField
                  label="Potential collaborator"
                  value={selectedTitle.potentialCollaborator || '-'}
                />

                <ReviewDisplayField
                  label="Tools"
                  value={selectedTitle.tools || '-'}
                />

                <ReviewDisplayField
                  className="full-span"
                  label="Prerequisite courses"
                  value={selectedTitle.prerequisiteCourses || '-'}
                />

                <ReviewDisplayField
                  className="full-span"
                  label="Project description"
                  value={selectedTitle.description || '-'}
                  multiline
                />

                <ReviewDisplayField
                  className="full-span"
                  label="Expected outcome"
                  value={selectedTitle.expectedOutcome || '-'}
                  multiline
                />
              </div>
            </Card>

            <Card className="duplicate-review-card">
              <SectionTitle title="Duplicate / similarity checking" />

              <div className="duplicate-score-panel">
                <ScoreRing value={selectedTitle.similarity} />
                <div>
                  <span className="duplicate-score-text">
                    {selectedTitle.similarity}% similarity
                  </span>
                  <p>
                    {selectedTitle.duplicateRisk} duplicate risk based on title wording and related project scope.
                  </p>
                </div>
              </div>

              <div className="student-review-block">
                <strong>Similar title note</strong>
                <p>
                  {selectedTitle.similarity > 35
                    ? 'A similar title may exist in previous semesters. Coordinator may request the lecturer to refine the scope before approving.'
                    : 'No major duplicate issue found. Title can be approved if scope is clear and suitable.'}
                </p>
              </div>

              <div className="sticky-actions align-right">
                <button
                  type="button"
                  className="danger-btn"
                  onClick={() => handleRejectTitle(selectedTitle.id)}
                >
                  Reject
                </button>

                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => handleApproveTitle(selectedTitle.id)}
                >
                  Approve
                </button>
              </div>
            </Card>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Submitted FYP Titles"
        breadcrumb="⌂ FYP Coordinator • Title Review"
      />

      <section className="project-browser-content coordinator-module-content">
        <Card className="coordinator-title-review-table-card">
          <Table
            columns={['Title', 'Supervisor', 'Submitted', 'Similarity', 'Duplicate Risk', 'Action', '']}
            rows={submittedTitles}
            renderRow={(title) => (
              <tr key={title.id}>
                <td>
                  <button
                    type="button"
                    className="table-link-name"
                    onClick={() => setSelectedTitle(title)}
                  >
                    {title.title}
                  </button>
                </td>

                <td>{title.supervisor}</td>

                <td>{title.submitted}</td>

                <td>
                  <ScoreRing value={title.similarity} />
                </td>

                <td>
                  <Badge
                    tone={
                      title.duplicateRisk === 'High'
                        ? 'red'
                        : title.duplicateRisk === 'Medium'
                          ? 'orange'
                          : 'blue'
                    }
                  >
                    {title.duplicateRisk}
                  </Badge>
                </td>

                <td>
                  <div className="coordinator-title-action-row">
                    <button
                      type="button"
                      className="primary-btn small"
                      onClick={() => handleApproveTitle(title.id)}
                    >
                      Approve
                    </button>

                    <button
                      type="button"
                      className="reject-btn small"
                      onClick={() => handleRejectTitle(title.id)}
                    >
                      Reject
                    </button>
                  </div>
                </td>

                <td className="coordinator-row-arrow-cell">
                  <button
                    type="button"
                    className="row-arrow-btn coordinator-review-arrow"
                    onClick={() => setSelectedTitle(title)}
                    aria-label={`Review ${title.title}`}
                  >
                    ›
                  </button>
                </td>
              </tr>
            )}
          />
        </Card>
      </section>
    </div>
  );
}

export function DeadlinePage() {
  const [deadlineRows, setDeadlineRows] = useState([]);
  const [newEvent, setNewEvent] = useState({ title: '', hasDeadline: true, deadlineDate: '' });
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  function toEditableDeadline(item) {
    return {
      ...item,
      hasDeadline: Boolean(item.deadline_date),
      selectedDate: item.deadline_date || '',
    };
  }

  async function loadDeadlines() {
    try {
      setLoading(true);
      setError('');
      const data = await deadlineApi.listForCoordinator();
      setDeadlineRows((Array.isArray(data) ? data : []).map(toEditableDeadline));
    } catch (loadError) {
      setError(loadError.message || 'Failed to load deadline events.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDeadlines();
  }, []);

  function updateRow(deadlineId, changes) {
    setDeadlineRows((rows) => rows.map((item) => (item.id === deadlineId ? { ...item, ...changes } : item)));
  }

  async function addEvent() {
    const title = newEvent.title.trim();
    if (!title) {
      setError('Please enter an event title.');
      return;
    }
    if (newEvent.hasDeadline && !newEvent.deadlineDate) {
      setError('Please select a deadline or turn off Set deadline.');
      return;
    }

    try {
      setCreating(true);
      setError('');
      setSuccess('');
      await deadlineApi.create({
        title,
        deadline_date: newEvent.hasDeadline ? newEvent.deadlineDate : null,
      });
      setNewEvent({ title: '', hasDeadline: true, deadlineDate: '' });
      setSuccess('Deadline event added successfully.');
      await loadDeadlines();
    } catch (createError) {
      setError(createError.message || 'Failed to add deadline event.');
    } finally {
      setCreating(false);
    }
  }

  async function saveDeadline(deadline) {
    if (deadline.hasDeadline && !deadline.selectedDate) {
      setError('Please select a deadline or turn off Set deadline.');
      return;
    }

    try {
      setSavingId(deadline.id);
      setError('');
      setSuccess('');
      const saved = await deadlineApi.update(deadline.id, {
        title: deadline.title,
        deadline_date: deadline.hasDeadline ? deadline.selectedDate : null,
      });
      updateRow(deadline.id, toEditableDeadline(saved));
      setSuccess(deadline.hasDeadline ? 'Deadline saved successfully.' : 'Deadline cleared successfully.');
    } catch (saveError) {
      setError(saveError.message || 'Failed to save deadline.');
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="project-browser-page coordinator-module-page">
      <CoordinatorHeroHeader
        title="Deadline"
        breadcrumb="⌂ FYP Coordinator • Deadlines"
      />
      <section className="project-browser-content coordinator-module-content">
        <Card className="deadline-picker-card deadline-create-card">
          <SectionTitle title="Add new event" />
          {error && <div className="form-alert error">{error}</div>}
          {success && <div className="form-alert success">{success}</div>}
          <div className="deadline-create-grid">
            <Field label="Event title">
              <input
                type="text"
                value={newEvent.title}
                placeholder="Example: Final Report Submission"
                onChange={(event) => setNewEvent((current) => ({ ...current, title: event.target.value }))}
              />
            </Field>
            <label className="deadline-option">
              <input
                type="checkbox"
                checked={newEvent.hasDeadline}
                onChange={(event) => setNewEvent((current) => ({ ...current, hasDeadline: event.target.checked }))}
              />
              <span>Set deadline</span>
            </label>
            <Field label="Deadline date">
              <input
                type="date"
                value={newEvent.deadlineDate}
                disabled={!newEvent.hasDeadline}
                onChange={(event) => setNewEvent((current) => ({ ...current, deadlineDate: event.target.value }))}
              />
            </Field>
            <button type="button" className="primary-btn deadline-add-btn" disabled={creating} onClick={addEvent}>
              {creating ? 'Adding...' : 'Add Event'}
            </button>
          </div>
        </Card>
        <Card className="deadline-picker-card">
          <SectionTitle title="Deadline events" />
          <div className="coordinator-deadline-grid">
            {deadlineRows.map((deadline) => (
              <div key={deadline.id} className="deadline-picker-row">
                <Field label={deadline.title}>
                  <input
                    type="date"
                    value={deadline.selectedDate}
                    disabled={!deadline.hasDeadline}
                    onChange={(event) => updateRow(deadline.id, { selectedDate: event.target.value })}
                  />
                </Field>
                <div className="selected-deadline-display">
                  <label className="deadline-option">
                    <input
                      type="checkbox"
                      checked={deadline.hasDeadline}
                      onChange={(event) => updateRow(deadline.id, { hasDeadline: event.target.checked })}
                    />
                    <span>Set deadline</span>
                  </label>
                  <span className="selected-deadline-value">
                    {deadline.hasDeadline && deadline.selectedDate ? formatDate(deadline.selectedDate) : 'No deadline set'}
                  </span>
                </div>
                <button
                  type="button"
                  className="primary-btn small deadline-save-btn"
                  disabled={savingId === deadline.id}
                  onClick={() => saveDeadline(deadline)}
                >
                  {savingId === deadline.id ? 'Saving...' : 'Save'}
                </button>
              </div>
            ))}
            {loading && <p className="empty-note">Loading deadline events...</p>}
            {!loading && deadlineRows.length === 0 && <p className="empty-note">No deadline event has been added yet.</p>}
          </div>
        </Card>
      </section>
    </div>
  );
}

export function CoordinatorFilesPage() {
  const fileInputRef = useRef(null);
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
    if (!fileTitle.trim() || !selectedFile || publishing) {
      setError('Enter a file title and choose a file before publishing.');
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
      setError(uploadError.message || 'Failed to publish file.');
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
          <Field label="File title">
            <input value={fileTitle} onChange={(event) => setFileTitle(event.target.value)} placeholder="Example: Final Report Template 2026" />
          </Field>
          <Field label="Upload file">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip"
              onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
            />
          </Field>
          <Field label="Visible to">
            <select value={visibility} onChange={(event) => setVisibility(event.target.value)}>
              <option value="Students">Students</option>
              <option value="Lecturers">Lecturers</option>
              <option value="Students & Lecturers">Students & Lecturers</option>
            </select>
          </Field>
          <div className="sticky-actions align-right">
            <button
              type="button"
              className="primary-btn"
              disabled={!fileTitle.trim() || !selectedFile || publishing}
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
    if (!form.title.trim() || !form.message.trim() || publishing) {
      setError('Enter an announcement title and message.');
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
      setError(publishError.message || 'Failed to publish announcement.');
    } finally {
      setPublishing(false);
    }
  }

  function editAnnouncement(announcement) {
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
            <Field label="Announcement title">
              <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Example: Student Ranking Reminder" />
            </Field>
            <Field label="Target audience">
              <select value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })}>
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
          <Field label="Message">
            <textarea value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} placeholder="Write announcement message here." rows={5} />
          </Field>
          <div className="sticky-actions align-right">
            {editingId && <button type="button" className="secondary-btn" onClick={cancelEdit}>Cancel</button>}
            <button
              type="button"
              className="primary-btn"
              disabled={!form.title.trim() || !form.message.trim() || publishing}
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

export function PanelAssignmentPage() {
  const [rows, setRows] = useState([]);
  const [panelLecturers, setPanelLecturers] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All assignments');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState('success');
  const [isPublished, setIsPublished] = useState(false);
  const [hasPublishedAssignments, setHasPublishedAssignments] = useState(false);
  const [localEdits, setLocalEdits] = useState({});
  const [validationIssues, setValidationIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workingAction, setWorkingAction] = useState('');
  const selected = rows.find((row) => row.id === selectedId) || rows[0] || null;
  const selectedPanelIds = selected ? localEdits[selected.assignmentId] || selected.panelIds : [];
  const unsavedCount = Object.keys(localEdits).length;
  const hasLocalEdits = unsavedCount > 0;

  function applyPanelState(data) {
    const nextRows = (data.assignments || []).map((assignment) => ({
      id: `project-${assignment.project_allocation_id}`,
      assignmentId: assignment.id,
      projectAllocationId: assignment.project_allocation_id,
      matricNo: assignment.matric_number || '-',
      title: assignment.project_title,
      student: assignment.student_name,
      area: assignment.project_area || 'Unspecified department',
      supervisor: assignment.supervisor_name,
      supervisorId: assignment.supervisor_user_id,
      panelIds: [assignment.panel_one_user_id, assignment.panel_two_user_id],
      panels: [assignment.panel_one_name, assignment.panel_two_name].filter(Boolean),
      status: ({
        ready: 'Ready',
        needs_review: 'Needs review',
        published: 'Published',
        unassigned: 'Unassigned',
      })[assignment.status] || assignment.status,
    }));
    const nextLecturers = (data.lecturers || []).map((lecturer) => ({
      id: lecturer.user_id,
      name: lecturer.name,
      area: lecturer.department || lecturer.area,
      capacity: lecturer.max_panel_load,
      assigned: lecturer.assigned_count,
      isAvailable: lecturer.is_available,
    }));

    setRows(nextRows);
    setPanelLecturers(nextLecturers);
    setValidationIssues(data.issues || []);
    setIsPublished(Boolean(data.is_published));
    setHasPublishedAssignments(Boolean(data.has_published_assignments ?? data.is_published));
    setSelectedId((current) => (
      nextRows.some((row) => row.id === current) ? current : nextRows[0]?.id || null
    ));
  }

  async function loadPanelState() {
    setLoading(true);
    try {
      applyPanelState(await panelApi.getCoordinatorAssignments());
    } catch (error) {
      setNoticeTone('warning');
      setNotice(error.message || 'Failed to load panel assignments.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPanelState();
  }, []);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesSearch = !query || [row.student, row.matricNo, row.title, row.supervisor]
        .some((value) => String(value || '').toLowerCase().includes(query));
      const matchesStatus = statusFilter === 'All assignments' || row.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [rows, search, statusFilter]);

  const reviewCount = rows.filter((row) => row.status === 'Needs review').length;
  const workload = panelLecturers;

  async function generateAssignments() {
    if (hasPublishedAssignments || hasLocalEdits || workingAction) return;
    setWorkingAction('generate');
    try {
      const data = await panelApi.generateAll();
      applyPanelState(data);
      setNoticeTone('success');
      setNotice(`All ${data.assignments.length} projects were assigned successfully.`);
    } catch (error) {
      setNoticeTone('warning');
      setNotice(error.message || 'Failed to generate panel assignments.');
    } finally {
      setWorkingAction('');
    }
  }

  function updatePanel(index, value) {
    if (!selected?.assignmentId || workingAction) return;
    setLocalEdits((current) => {
      const panelIds = [...(current[selected.assignmentId] || selected.panelIds)];
      panelIds[index] = value ? Number(value) : null;
      const next = { ...current };
      if ([0, 1].every((slot) => (panelIds[slot] || null) === (selected.panelIds[slot] || null))) {
        delete next[selected.assignmentId];
      } else {
        next[selected.assignmentId] = panelIds;
      }
      return next;
    });
    setNotice('');
  }

  async function validateAssignments() {
    if (workingAction || (isPublished && !hasLocalEdits)) return;
    const edits = Object.entries(localEdits).map(([assignmentId, panelIds]) => ({
      assignment_id: Number(assignmentId),
      panel_one_user_id: panelIds[0],
      panel_two_user_id: panelIds[1],
    }));
    if (edits.some((edit) => !edit.panel_one_user_id || !edit.panel_two_user_id)) {
      setNoticeTone('warning');
      setNotice('Select two panel lecturers for every edited assignment before validating.');
      return;
    }
    setWorkingAction('validate');
    try {
      const data = await panelApi.validateAll(edits);
      applyPanelState(data);
      setLocalEdits({});
      setNoticeTone('success');
      setNotice('Assignments validated and saved. Click Approve & publish to make the changes visible.');
    } catch (error) {
      setNoticeTone('warning');
      setNotice(error.message || 'Panel assignment validation failed.');
    } finally {
      setWorkingAction('');
    }
  }

  async function publishAssignments() {
    if (hasLocalEdits || workingAction) return;
    setWorkingAction('publish');
    try {
      const data = await panelApi.publishAll();
      applyPanelState(data);
      setNoticeTone('success');
      setNotice('Panel assignments published successfully.');
    } catch (error) {
      setNoticeTone('warning');
      setNotice(error.message || 'Failed to publish panel assignments.');
    } finally {
      setWorkingAction('');
    }
  }

  return (
    <div className="project-browser-page coordinator-module-page panel-allocation-page">
      <CoordinatorHeroHeader
        title="Panel Allocation"
        breadcrumb="⌂ FYP Coordinator • Panels"
      />
      <section className="project-browser-content coordinator-module-content">
        {notice && (
          <div className={`panel-allocation-notice ${noticeTone}`} role="status">
            <span aria-hidden="true">{noticeTone === 'warning' ? '!' : '✓'}</span>
            <p>{notice}</p>
            <button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}>×</button>
          </div>
        )}

        <div className="panel-allocation-workspace">
          <Card className="panel-assignment-list-card">
            <div className="panel-table-toolbar">
              <label className="panel-search-field">
                <span>Search assignments</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search student, project or supervisor"
                />
              </label>
              <label className="panel-filter-field">
                <span>Status</span>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option>All assignments</option>
                  <option>Ready</option>
                  <option>Needs review</option>
                  <option>Unassigned</option>
                  <option>Published</option>
                </select>
              </label>
            </div>
            <div className="panel-assignment-table-shell">
              <table className="panel-assignment-table">
                <thead>
                  <tr>
                    <th>Student &amp; project</th>
                    <th>Supervisor</th>
                    <th>Assigned panels</th>
                    <th>Status</th>
                    <th><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr
                      key={row.id}
                      className={row.id === selectedId ? 'is-selected' : ''}
                      onClick={() => setSelectedId(row.id)}
                    >
                      <td>
                        <strong>{row.student}</strong>
                        <span>{row.matricNo} · {row.title}</span>
                      </td>
                      <td>
                        <strong>{row.supervisor}</strong>
                      </td>
                      <td>
                        {row.panels.length === 2 ? (
                          <div className="panel-member-stack">
                            {row.panels.map((member, index) => <span key={member}><b>P{index + 1}</b>{member}</span>)}
                          </div>
                        ) : <span className="panel-empty-value">Not generated yet</span>}
                      </td>
                      <td><Badge tone={panelStatusTone(row.status)}>{row.status}</Badge></td>
                      <td>
                        <button
                          type="button"
                          className="panel-row-open-btn"
                          aria-label={`Review ${row.student}'s panel assignment`}
                          onClick={(event) => { event.stopPropagation(); setSelectedId(row.id); }}
                        >›</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loading && <div className="panel-empty-state">Loading panel assignments...</div>}
              {!loading && filteredRows.length === 0 && (
                <div className="panel-empty-state">
                  {rows.length ? 'No assignments match your search.' : 'No confirmed student project allocations yet.'}
                </div>
              )}
            </div>
          </Card>

          <Card className="panel-assignment-editor">
            {selected ? (
              <>
            <div className="panel-editor-heading">
              <div>
                <h2>{selected.student}</h2>
                <p>{selected.matricNo}</p>
              </div>
            </div>
            <div className="panel-selected-project">
              <strong>{selected.title}</strong>
            </div>

            <div className="panel-supervisor-lock">
              <div className="panel-lock-icon" aria-hidden="true">✓</div>
              <div>
                <span>SUPERVISOR</span>
                <strong>{selected.supervisor}</strong>
              </div>
            </div>

            <div className="panel-editor-section panel-member-editor">
              <div className="panel-editor-section-heading">
                <div>
                  <h3>Panel members</h3>
                </div>
              </div>
              {[0, 1].map((index) => {
                const currentMember = selectedPanelIds[index] || '';
                const otherMember = selectedPanelIds[index === 0 ? 1 : 0];
                return (
                  <Field key={`panel-${index}`} label={`Panel ${index + 1}`}>
                    <select
                      value={currentMember}
                      disabled={!selected.assignmentId || Boolean(workingAction)}
                      onChange={(event) => updatePanel(index, event.target.value)}
                    >
                      <option value="">Select lecturer</option>
                      {panelLecturers
                        .filter((lecturer) => (
                          lecturer.isAvailable
                          && lecturer.id !== selected.supervisorId
                          && lecturer.id !== otherMember
                        ))
                        .map((lecturer) => {
                          return <option key={lecturer.id} value={lecturer.id}>{lecturer.name} · {lecturer.assigned}/{lecturer.capacity}</option>;
                        })}
                    </select>
                  </Field>
                );
              })}
              <div className="panel-editor-validation-action">
                <button
                  type="button"
                  className="secondary-btn full"
                  disabled={!rows.length || (isPublished && !hasLocalEdits) || Boolean(workingAction)}
                  onClick={validateAssignments}
                >
                  {workingAction === 'validate' ? 'Validating...' : 'Validate assignments'}
                </button>
                {hasLocalEdits && (
                  <p className="empty-note" role="status">
                    {unsavedCount} unsaved {unsavedCount === 1 ? 'assignment' : 'assignments'}. Validate to save, then publish.
                  </p>
                )}
              </div>
            </div>
              </>
            ) : (
              <div className="panel-empty-state">Select a confirmed project after allocations are available.</div>
            )}
          </Card>
        </div>

        <Card className="panel-workload-card">
          <div className="panel-card-heading">
            <div>
              <h2>Lecturer panel workload</h2>
            </div>
          </div>
          <div className="panel-workload-grid">
            {workload.map((lecturer) => (
              <div className="panel-workload-item" key={lecturer.name}>
                <div>
                  <strong>{lecturer.name}</strong>
                  <span>{lecturer.area}</span>
                </div>
                <div className="panel-workload-meter" aria-label={`${lecturer.assigned} of ${lecturer.capacity} assignments`}>
                  <i style={{ width: `${Math.min(100, (lecturer.assigned / lecturer.capacity) * 100)}%` }} />
                </div>
                <b>{lecturer.assigned}/{lecturer.capacity}</b>
              </div>
            ))}
          </div>
        </Card>

        <div className="panel-publish-bar">
          <button
            type="button"
            className="secondary-btn"
            disabled={hasPublishedAssignments || hasLocalEdits || Boolean(workingAction)}
            onClick={generateAssignments}
          >
            {workingAction === 'generate' ? 'Generating...' : 'Generate all assignments'}
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={!rows.length || validationIssues.length > 0 || reviewCount > 0 || hasLocalEdits || isPublished || Boolean(workingAction)}
            onClick={publishAssignments}
          >
            {workingAction === 'publish' ? 'Publishing...' : isPublished && !hasLocalEdits ? 'Assignments published' : 'Approve & publish'}
          </button>
        </div>
      </section>
    </div>
  );
}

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
