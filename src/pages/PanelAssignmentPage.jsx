import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Breadcrumb, Card, Field } from '../components/UI.jsx';
import PanelLecturerWorkload from '../components/PanelLecturerWorkload.jsx';
import { panelApi } from '../services/api';
import { focusFirstInvalid } from '../services/formValidation.js';
import './PanelAssignmentPage.css';

const statusLabels = { ready: 'Ready', published: 'Published' };
const assignmentStatuses = ['All assignments', 'Pending', 'Ready', 'Published'];
const statusTones = { Pending: 'gray', Ready: 'blue', Published: 'green' };
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function getIssueMessages(issues) {
  return (issues ?? [])
    .map((issue) => [issue, issue?.message, issue?.reason, issue?.detail]
      .find((value) => typeof value === 'string' && value.trim()))
    .filter(Boolean);
}

function ReviewDialog({ title, children, onClose, busy, onConfirm, confirmLabel, disabled = false, compact = false }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={dialogRef} className={compact ? 'applicant-decision-dialog' : 'panel-review-dialog'}
      aria-labelledby="panel-review-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      {compact ? <p id="panel-review-title">{title}</p> : (
        <div className="panel-dialog-heading">
          <h2 id="panel-review-title">{title}</h2>
          <button type="button" className="panel-dialog-close" onClick={onClose} disabled={busy} aria-label="Close review">×</button>
        </div>
      )}
      {children && <div className={compact ? undefined : 'panel-dialog-body'}>{children}</div>}
      <div className={compact ? 'applicant-decision-footer' : 'panel-dialog-actions'}>
        <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={compact ? 'applicant-decision-confirm' : 'primary-btn'} onClick={onConfirm} disabled={busy || disabled}>
          {busy ? 'Please wait…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export default function PanelAssignmentPage() {
  const [rows, setRows] = useState([]);
  const [lecturers, setLecturers] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Ready');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState('success');
  const [panelDraft, setPanelDraft] = useState(null);
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workingAction, setWorkingAction] = useState('');
  const [selectedAssignmentIds, setSelectedAssignmentIds] = useState([]);
  const [review, setReview] = useState(null);
  const [panelFieldErrors, setPanelFieldErrors] = useState([]);
  const memberEditorRef = useRef(null);
  const assignmentListRef = useRef(null);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => (!query || [row.student, row.matricNo, row.title, row.supervisor].some((value) => String(value || '').toLowerCase().includes(query)))
      && (statusFilter === 'All assignments' || row.status === statusFilter));
  }, [rows, search, statusFilter]);
  const selected = filteredRows.find((row) => row.projectAllocationId === selectedId) || filteredRows[0];
  const currentDraft = panelDraft?.projectId === selected?.projectAllocationId ? panelDraft : null;
  if (panelDraft && !currentDraft) {
    setPanelDraft(null);
    setPanelFieldErrors([]);
  }
  const selectedPanelIds = currentDraft?.panelIds || selected?.panelIds || [];
  const busy = Boolean(workingAction) || loading;
  const readyRows = rows.filter((row) => row.status === 'Ready');
  const pendingCount = rows.filter((row) => row.status === 'Pending').length;
  const publishedCount = rows.length - pendingCount - readyRows.length;
  const needsValidation = rows.some((row) => row.needsValidation);
  const missingCount = rows.filter((row) => !row.assignmentId).length;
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
      department: assignment.student_programme?.trim() || '—',
      supervisor: assignment.supervisor_name,
      supervisorId: assignment.supervisor_user_id,
      panelIds: [assignment.panel_one_user_id, assignment.panel_two_user_id],
      panelNames: [assignment.panel_one_name, assignment.panel_two_name],
      publishedPanelIds: [assignment.published_panel_one_user_id, assignment.published_panel_two_user_id].some(Boolean)
        ? [assignment.published_panel_one_user_id, assignment.published_panel_two_user_id]
        : assignment.status === 'published' ? [assignment.panel_one_user_id, assignment.panel_two_user_id] : [],
      publishedPanelNames: [assignment.published_panel_one_name, assignment.published_panel_two_name],
      issues: getIssueMessages(assignment.issues),
      needsValidation: ['needs_review', 'draft'].includes(assignment.status),
      status: statusLabels[assignment.status] || 'Pending',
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
    setIssues(getIssueMessages(data.issues));
    setPanelDraft(null);
    setPanelFieldErrors([]);
    setSelectedId((current) => nextRows.some((row) => row.projectAllocationId === current) ? current : nextRows[0]?.projectAllocationId || null);
    setSelectedAssignmentIds((current) => current.filter((id) => nextRows.some((row) => row.assignmentId === id && row.status === 'Ready')));
  }

  function showError(error) {
    const panelMessage = [400, 403, 404, 409].includes(error.status) && typeof error.detail === 'string'
      ? error.detail.trim()
      : '';
    setNoticeTone('warning');
    setNotice(error.status === 401 ? 'Please sign in again.' : panelMessage || 'Something went wrong. Try again.');
    const returnedIssues = error.issues || error.detail?.issues;
    if (Array.isArray(returnedIssues) && returnedIssues.length) setIssues(getIssueMessages(returnedIssues));
  }

  useEffect(() => {
    let active = true;
    panelApi.getCoordinatorAssignments()
      .then((data) => { if (active) applyPanelState(data); })
      .catch((error) => { if (active) showError(error); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function optionReason(lecturer, slot) {
    if (lecturer.id === selected.supervisorId) return 'Student’s supervisor';
    if (lecturer.id === selectedPanelIds[slot === 0 ? 1 : 0]) return 'Selected in the other panel slot';
    if (!lecturer.isAvailable) return 'Unavailable';
    const conflict = selectedConflicts.find((item) => item.lecturer_user_id === lecturer.id);
    if (conflict) return `Conflict: ${conflict.reason || 'Excluded from this project'}`;
    if (lecturer.capacity === 0) return 'Capacity is zero';
    return '';
  }

  async function generateAssignments(mode, assignmentIds = null) {
    if (busy) return;
    setWorkingAction('generate');
    try {
      const data = await panelApi.generateAll(null, mode, assignmentIds);
      applyPanelState(data);
      setNoticeTone('success');
      setNotice(`${plural(data.generated_count ?? 0, 'assignment')} ${mode === 'missing' ? 'generated' : 'rebalanced'}. Review and publish the ready assignments.`);
      setReview(null);
    } catch (error) { showError(error); }
    finally { setWorkingAction(''); }
  }

  function updatePanel(slot, value) {
    if (!selected || busy) return;
    const panelIds = [...selectedPanelIds];
    panelIds[slot] = value ? Number(value) : null;
    const changed = panelIds.some((id, index) => (id ?? null) !== (selected.panelIds[index] ?? null));
    setPanelDraft(changed ? { projectId: selected.projectAllocationId, panelIds } : null);
    setPanelFieldErrors((current) => changed ? current.map((error, index) => index === slot && value ? '' : error) : []);
    setNotice('');
  }

  async function validateAssignments() {
    if (busy || (!currentDraft && !needsValidation)) return;
    if (currentDraft && selectedPanelIds.some((id) => !id)) {
      setPanelFieldErrors(selectedPanelIds.map((id, index) => id ? '' : `Select a lecturer for Panel ${index + 1}.`));
      setNotice('');
      focusFirstInvalid(memberEditorRef);
      return;
    }
    const edits = currentDraft ? [{
      ...(selected.assignmentId ? { assignment_id: selected.assignmentId } : { project_allocation_id: selected.projectAllocationId }),
      panel_one_user_id: selectedPanelIds[0],
      panel_two_user_id: selectedPanelIds[1],
    }] : [];
    setPanelFieldErrors([]);
    setWorkingAction('validate');
    try {
      const data = await panelApi.validateAll(edits);
      applyPanelState(data);
      setNoticeTone('success');
      setNotice('Changes saved');
    } catch (error) { showError(error); }
    finally { setWorkingAction(''); }
  }

  function openAssignmentReview(type) {
    const selectedOnly = selectedAssignmentIds.length > 0;
    const targets = selectedOnly ? readyRows.filter((row) => selectedAssignmentIds.includes(row.assignmentId)) : readyRows;
    if (!targets.length || busy) return;
    setNotice('');
    setReview({ type, rows: targets, selectedOnly });
  }

  async function publishAssignments() {
    if (busy || review?.type !== 'publish') return;
    setWorkingAction('publish');
    try {
      const data = await panelApi.publishAll(review.rows.map((row) => row.assignmentId), review.rows.map((row) => ({ assignment_id: row.assignmentId, panel_one_user_id: row.panelIds[0], panel_two_user_id: row.panelIds[1] })));
      applyPanelState(data);
      setSelectedAssignmentIds([]);
      setReview(null);
      setNoticeTone('success');
      setNotice(`${plural(data.published_count ?? review.rows.length, 'assignment')} published.`);
    } catch (error) { showError(error); }
    finally { setWorkingAction(''); }
  }

  async function saveLecturerSetting(userId, setting) {
    if (busy) return;
    setWorkingAction(`lecturer-${userId}`);
    try {
      applyPanelState(await panelApi.updateLecturerSetting(userId, setting));
      setNoticeTone('success');
      setNotice('Supervisor workload save successfully.');
    } catch (error) { showError(error); }
    finally { setWorkingAction(''); }
  }

  function toggleAssignmentSelection(id, checked) {
    setSelectedAssignmentIds((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  }

  const matchingReadyIds = filteredRows.filter((row) => row.status === 'Ready').map((row) => row.assignmentId);
  const allMatchingSelected = matchingReadyIds.length > 0 && matchingReadyIds.every((id) => selectedAssignmentIds.includes(id));
  const someMatchingSelected = !allMatchingSelected && matchingReadyIds.some((id) => selectedAssignmentIds.includes(id));
  const publishRows = review?.type === 'publish' ? review.rows : [];
  const publishedAfterReview = new Map(lecturers.map((lecturer) => [lecturer.id, lecturer.published]));
  publishRows.forEach((row) => {
    row.publishedPanelIds.filter(Boolean).forEach((id) => publishedAfterReview.set(id, (publishedAfterReview.get(id) || 0) - 1));
    row.panelIds.filter(Boolean).forEach((id) => publishedAfterReview.set(id, (publishedAfterReview.get(id) || 0) + 1));
  });
  const overCapacityAfterPublish = lecturers.filter((lecturer) => (publishedAfterReview.get(lecturer.id) || 0) > lecturer.capacity);
  const reviewError = review && noticeTone === 'warning' && notice;

  return (
    <div className="project-browser-page coordinator-module-page panel-allocation-page panel-workflow-page">
      <section className="project-browser-hero compact-project-hero coordinator-module-hero"><div className="project-browser-hero-inner coordinator-hero-inner"><div><h1>Panel Allocation</h1><span><Breadcrumb>Panel Allocation</Breadcrumb></span></div></div></section>
      <section className="project-browser-content coordinator-module-content">
        {notice && !reviewError && <div className={`panel-allocation-notice ${noticeTone}`} role={noticeTone === 'warning' ? 'alert' : 'status'}><span aria-hidden="true">{noticeTone === 'warning' ? '!' : '✓'}</span><p>{notice}</p><button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}>×</button></div>}
        <div className="panel-workflow-counts" role="group" aria-label="Panel assignment counts">
          <span><b>{pendingCount}</b> pending</span>
          <span><b>{readyRows.length}</b> ready</span>
          <span><b>{publishedCount}</b> published</span>
        </div>
        {issues.length > 0 && <details className="panel-issues" open><summary>{plural(issues.length, 'allocation issue')} to review</summary><ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul></details>}
        <div className="panel-allocation-workspace">
          <Card className="panel-assignment-list-card">
            <div className="panel-table-toolbar">
              <label className="panel-search-field">
                <span>Search assignments</span>
                <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); assignmentListRef.current.scrollTop = 0; }} placeholder="Student, matric no, project or supervisor" />
              </label>
              <label className="panel-filter-field">
                <span>Status</span>
                <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); assignmentListRef.current.scrollTop = 0; }}>
                  {assignmentStatuses.map((status) => <option key={status}>{status}</option>)}
                </select>
              </label>
            </div>
            {selectedAssignmentIds.length > 0 && <div className="panel-batch-help"><span>{plural(selectedAssignmentIds.length, 'assignment')} selected</span><button type="button" className="panel-text-button" onClick={() => setSelectedAssignmentIds([])} disabled={busy}>Clear selection</button></div>}
            <div ref={assignmentListRef} className="panel-assignment-table-shell" role="region" aria-label="Assignment list" tabIndex={0}>
              <table className="panel-assignment-table" role="table">
                <thead role="rowgroup"><tr role="row">
                  <th role="columnheader" scope="col" className="panel-selection-cell">
                    <label className="panel-select-ready">
                      <input type="checkbox" aria-label="Select all matching ready assignments" title="Select all matching ready assignments"
                        checked={allMatchingSelected} ref={(input) => { if (input) input.indeterminate = someMatchingSelected; }}
                        disabled={!matchingReadyIds.length || busy}
                        onChange={(event) => setSelectedAssignmentIds((current) => event.target.checked ? [...new Set([...current, ...matchingReadyIds])] : current.filter((id) => !matchingReadyIds.includes(id)))} />
                      <span>Select ready</span>
                    </label>
                  </th>
                  <th role="columnheader" scope="col">Student &amp; project</th>
                  <th role="columnheader" scope="col">Department</th>
                  <th role="columnheader" scope="col">Supervisor</th>
                  <th role="columnheader" scope="col">Panels</th>
                  <th role="columnheader" scope="col">Status</th>
                </tr></thead>
                <tbody role="rowgroup">{filteredRows.map((row) => (
                  <tr role="row" key={row.projectAllocationId} className={row.projectAllocationId === selected?.projectAllocationId ? 'is-selected' : ''} onClick={() => setSelectedId(row.projectAllocationId)}>
                    <td role="cell" className="panel-selection-cell" onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Select ${row.student}`} checked={selectedAssignmentIds.includes(row.assignmentId)} disabled={row.status !== 'Ready' || busy} onChange={(event) => toggleAssignmentSelection(row.assignmentId, event.target.checked)} /></td>
                    <td role="cell" className="panel-student-cell">
                      <div className="panel-student-name">
                        <button type="button" className="panel-student-button" aria-label={`Review ${row.student}'s panel assignment`} aria-pressed={row.projectAllocationId === selected?.projectAllocationId} onClick={(event) => { event.stopPropagation(); setSelectedId(row.projectAllocationId); }}>{row.student}</button>
                        <small>{row.matricNo}</small>
                      </div>
                      <span>{row.title}</span>
                    </td>
                    <td role="cell" className="panel-department-cell"><small className="panel-cell-label" aria-hidden="true">Department</small>{row.department}</td>
                    <td role="cell"><small className="panel-cell-label" aria-hidden="true">Supervisor</small><strong>{row.supervisor}</strong></td>
                    <td role="cell">
                      {row.panelIds.some(Boolean) ? <div className="panel-member-stack">{row.panelIds.map((id, slot) => <span key={slot}><b>P{slot + 1}</b>{id ? lecturerName(id) : 'Choose a lecturer'}</span>)}</div> : <span className="panel-empty-value">Choose or generate panels</span>}
                    </td>
                    <td role="cell"><Badge tone={statusTones[row.status]}>{row.status}</Badge></td>
                  </tr>
                ))}</tbody>
              </table>
              {loading && <div className="panel-empty-state">Loading…</div>}
              {!loading && !filteredRows.length && <div className="panel-empty-state">{rows.length ? 'No assignments match.' : 'No confirmed student project allocations yet.'}</div>}
            </div>
          </Card>

          <Card className="panel-assignment-editor" aria-label={selected ? `Edit panels for ${selected.student}` : 'Panel editor'}>
            {selected ? (
              <div ref={memberEditorRef} className="panel-member-editor">
                {[0, 1].map((slot) => <Field key={slot} label={`Panel ${slot + 1}`} error={currentDraft ? panelFieldErrors[slot] : ''}><select value={selectedPanelIds[slot] || ''} disabled={busy} onChange={(event) => updatePanel(slot, event.target.value)}><option value="">Select lecturer</option>{selectedPanelIds[slot] && !lecturers.some((lecturer) => lecturer.id === selectedPanelIds[slot]) && <option value={selectedPanelIds[slot]} disabled>{lecturerName(selectedPanelIds[slot])} · No longer active</option>}{lecturers.map((lecturer) => {
                  const reason = optionReason(lecturer, slot);
                  return <option key={lecturer.id} value={lecturer.id} disabled={Boolean(reason)}>{lecturer.name} · {lecturer.assigned}/{lecturer.capacity}{reason ? ` · ${reason}` : lecturer.assigned >= lecturer.capacity && !selected.panelIds.includes(lecturer.id) ? ' · at capacity' : ''}</option>;
                })}</select></Field>)}
                {selected.issues.length > 0 && <ul className="panel-inline-issues">{selected.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
                <div className="panel-editor-validation-action"><button type="button" className="secondary-btn full" disabled={busy || (!currentDraft && !needsValidation)} onClick={validateAssignments}>Save changes</button></div>
              </div>
            ) : <div className="panel-empty-state">{rows.length ? 'Find an assignment to review its panel members.' : 'Select a confirmed student project to assign panels.'}</div>}
          </Card>
        </div>

        <PanelLecturerWorkload workload={lecturers} busy={busy} loading={loading}
          workingAction={workingAction} onSave={saveLecturerSetting} />

        <div className="panel-publish-bar">
          <div className="panel-publish-summary">
            <strong>{plural(readyRows.length, 'assignment')} ready to publish</strong>
          </div>
          <div className="panel-workflow-actions">
            <button type="button" className="secondary-btn" disabled={busy || !missingCount} onClick={() => generateAssignments('missing')}>
              {workingAction === 'generate' && !review ? 'Generating…' : 'Fill missing panels'}
            </button>
            <button type="button" className="panel-text-button" disabled={busy || !readyRows.length} onClick={() => openAssignmentReview('rebalance')}>
              {selectedAssignmentIds.length ? `Rebalance selected (${selectedAssignmentIds.length})` : 'Rebalance'}
            </button>
            <button type="button" className="primary-btn" disabled={busy || !readyRows.length} onClick={() => openAssignmentReview('publish')}>
              {selectedAssignmentIds.length ? `Publish selected (${selectedAssignmentIds.length})` : 'Publish'}
            </button>
          </div>
        </div>
      </section>

      {review?.type === 'publish' && (
        <ReviewDialog compact title={`Publish ${plural(publishRows.length, 'assignment')}?`}
          onClose={() => setReview(null)} busy={Boolean(workingAction)} onConfirm={publishAssignments}
          confirmLabel="Publish" disabled={overCapacityAfterPublish.length > 0}>
          {(reviewError || overCapacityAfterPublish.length > 0) && <>
            {reviewError && <div className="panel-dialog-warning" role="alert">{reviewError}</div>}
            {overCapacityAfterPublish.length > 0 && <div className="panel-dialog-warning" role="alert">
              <strong>This batch would exceed published workload limits.</strong>
              <ul>{overCapacityAfterPublish.map((lecturer) => <li key={lecturer.id}>{lecturer.name} ({publishedAfterReview.get(lecturer.id)}/{lecturer.capacity})</li>)}</ul>
              <p>Include related assignments in the same batch or revise the panels.</p>
            </div>}
          </>}
        </ReviewDialog>
      )}
      {review?.type === 'rebalance' && (
        <ReviewDialog title="Rebalance Ready assignments" onClose={() => setReview(null)} busy={Boolean(workingAction)}
          onConfirm={() => generateAssignments('rebalance_ready', review.rows.map((row) => row.assignmentId))} confirmLabel="Rebalance">
          {reviewError && <div className="panel-dialog-warning" role="alert">{reviewError}</div>}
          <p>Rebalance panels for {review.selectedOnly ? '' : 'all '}<strong>{plural(review.rows.length, review.selectedOnly ? 'selected Ready assignment' : 'Ready assignment')}</strong>.</p>
        </ReviewDialog>
      )}
    </div>
  );
}
