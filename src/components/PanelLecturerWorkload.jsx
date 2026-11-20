import { useId, useMemo, useState } from 'react';
import { Card } from './UI.jsx';
import { departmentCategory, projectDepartments } from './DepartmentTabs.jsx';
import './PanelLecturerWorkload.css';

function departmentLabel(value) {
  const label = String(value || '').trim().replace(/^department of\s+/i, '').replace(/\s+/g, ' ');
  if (!label || /^department not (set|specified)$/i.test(label)) return 'Department not set';
  const category = departmentCategory(label);
  return category === 'Department not set' ? label : category;
}

function LecturerWorkloadRow({ lecturer, editing, disabled, saving, onSave }) {
  const [available, setAvailable] = useState(lecturer.isAvailable);
  const [capacity, setCapacity] = useState(String(lecturer.capacity));
  const changed = capacity === '' || available !== lecturer.isAvailable || Number(capacity) !== lecturer.capacity;
  const overLimit = lecturer.assigned > lecturer.capacity;
  const excluded = !lecturer.isAvailable || lecturer.capacity === 0;
  const workloadDescription = `${lecturer.assigned} saved assignments, ${lecturer.published} published. Limit ${lecturer.capacity}.`;
  const fill = lecturer.capacity > 0 ? Math.min(100, lecturer.assigned / lecturer.capacity * 100) : lecturer.assigned > 0 ? 100 : 0;

  return (
    <article className={`panel-workload-person${overLimit ? ' is-over-limit' : ''}`}>
      <div className="panel-workload-person-heading">
        <label className="panel-workload-identity">
          {editing && <input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)}
            disabled={disabled} aria-label={`${lecturer.name} available for panels`} />}
          <strong className="panel-workload-name">{lecturer.name}</strong>
        </label>
        <div className="panel-workload-summary">
          <div className="panel-workload-meter" role="meter" aria-label={`${lecturer.name} panel workload`}
            aria-valuemin={0} aria-valuemax={Math.max(lecturer.capacity, lecturer.assigned, 1)}
            aria-valuenow={lecturer.assigned} aria-valuetext={workloadDescription}>
            <i style={{ width: `${fill}%` }} />
          </div>
          <span className="panel-workload-value" title={workloadDescription}>
            <b>{lecturer.assigned}</b><span className="panel-workload-limit">/{lecturer.capacity}</span>
          </span>
        </div>
      </div>
      {(excluded || overLimit) && <div className="panel-workload-flags">
        {excluded && <span>{!lecturer.isAvailable ? 'Unavailable' : 'Excluded'}</span>}
        {overLimit && <span className="panel-workload-warning">Over limit</span>}
      </div>}
      <form className="panel-workload-inline-settings" hidden={!editing} aria-label={`Settings for ${lecturer.name}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled && changed) onSave(lecturer.id, { is_available: available, max_panel_load: Number(capacity) });
        }}>
        <label className="panel-workload-capacity">Limit
          <input type="number" min="0" max="500" step="1" required value={capacity}
            onChange={(event) => setCapacity(event.target.value)} disabled={disabled}
            aria-label={`${lecturer.name} panel capacity`} title="Maximum panel assignments. Zero excludes new assignments." />
        </label>
        <button type="submit" className="secondary-btn" disabled={disabled || !changed}>{saving ? 'Saving…' : 'Save'}</button>
      </form>
    </article>
  );
}

export default function PanelLecturerWorkload({ workload, busy, loading, workingAction, onSave }) {
  const [editingDepartments, setEditingDepartments] = useState({});
  const [expandedDepartments, setExpandedDepartments] = useState({});
  const sectionId = useId();
  const groups = useMemo(() => {
    const departments = new Map();
    workload.forEach((lecturer) => {
      const label = departmentLabel(lecturer.area);
      const key = label.toLowerCase();
      if (!departments.has(key)) departments.set(key, { label, lecturers: [] });
      departments.get(key).lecturers.push(lecturer);
    });
    const order = (label) => label === 'Department not set' ? projectDepartments.length + 1
      : projectDepartments.includes(label) ? projectDepartments.indexOf(label) : projectDepartments.length;
    return [...departments.values()].sort((a, b) => order(a.label) - order(b.label) || a.label.localeCompare(b.label))
      .map((group) => ({ ...group, lecturers: group.lecturers.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) }));
  }, [workload]);

  return (
    <Card className="panel-workload-card panel-grouped-workload" aria-labelledby={`${sectionId}-title`}>
      <div className="panel-card-heading">
        <h2 id={`${sectionId}-title`}>Supervisor workload</h2>
      </div>
      <div className="panel-department-groups">
        {groups.map((group, index) => {
          const key = group.label.toLowerCase();
          const expanded = Boolean(expandedDepartments[key]);
          const editing = Boolean(editingDepartments[key]);
          const groupId = `${sectionId}-department-${index}`;
          return <section className="panel-department-group" key={key} aria-labelledby={groupId}>
            <div className="panel-department-heading">
              <h3>
                <button type="button" className="panel-department-toggle" id={groupId}
                  aria-label={group.label} aria-expanded={expanded} aria-controls={`${groupId}-content`}
                  onClick={() => setExpandedDepartments((current) => ({ ...current, [key]: !current[key] }))}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
                  <span className="panel-department-label">{group.label}</span>
                  <span className="panel-department-count" aria-label={`${group.lecturers.length} lecturer${group.lecturers.length === 1 ? '' : 's'}`}>{group.lecturers.length}</span>
                </button>
              </h3>
            </div>
            <div className="panel-department-content" id={`${groupId}-content`} hidden={!expanded}>
              <div className="panel-department-lecturers" id={`${groupId}-lecturers`}>
                {group.lecturers.map((lecturer) => <LecturerWorkloadRow key={`${lecturer.id}-${lecturer.capacity}-${lecturer.isAvailable}`}
                  lecturer={lecturer} editing={editing} disabled={busy}
                  saving={workingAction === `lecturer-${lecturer.id}`} onSave={onSave} />)}
              </div>
              <div className="panel-department-actions">
                <button type="button" className="panel-department-edit"
                  aria-label={editing ? `Close ${group.label} lecturer settings` : `Edit ${group.label} lecturer limits`}
                  aria-controls={`${groupId}-lecturers`} disabled={busy}
                  onClick={() => setEditingDepartments((current) => ({ ...current, [key]: !current[key] }))}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={editing ? 'm6 6 12 12M18 6 6 18' : 'm15 5 4 4M4 20l1-5L16 4a2.8 2.8 0 0 1 4 4L9 19l-5 1Z'} />
                  </svg>
                </button>
              </div>
            </div>
          </section>;
        })}
        {!groups.length && <div className="panel-empty-state">{loading ? 'Loading lecturers…' : 'No lecturers available.'}</div>}
      </div>
    </Card>
  );
}
