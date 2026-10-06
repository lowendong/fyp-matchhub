import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Breadcrumb, Card, Field } from '../components/UI.jsx';
import { panelApi } from '../services/api';
import { focusFirstInvalid } from '../services/formValidation.js';
import './PanelAssignmentPage.css';

const statusLabels = { ready: 'Ready', needs_review: 'Needs review', published: 'Published', unassigned: 'Unassigned' };
const statusTone = (status) => (status === 'Ready' || status === 'Published' ? 'green' : status === 'Needs review' ? 'amber' : 'gray');
const issueText = (issue) => typeof issue === 'string' ? issue : issue.message || issue.reason || issue.detail || 'Review this assignment.';
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function ReviewDialog({ title, children, onClose, busy, onConfirm, confirmLabel, disabled = false }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={dialogRef} className="panel-review-dialog" aria-labelledby="panel-review-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="panel-dialog-heading"><h2 id="panel-review-title">{title}</h2><button type="button" className="panel-dialog-close" onClick={onClose} disabled={busy} aria-label="Close review">×</button></div>
      <div className="panel-dialog-body">{children}</div>
      <div className="panel-dialog-actions"><button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="primary-btn" onClick={onConfirm} disabled={busy || disabled}>{busy ? 'Please wait…' : confirmLabel}</button></div>
    </dialog>
  );
}

function LecturerSetting({ lecturer, disabled, saving, onSave }) {
  const [available, setAvailable] = useState(lecturer.isAvailable);
  const [capacity, setCapacity] = useState(String(lecturer.capacity));
  const changed = capacity === '' || available !== lecturer.isAvailable || Number(capacity) !== lecturer.capacity;
  return (
    <form className="panel-setting-row" onSubmit={(event) => { event.preventDefault(); if (changed) onSave(lecturer.id, { is_available: available, max_panel_load: Number(capacity) }); }}>
      <div><strong>{lecturer.name}</strong><small>{lecturer.assigned} assigned · {lecturer.published} published</small></div>
      <label className="panel-setting-available"><input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} disabled={disabled} aria-label={`${lecturer.name} available for panels`} /> Available</label>
      <Field label="Capacity" className="panel-setting-capacity"><input type="number" min="0" max="500" step="1" required value={capacity} onChange={(event) => setCapacity(event.target.value)} disabled={disabled} aria-label={`${lecturer.name} panel capacity`} /></Field>
      <button type="submit" className="secondary-btn" disabled={disabled || !changed}>{saving ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

export default function PanelAssignmentPage() {
  const [rows, setRows] = useState([]);
  const [lecturers, setLecturers] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All assignments');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState('success');
  const [localEdits, setLocalEdits] = useState({});
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workingAction, setWorkingAction] = useState('');
  const [publishSelection, setPublishSelection] = useState([]);
  const [review, setReview] = useState(null);
  const [conflictLecturer, setConflictLecturer] = useState('');
  const [conflictReason, setConflictReason] = useState('');
  const [conflictReasonError, setConflictReasonError] = useState('');
  const [panelFieldErrors, setPanelFieldErrors] = useState({});
  const memberEditorRef = useRef(null);
  const conflictReasonRef = useRef(null);
  const selected = rows.find((row) => row.projectAllocationId === selectedId) || rows[0] || null;
  const selectedPanelIds = selected ? localEdits[selected.projectAllocationId] || selected.panelIds : [];
  const unsavedCount = Object.keys(localEdits).length;
  const busy = Boolean(workingAction) || loading;
  const readyRows = rows.filter((row) => row.status === 'Ready');
  const missingCount = rows.filter((row) => !row.assignmentId).length;
  const unpublishedCount = rows.filter((row) => !row.publishedPanelIds.some(Boolean)).length;
  const selectedConflicts = selected ? conflicts.filter((conflict) => conflict.project_allocation_id === selected.projectAllocationId) : [];
  const lecturerName = (id) => {
    const activeName = lecturers.find((lecturer) => lecturer.id === id)?.name;
    if (activeName) return activeName;
    for (const row of rows) {
      const savedIndex = row.panelIds.indexOf(id);
      if (savedIndex >= 0 && row.panelNames[savedIndex]) return row.panelNames[savedIndex];
      const publishedIndex = row.publishedPanelIds.indexOf(id);
      if (publishedIndex >= 0 && row.publishedPanelNames[publishedIndex]) return row.publishedPanelNames[publishedIndex];
    }
    return id ? `Lecturer #${id}` : 'Not selected';
  };

  function applyPanelState(data) {
    const nextRows = (data.assignments || []).map((assignment) => ({
      assignmentId: assignment.id,
      projectAllocationId: assignment.project_allocation_id,
      matricNo: assignment.matric_number || '—',
      title: assignment.project_title,
      student: assignment.student_name,
      area: assignment.project_area || 'Project area not specified',
      supervisor: assignment.supervisor_name,
      supervisorId: assignment.supervisor_user_id,
      panelIds: [assignment.panel_one_user_id, assignment.panel_two_user_id],
      panelNames: [assignment.panel_one_name, assignment.panel_two_name],
      panelReasons: assignment.panel_reasons || [],
      publishedPanelIds: [assignment.published_panel_one_user_id, assignment.published_panel_two_user_id].some(Boolean)
        ? [assignment.published_panel_one_user_id, assignment.published_panel_two_user_id]
        : assignment.status === 'published' ? [assignment.panel_one_user_id, assignment.panel_two_user_id] : [],
      publishedPanelNames: [assignment.published_panel_one_name, assignment.published_panel_two_name],
      hasPendingRevision: Boolean(assignment.has_pending_revision),
      issues: assignment.issues || [],
      status: statusLabels[assignment.status] || assignment.status,
    }));
    setRows(nextRows);
    setLecturers((data.lecturers || []).map((lecturer) => ({
      id: lecturer.user_id,
      name: lecturer.name,
      area: lecturer.department || lecturer.area || 'Department not specified',
      capacity: lecturer.max_panel_load ?? 6,
      assigned: lecturer.assigned_count ?? 0,
      published: lecturer.published_count ?? 0,
      isAvailable: lecturer.is_available,
    })));
    setConflicts(data.conflicts || []);
    setIssues(data.issues || []);
    setSelectedId((current) => nextRows.some((row) => row.projectAllocationId === current) ? current : nextRows[0]?.projectAllocationId || null);
    setPublishSelection((current) => current.filter((id) => nextRows.some((row) => row.assignmentId === id && row.status === 'Ready')));
  }

  function showError(error, fallback) {
    setNoticeTone('warning');
    setNotice(error.message || fallback);
    const returnedIssues = error.issues || error.detail?.issues;
    if (Array.isArray(returnedIssues)) setIssues(returnedIssues);
  }

  useEffect(() => {
    let active = true;
    panelApi.getCoordinatorAssignments()
      .then((data) => { if (active) applyPanelState(data); })
      .catch((error) => { if (active) showError(error, 'Failed to load panel assignments.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => { setConflictLecturer(''); setConflictReason(''); }, [selectedId]);

  useEffect(() => {
    if (!unsavedCount) return undefined;
    const warnBeforeLeaving = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [unsavedCount]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => (!query || [row.student, row.matricNo, row.title, row.supervisor].some((value) => String(value || '').toLowerCase().includes(query)))
      && (statusFilter === 'All assignments' || (statusFilter === 'Unsaved changes' ? Boolean(localEdits[row.projectAllocationId]) : row.status === statusFilter)));
  }, [rows, search, statusFilter, localEdits]);

  const workload = useMemo(() => {
    const counts = new Map(lecturers.map((lecturer) => [lecturer.id, lecturer.assigned]));
    rows.forEach((row) => {
      const edit = localEdits[row.projectAllocationId];
      if (!edit) return;
      row.panelIds.filter(Boolean).forEach((id) => counts.set(id, (counts.get(id) || 0) - 1));
      edit.filter(Boolean).forEach((id) => counts.set(id, (counts.get(id) || 0) + 1));
    });
    return lecturers.map((lecturer) => ({ ...lecturer, proposed: counts.get(lecturer.id) || 0 }));
  }, [lecturers, rows, localEdits]);

  function optionReason(lecturer, slot) {
    if (lecturer.id === selected.supervisorId) return 'Student’s supervisor';
    if (lecturer.id === selectedPanelIds[slot === 0 ? 1 : 0]) return 'Selected in the other panel slot';
    if (!lecturer.isAvailable) return 'Unavailable';
    const conflict = selectedConflicts.find((item) => item.lecturer_user_id === lecturer.id);
    if (conflict) return `Conflict: ${conflict.reason || 'Excluded from this project'}`;
    if (lecturer.capacity === 0) return 'Capacity is zero';
    return '';
  }

  async function generateAssignments(mode) {
    if (busy || unsavedCount) return;
    setWorkingAction('generate');
    try {
      const data = await panelApi.generateAll(null, mode);
      applyPanelState(data);
      setNoticeTone('success');
      setNotice(`${plural(data.generated_count ?? 0, 'assignment')} ${mode === 'missing' ? 'generated' : 'rebalanced'} and validated. Review the panel members, then publish the ready assignments.`);
      setReview(null);
    } catch (error) { showError(error, 'Failed to generate panel assignments.'); }
    finally { setWorkingAction(''); }
  }

  function updatePanel(slot, value) {
    if (!selected || busy) return;
    setLocalEdits((current) => {
      const panelIds = [...(current[selected.projectAllocationId] || selected.panelIds)];
      panelIds[slot] = value ? Number(value) : null;
      const next = { ...current };
      if ([0, 1].every((index) => (panelIds[index] || null) === (selected.panelIds[index] || null))) delete next[selected.projectAllocationId];
      else next[selected.projectAllocationId] = panelIds;
      return next;
    });
    setNotice('');
    setPanelFieldErrors(current => ({ ...current, [`${selected.projectAllocationId}-${slot}`]: value ? '' : current[`${selected.projectAllocationId}-${slot}`] }));
  }

  async function validateAssignments() {
    if (busy) return;
    const edits = Object.entries(localEdits).map(([projectId, panelIds]) => {
      const row = rows.find((item) => item.projectAllocationId === Number(projectId));
      return { ...(row.assignmentId ? { assignment_id: row.assignmentId } : { project_allocation_id: Number(projectId) }), panel_one_user_id: panelIds[0], panel_two_user_id: panelIds[1] };
    });
    const incomplete = edits.filter(edit => !edit.panel_one_user_id || !edit.panel_two_user_id);
    if (incomplete.length) {
      const nextErrors = {};
      for (const edit of incomplete) {
        const row = rows.find(item => item.assignmentId === edit.assignment_id || item.projectAllocationId === edit.project_allocation_id);
        if (!edit.panel_one_user_id) nextErrors[`${row.projectAllocationId}-0`] = 'Select a lecturer for Panel 1.';
        if (!edit.panel_two_user_id) nextErrors[`${row.projectAllocationId}-1`] = 'Select a lecturer for Panel 2.';
      }
      setPanelFieldErrors(nextErrors);
      setSelectedId(Number(Object.keys(nextErrors)[0].split('-')[0]));
      setNotice('');
      focusFirstInvalid(memberEditorRef);
      return;
    }
    setPanelFieldErrors({});
    setWorkingAction('validate');
    try {
      const data = await panelApi.validateAll(edits);
      applyPanelState(data);
      setLocalEdits({});
      setNoticeTone('success');
      setNotice('Changes saved and validated. Review and publish ready assignments to make them visible to students and lecturers.');
    } catch (error) { showError(error, 'Panel assignment validation failed. Your changes have not been saved.'); }
    finally { setWorkingAction(''); }
  }

  function openPublishReview() {
    const targets = publishSelection.length ? readyRows.filter((row) => publishSelection.includes(row.assignmentId)) : readyRows;
    if (!targets.length || unsavedCount || busy) return;
    setNotice('');
    setReview({ type: 'publish', rows: targets });
  }

  async function publishAssignments() {
    if (busy || unsavedCount || review?.type !== 'publish') return;
    setWorkingAction('publish');
    try {
      const data = await panelApi.publishAll(review.rows.map((row) => row.assignmentId), review.rows.map((row) => ({ assignment_id: row.assignmentId, panel_one_user_id: row.panelIds[0], panel_two_user_id: row.panelIds[1] })));
      applyPanelState(data);
      setPublishSelection([]);
      setReview(null);
      setNoticeTone('success');
      setNotice(`${plural(data.published_count ?? review.rows.length, 'assignment')} published. Students and lecturers can now see these panel members.`);
    } catch (error) { showError(error, 'Failed to publish panel assignments.'); }
    finally { setWorkingAction(''); }
  }

  async function saveLecturerSetting(userId, setting) {
    if (busy || unsavedCount) return;
    setWorkingAction(`lecturer-${userId}`);
    try {
      applyPanelState(await panelApi.updateLecturerSetting(userId, setting));
      setNoticeTone('success');
      setNotice('Lecturer settings saved. Review any affected assignments before publishing.');
    } catch (error) { showError(error, 'Failed to save lecturer settings.'); }
    finally { setWorkingAction(''); }
  }

  async function addConflict(event) {
    event.preventDefault();
    if (busy || unsavedCount || !selected || !conflictLecturer) return;
    if (!conflictReason.trim()) {
      setConflictReasonError('Describe the conflict before adding it.');
      conflictReasonRef.current?.focus();
      return;
    }
    setConflictReasonError('');
    setWorkingAction('conflict');
    try {
      applyPanelState(await panelApi.createConflict({ project_allocation_id: selected.projectAllocationId, lecturer_user_id: Number(conflictLecturer), reason: conflictReason.trim() }));
      setConflictLecturer('');
      setConflictReason('');
      setNoticeTone('success');
      setNotice('Project conflict recorded. Review any affected assignment.');
    } catch (error) { showError(error, 'Failed to record project conflict.'); }
    finally { setWorkingAction(''); }
  }

  async function removeConflict(id) {
    if (busy || unsavedCount) return;
    setWorkingAction('conflict');
    try {
      applyPanelState(await panelApi.deleteConflict(id));
      setNoticeTone('success');
      setNotice('Project conflict removed. The lecturer can be considered if the other assignment rules are met.');
    } catch (error) { showError(error, 'Failed to remove project conflict.'); }
    finally { setWorkingAction(''); }
  }

  function togglePublishSelection(id, checked) {
    setPublishSelection((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  }

  const visibleReadyIds = filteredRows.filter((row) => row.status === 'Ready').map((row) => row.assignmentId);
  const allVisibleSelected = visibleReadyIds.length > 0 && visibleReadyIds.every((id) => publishSelection.includes(id));
  const publishRows = review?.type === 'publish' ? review.rows : [];
  const publishedAfterReview = new Map(lecturers.map((lecturer) => [lecturer.id, lecturer.published]));
  publishRows.forEach((row) => {
    row.publishedPanelIds.filter(Boolean).forEach((id) => publishedAfterReview.set(id, (publishedAfterReview.get(id) || 0) - 1));
    row.panelIds.filter(Boolean).forEach((id) => publishedAfterReview.set(id, (publishedAfterReview.get(id) || 0) + 1));
  });
  const overCapacityAfterPublish = lecturers.filter((lecturer) => (publishedAfterReview.get(lecturer.id) || 0) > lecturer.capacity);

  return (
    <div className="project-browser-page coordinator-module-page panel-allocation-page panel-workflow-page">
      <section className="project-browser-hero compact-project-hero coordinator-module-hero"><div className="project-browser-hero-inner coordinator-hero-inner"><div><h1>Panel Allocation</h1><span><Breadcrumb>⌂ FYP Coordinator • Panels</Breadcrumb></span></div></div></section>
      <section className="project-browser-content coordinator-module-content">
        {notice && <div className={`panel-allocation-notice ${noticeTone}`} role={noticeTone === 'warning' ? 'alert' : 'status'}><span aria-hidden="true">{noticeTone === 'warning' ? '!' : '✓'}</span><p>{notice}</p><button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}>×</button></div>}
        <Card className="panel-workflow-summary">
          <div><h2>Assign, review and publish</h2><p>Two panel members per student, shared by monitoring and viva.</p></div>
          <div className="panel-workflow-counts"><span><b>{missingCount}</b> unassigned</span><span><b>{readyRows.length}</b> ready</span><span><b>{rows.filter((row) => row.publishedPanelIds.some(Boolean)).length}</b> published</span></div>
        </Card>
        {issues.length > 0 && <details className="panel-issues" open><summary>{plural(issues.length, 'allocation issue')} to review</summary><ul>{issues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}</ul></details>}
        <div className="panel-allocation-workspace">
          <Card className="panel-assignment-list-card">
            <div className="panel-table-toolbar"><label className="panel-search-field"><span>Search assignments</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search student, project or supervisor" /></label><label className="panel-filter-field"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>{['All assignments', 'Ready', 'Needs review', 'Unassigned', 'Published', 'Unsaved changes'].map((status) => <option key={status}>{status}</option>)}</select></label></div>
            <div className="panel-batch-help"><span>{publishSelection.length ? `${plural(publishSelection.length, 'assignment')} selected to publish` : 'Select ready rows to publish a smaller batch.'}</span>{publishSelection.length > 0 && <button type="button" className="panel-text-button" onClick={() => setPublishSelection([])} disabled={busy}>Clear selection</button>}</div>
            <div className="panel-assignment-table-shell">
              <table className="panel-assignment-table">
                <thead><tr><th className="panel-selection-cell"><input type="checkbox" aria-label="Select all visible ready assignments" checked={allVisibleSelected} disabled={!visibleReadyIds.length || busy || Boolean(unsavedCount)} onChange={(event) => setPublishSelection((current) => event.target.checked ? [...new Set([...current, ...visibleReadyIds])] : current.filter((id) => !visibleReadyIds.includes(id)))} /></th><th>Student &amp; project</th><th>Supervisor</th><th>Assigned panels</th><th>Status</th><th><span className="sr-only">Open</span></th></tr></thead>
                <tbody>{filteredRows.map((row) => {
                  const draft = localEdits[row.projectAllocationId];
                  const panels = draft || row.panelIds;
                  return <tr key={row.projectAllocationId} className={row.projectAllocationId === selected?.projectAllocationId ? 'is-selected' : ''} onClick={() => setSelectedId(row.projectAllocationId)}>
                    <td className="panel-selection-cell" onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Select ${row.student} for publication`} checked={publishSelection.includes(row.assignmentId)} disabled={row.status !== 'Ready' || busy || Boolean(unsavedCount)} onChange={(event) => togglePublishSelection(row.assignmentId, event.target.checked)} /></td>
                    <td><strong>{row.student}</strong><span>{row.matricNo} · {row.title}</span></td><td><strong>{row.supervisor}</strong></td>
                    <td>{panels.some(Boolean) ? <div className="panel-member-stack">{[0, 1].map((slot) => <span key={slot}><b>P{slot + 1}</b>{panels[slot] ? lecturerName(panels[slot]) : 'Choose a lecturer'}</span>)}</div> : <span className="panel-empty-value">Choose or generate panels</span>}</td>
                    <td><Badge tone={draft ? 'amber' : statusTone(row.status)}>{draft ? 'Unsaved changes' : row.status}</Badge>{row.hasPendingRevision && <small className="panel-revision-label">Published pair retained</small>}{!row.hasPendingRevision && row.status === 'Ready' && <small className="panel-revision-label">Awaiting publication</small>}</td>
                    <td><button type="button" className="panel-row-open-btn" aria-label={`Review ${row.student}'s panel assignment`} aria-pressed={row.projectAllocationId === selected?.projectAllocationId} onClick={(event) => { event.stopPropagation(); setSelectedId(row.projectAllocationId); }}>›</button></td>
                  </tr>;
                })}</tbody>
              </table>
              {loading && <div className="panel-empty-state">Loading panel assignments…</div>}
              {!loading && !filteredRows.length && <div className="panel-empty-state">{rows.length ? 'No assignments match your search.' : 'No confirmed student project allocations yet.'}</div>}
            </div>
          </Card>

          <Card className="panel-assignment-editor">
            {selected ? <>
              <div className="panel-editor-heading"><div><h2>{selected.student}</h2><p>{selected.matricNo}</p></div><Badge tone={localEdits[selected.projectAllocationId] ? 'amber' : statusTone(selected.status)}>{localEdits[selected.projectAllocationId] ? 'Unsaved' : selected.status}</Badge></div>
              <div className="panel-selected-project"><strong>{selected.title}</strong><span>{selected.area}</span></div>
              <div className="panel-supervisor-lock"><div className="panel-lock-icon" aria-hidden="true">✓</div><div><span>SUPERVISOR</span><strong>{selected.supervisor}</strong></div></div>
              <div ref={memberEditorRef} className="panel-editor-section panel-member-editor">
                <div className="panel-editor-section-heading"><div><h3>Panel members</h3><p>Choose two different lecturers. Save all pending edits together.</p></div></div>
                {[0, 1].map((slot) => <Field key={slot} label={`Panel ${slot + 1}`} error={panelFieldErrors[`${selected.projectAllocationId}-${slot}`]} hint={localEdits[selected.projectAllocationId] ? 'Manual change · eligibility checked when saved.' : selected.panelReasons[slot] || undefined}><select value={selectedPanelIds[slot] || ''} disabled={busy} onChange={(event) => updatePanel(slot, event.target.value)}><option value="">Select lecturer</option>{selectedPanelIds[slot] && !workload.some((lecturer) => lecturer.id === selectedPanelIds[slot]) && <option value={selectedPanelIds[slot]} disabled>{lecturerName(selectedPanelIds[slot])} · No longer active</option>}{workload.map((lecturer) => {
                  const reason = optionReason(lecturer, slot);
                  return <option key={lecturer.id} value={lecturer.id} disabled={Boolean(reason)}>{lecturer.name} · {lecturer.proposed}/{lecturer.capacity}{reason ? ` · ${reason}` : lecturer.proposed >= lecturer.capacity && lecturer.id !== selectedPanelIds[slot] ? ' · at capacity (swap required)' : ''}</option>;
                })}</select></Field>)}
                {selected.issues.length > 0 && <ul className="panel-inline-issues">{selected.issues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}</ul>}
                <div className="panel-editor-validation-action"><button type="button" className="secondary-btn full" disabled={busy || (!unsavedCount && !rows.some((row) => row.status === 'Needs review'))} onClick={validateAssignments}>{workingAction === 'validate' ? 'Saving and validating…' : 'Save & validate changes'}</button>{unsavedCount > 0 && <div className="panel-unsaved-note" role="status"><p>{plural(unsavedCount, 'unsaved assignment')}. This saves changes across all edited students.</p><button type="button" className="panel-text-button" disabled={busy} onClick={() => { setLocalEdits({}); setNotice(''); }}>Discard unsaved changes</button></div>}</div>
              </div>
              {selected.publishedPanelIds.some(Boolean) && <div className="panel-published-pair"><strong>Currently published</strong><p>{selected.publishedPanelIds.map((id, index) => selected.publishedPanelNames[index] || lecturerName(id)).join(' · ')}</p>{(selected.hasPendingRevision || localEdits[selected.projectAllocationId]) && <small>This pair remains visible until the replacement is published.</small>}</div>}
              <details className="panel-project-conflicts"><summary>Project conflicts <span>{selectedConflicts.length}</span></summary><p>Exclude a lecturer from this student’s project and record the reason.</p>{selectedConflicts.length > 0 && <ul>{selectedConflicts.map((conflict) => <li key={conflict.id}><div><strong>{lecturerName(conflict.lecturer_user_id)}</strong><small>{conflict.reason || 'Excluded from this project'}</small></div><button type="button" className="panel-text-button" disabled={busy || Boolean(unsavedCount)} onClick={() => removeConflict(conflict.id)} aria-label={`Remove conflict for ${lecturerName(conflict.lecturer_user_id)}`}>Remove</button></li>)}</ul>}
                <form onSubmit={addConflict}><Field label="Lecturer"><select value={conflictLecturer} onChange={(event) => setConflictLecturer(event.target.value)} disabled={busy || Boolean(unsavedCount)} required><option value="">Select lecturer to exclude</option>{lecturers.filter((lecturer) => lecturer.id !== selected.supervisorId && !selectedConflicts.some((item) => item.lecturer_user_id === lecturer.id)).map((lecturer) => <option key={lecturer.id} value={lecturer.id}>{lecturer.name}</option>)}</select></Field><Field label="Reason" error={conflictReasonError}><input ref={conflictReasonRef} value={conflictReason} onChange={(event) => { setConflictReason(event.target.value); if (event.target.value.trim()) setConflictReasonError(''); }} maxLength={500} placeholder="Describe the conflict" required disabled={busy || Boolean(unsavedCount)} /></Field><button type="submit" className="secondary-btn full" disabled={busy || Boolean(unsavedCount)}>Add conflict</button></form>{unsavedCount > 0 && <p className="panel-muted-note">Save or discard pending edits before changing conflicts.</p>}
              </details>
            </> : <div className="panel-empty-state">Select a confirmed student project to assign panels.</div>}
          </Card>
        </div>

        <Card className="panel-workload-card"><div className="panel-card-heading"><div><h2>Lecturer panel workload</h2><p>{unsavedCount ? 'Saved → proposed workload, including unsaved changes.' : 'Saved assignments across both panel positions; supervision is excluded.'}</p></div></div><div className="panel-workload-grid">{workload.map((lecturer) => <div className={`panel-workload-item${lecturer.proposed > lecturer.capacity ? ' is-over-capacity' : ''}`} key={lecturer.id}><div><strong>{lecturer.name}</strong><span>{lecturer.area}{!lecturer.isAvailable ? ' · Unavailable' : ''}</span></div><div className="panel-workload-meter" role="meter" aria-label={`${lecturer.name} proposed panel workload`} aria-valuemin={0} aria-valuemax={Math.max(lecturer.capacity, lecturer.proposed, 1)} aria-valuenow={lecturer.proposed} aria-valuetext={`${lecturer.proposed} assignments, capacity ${lecturer.capacity}`}><i style={{ width: `${lecturer.capacity > 0 ? Math.min(100, lecturer.proposed / lecturer.capacity * 100) : lecturer.proposed > 0 ? 100 : 0}%` }} /></div><b>{lecturer.proposed !== lecturer.assigned && <span className="panel-workload-before">{lecturer.assigned}/{lecturer.capacity} → </span>}{lecturer.proposed}/{lecturer.capacity}</b></div>)}</div>
          <details className="panel-lecturer-settings"><summary>Manage lecturer availability and capacity</summary><p>Capacity is the maximum number of panel assignments. Set zero to exclude a lecturer from new assignments.</p>{unsavedCount > 0 && <p className="panel-muted-note">Save or discard pending assignment edits before changing lecturer settings.</p>}{lecturers.map((lecturer) => <LecturerSetting key={`${lecturer.id}-${lecturer.capacity}-${lecturer.isAvailable}`} lecturer={lecturer} disabled={busy || Boolean(unsavedCount)} saving={workingAction === `lecturer-${lecturer.id}`} onSave={saveLecturerSetting} />)}</details>
        </Card>

        <div className="panel-publish-bar"><div className="panel-publish-summary"><strong>{unsavedCount ? plural(unsavedCount, 'unsaved assignment') : `${plural(readyRows.length, 'assignment')} ready to publish`}</strong><span>{unsavedCount ? 'Save or discard your edits before generating or publishing.' : 'Publish completed assignments while other students are still unassigned.'}</span></div><div className="panel-workflow-actions"><button type="button" className="secondary-btn" disabled={busy || Boolean(unsavedCount) || !missingCount} onClick={() => generateAssignments('missing')}>{workingAction === 'generate' && !review ? 'Generating…' : 'Generate missing assignments'}</button><button type="button" className="panel-text-button" disabled={busy || Boolean(unsavedCount) || !unpublishedCount} onClick={() => { setNotice(''); setReview({ type: 'rebalance' }); }}>Rebalance unpublished</button><button type="button" className="primary-btn" disabled={busy || Boolean(unsavedCount) || !readyRows.length} onClick={openPublishReview}>{publishSelection.length ? `Publish selected (${publishSelection.length})` : 'Publish ready assignments'}</button></div></div>
      </section>

      {review && <ReviewDialog title={review.type === 'publish' ? 'Review assignments before publishing' : 'Rebalance unpublished assignments'} onClose={() => setReview(null)} busy={Boolean(workingAction)} onConfirm={review.type === 'publish' ? publishAssignments : () => generateAssignments('rebalance_unpublished')} confirmLabel={review.type === 'publish' ? `Publish ${plural(publishRows.length, 'assignment')}` : 'Rebalance assignments'} disabled={review.type === 'publish' && overCapacityAfterPublish.length > 0}>
        {noticeTone === 'warning' && notice && <div className="panel-dialog-warning" role="alert">{notice}</div>}
        {review.type === 'publish' ? <><p>These panel members will become visible to students and lecturers for monitoring and viva.</p><div className="panel-publish-preview-list">{publishRows.map((row) => <article key={row.assignmentId}><div><strong>{row.student}</strong><small>{row.matricNo} · {row.title}</small></div><Badge tone={row.publishedPanelIds.some(Boolean) ? 'amber' : 'blue'}>{row.publishedPanelIds.some(Boolean) ? 'Replacement' : 'New assignment'}</Badge>{row.publishedPanelIds.some(Boolean) && <p><span>Currently published</span>{row.publishedPanelIds.map((id, index) => row.publishedPanelNames[index] || lecturerName(id)).join(' · ')}</p>}<p><span>Publish this pair</span>{row.panelIds.map(lecturerName).join(' · ')}</p></article>)}</div>{overCapacityAfterPublish.length > 0 && <div className="panel-dialog-warning" role="alert"><strong>This batch would exceed published workload limits.</strong><ul>{overCapacityAfterPublish.map((lecturer) => <li key={lecturer.id}>{lecturer.name}: {publishedAfterReview.get(lecturer.id)}/{lecturer.capacity}</li>)}</ul><p>Include the related assignment swaps in the same batch, or revise the assignments before publishing.</p></div>}<p className="panel-muted-note">Assignments outside this batch keep their current publication status. Related lecturer swaps must be published together when needed to stay within capacity.</p></> : <><p>Generate a new balanced pair for each of the {plural(unpublishedCount, 'unpublished project')}. This replaces saved manual choices for those projects and includes students still awaiting panels.</p><p>Projects that already have a published pair, including their saved revisions, are preserved. Their saved assignments count toward remaining lecturer capacity.</p><p>Review the resulting assignments before publishing them.</p></>}
      </ReviewDialog>}
    </div>
  );
}
