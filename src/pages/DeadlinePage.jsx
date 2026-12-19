import { useEffect, useState } from 'react';
import { Badge, Breadcrumb, Card, Field, SectionTitle } from '../components/UI.jsx';
import { deadlineApi } from '../services/api';
import { ACADEMIC_SUBMISSION_OPTIONS, ACTIVITY_OPTIONS, RANKING_ROUNDS, ROUND_ACTIVITIES, calendarDeadlineStatus, fromMalaysiaInput, toMalaysiaInput } from '../services/deadlinePolicy.js';
import { focusFirstInvalid, getApiFieldErrors } from '../services/formValidation.js';
import { confirmAction, showAlert } from '../services/appDialogs.js';

const emptyEvent = () => ({ title: '', activity_id: 'general', application_round: 1, project_phase: null, opens_at: '', closes_at: '' });
const editable = event => ({ ...event,
  opens_at: toMalaysiaInput(event.opens_at), closes_at: toMalaysiaInput(event.closes_at), editing: false, saved: event });
const academicSubmissionLabels = Object.fromEntries(ACADEMIC_SUBMISSION_OPTIONS);
const activityLabels = { ...Object.fromEntries(ACTIVITY_OPTIONS), ...academicSubmissionLabels };
const projectChoices = { academic_project_1: 1, academic_project_2: 2, academic_projects: null };
const REVIEW_ACTIVITIES = ['lecturer_ranking_review'];
const tableTime = value => value ? new Date(value).toLocaleString('en-MY', {
  timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) : 'Not set';

function PolicyFields({ value, onChange, disabled = false, errors = {} }) {
  const linked = value.activity_id !== 'general';
  const academic = value.project_phase != null || Boolean(academicSubmissionLabels[value.activity_id]);
  const linkedActivity = academic ? (value.project_phase ? `academic_project_${value.project_phase}` : 'academic_projects') : value.activity_id;
  const legacyShared = value.saved?.project_phase == null && academicSubmissionLabels[value.saved?.activity_id];

  function changeLinkedActivity(event) {
    const choice = event.target.value;
    if (Object.hasOwn(projectChoices, choice)) {
      onChange({ activity_id: academic ? value.activity_id : '', project_phase: projectChoices[choice], application_round: 1 });
    } else {
      onChange({ activity_id: choice, project_phase: null, application_round: 1 });
    }
  }

  return (
    <div className="deadline-policy-fields">
      <Field label="Event title" error={errors.title}><input name="title" value={value.title} onChange={event => onChange({ title: event.target.value })} required maxLength={255} disabled={disabled} /></Field>
      <Field label="Linked activity"><select aria-label="Linked activity" value={linkedActivity} disabled={disabled} onChange={changeLinkedActivity}>
        {ACTIVITY_OPTIONS.filter(([id]) => id !== 'general').map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        <option value="academic_project_1">Academic Project 1</option>
        <option value="academic_project_2">Academic Project 2</option>
        {legacyShared && <option value="academic_projects">Academic Projects 1 &amp; 2</option>}
        <option value="general">{activityLabels.general}</option>
      </select></Field>
      <Field label="Opening time" error={errors.opens_at}><input name="opens_at" type="datetime-local" step="1" required={linked} disabled={disabled || !linked} value={value.opens_at}
        onChange={event => onChange({ opens_at: event.target.value })} /></Field>
      <Field label="Closing time" error={errors.closes_at}>
        <input name="closes_at" aria-label="Closing time" type="datetime-local" step="1" required={linked} disabled={disabled} value={value.closes_at} onChange={event => onChange({ closes_at: event.target.value })} />
      </Field>
      {ROUND_ACTIVITIES.includes(value.activity_id) && <Field label="Application round"><select aria-label="Application round" value={value.application_round || 1} disabled={disabled} onChange={event => onChange({ application_round: Number(event.target.value) })}>
        {RANKING_ROUNDS.map(round => <option key={round} value={round}>
          Round {round} — {round === 1 ? 'all eligible students' : 'students without a title only'}
        </option>)}
      </select></Field>}
      {academic && <Field label="Submission type" error={errors.activity_id}><select name="activity_id" value={value.activity_id} required disabled={disabled}
        onChange={event => onChange({ activity_id: event.target.value })}>
        <option value="" disabled>Select a submission type</option>
        {ACADEMIC_SUBMISSION_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></Field>}
    </div>
  );
}

export default function DeadlinePage() {
  const [events, setEvents] = useState([]);
  const [newEvent, setNewEvent] = useState(emptyEvent);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [now, setNow] = useState(Date.now());
  const [expandedEventId, setExpandedEventId] = useState(null);

  async function load() {
    setEvents((await deadlineApi.listForCoordinator()).filter(event => activityLabels[event.activity_id]).map(editable));
  }
  useEffect(() => {
    load().catch(loadError => setError(loadError.message)).finally(() => setLoading(false));
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function run(key, action) {
    setBusy(key); setError('');
    try { await action(); } catch (actionError) { setError(actionError.message || 'Unable to complete this action.'); }
    finally { setBusy(''); }
  }
  function validatePolicy(event) {
    const nextErrors = {};
    const linked = event.activity_id !== 'general';
    if (!event.title.trim()) nextErrors.title = 'Enter an event title.';
    if (linked && !event.opens_at) nextErrors.opens_at = 'Choose an opening date and time.';
    if (linked && !event.closes_at) nextErrors.closes_at = 'Choose a closing date and time.';
    if (!event.activity_id) nextErrors.activity_id = 'Choose a submission type.';
    const candidate = { ...event, id: event.id || Number.MAX_SAFE_INTEGER,
      application_round: ROUND_ACTIVITIES.includes(event.activity_id) ? Number(event.application_round || 1) : 1,
      opens_at: linked ? fromMalaysiaInput(event.opens_at) : null, closes_at: fromMalaysiaInput(event.closes_at) };
    if (candidate.opens_at && candidate.closes_at && Date.parse(candidate.opens_at) >= Date.parse(candidate.closes_at)) {
      nextErrors.closes_at = 'Choose a closing time after the opening time.';
    }
    const rows = [...events.filter(row => row.id !== event.id).map(row => row.saved), candidate];
    const singleWindowActivities = ['student_own_title_submission'];
    const effective = (activity, round, scope) => {
      const matching = rows.filter(row => row.activity_id === activity && (singleWindowActivities.includes(activity) || Number(row.application_round || 1) === round));
      const scoped = matching.filter(row => Number(row.academic_period_id || 0) === scope);
      const candidates = scoped.length ? scoped : matching.filter(row => !row.academic_period_id);
      if (singleWindowActivities.includes(activity)) return candidates.sort((a, b) => (Date.parse(b.opens_at) || 0) - (Date.parse(a.opens_at) || 0) || b.id - a.id)[0];
      return candidates[candidates.length - 1];
    };
    for (const scope of new Set([0, ...rows.map(row => Number(row.academic_period_id || 0))])) {
      for (const round of RANKING_ROUNDS) {
        const review = effective('lecturer_ranking_review', round, scope);
        const submission = effective('student_ranking', round, scope);
        if (review?.opens_at && submission?.closes_at && Date.parse(review.opens_at) < Date.parse(submission.closes_at)) {
          if (review === candidate) nextErrors.opens_at = 'Open lecturer decisions at or after the student submission closes.';
          if (submission === candidate) nextErrors.closes_at = 'Close student submissions at or before lecturer decisions open.';
        }
        if (round === 1) continue;
        const previousRound = round - 1;
        const previousReview = effective('lecturer_ranking_review', previousRound, scope);
        if (previousReview?.closes_at && submission?.opens_at && Date.parse(submission.opens_at) < Date.parse(previousReview.closes_at)) {
          if (previousReview === candidate) nextErrors.closes_at = `Close Round ${previousRound} lecturer decisions at or before Round ${round} opens.`;
          if (submission === candidate) nextErrors.opens_at = `Open Round ${round} at or after Round ${previousRound} lecturer decisions close.`;
        }
      }
    }
    return nextErrors;
  }
  function clearCorrectedErrors(key, value) {
    const remaining = validatePolicy(value);
    setFieldErrors(current => ({ ...current, [key]: Object.fromEntries(Object.keys(current[key] || {}).filter(field => remaining[field]).map(field => [field, remaining[field]])) }));
  }
  async function save(event, isNew = false, formElement) {
    if (!isNew && !event.editing) return;
    const key = isNew ? 'new' : event.id;
    const nextErrors = validatePolicy(event);
    setFieldErrors(current => ({ ...current, [key]: nextErrors }));
    if (Object.keys(nextErrors).length) {
      formElement?.elements.namedItem(Object.keys(nextErrors)[0])?.focus();
      return;
    }
    const linked = event.activity_id !== 'general';
    const payload = {
      title: event.title.trim(), activity_id: event.activity_id, academic_period_id: event.academic_period_id || null,
      application_round: ROUND_ACTIVITIES.includes(event.activity_id) ? Number(event.application_round || 1) : 1,
      project_phase: event.project_phase ?? null,
      opens_at: linked ? fromMalaysiaInput(event.opens_at) : null,
      closes_at: fromMalaysiaInput(event.closes_at),
      deadline_date: event.deadline_date || (event.closes_at ? event.closes_at.slice(0, 10) : null),
    };
    let saved;
    try {
      saved = isNew ? await deadlineApi.create(payload) : await deadlineApi.update(event.id, payload);
    } catch (failure) {
      const inputErrors = getApiFieldErrors(failure, { title: 'title', opens_at: 'opens_at', closes_at: 'closes_at', activity_id: 'activity_id' });
      if (!Object.keys(inputErrors).length) throw failure;
      setFieldErrors(current => ({ ...current, [key]: inputErrors }));
      focusFirstInvalid(formElement);
      return;
    }
    if (isNew) { setEvents(rows => [...rows, editable(saved)]); setNewEvent(emptyEvent()); }
    else setEvents(rows => rows.map(row => row.id === saved.id ? editable(saved) : row));
  }
  function deleteEvent(event) {
    run(`delete-${event.id}`, async () => {
      await deadlineApi.delete(event.id);
      setEvents(rows => rows.filter(row => row.id !== event.id));
      setExpandedEventId(id => id === event.id ? null : id);
      await load();
    });
  }
  function reopenExpiredApplications(event) {
    if (busy || event.editing || !event.saved.can_reopen_expired_applications
      || calendarDeadlineStatus(event.saved) !== 'Open') return;
    run(`reopen-${event.id}`, async () => {
      const count = Number(event.saved.reopenable_applications_count || 0);
      const confirmed = await confirmAction(
        'Reopen applications rejected automatically when the decision deadline expired? They will return to Pending. Manual rejections and approvals will be kept.',
        { confirmLabel: 'Reopen', details: `${event.saved.title}\n${count} ${count === 1 ? 'application' : 'applications'} eligible to reopen.` },
      );
      if (!confirmed) return;
      try {
        const result = await deadlineApi.reopenExpiredApplications(event.id);
        await load();
        const reopened = Number(result.reopened_count || 0);
        const skipped = Number(result.skipped_count || 0);
        await showAlert(`${reopened} ${reopened === 1 ? 'application' : 'applications'} reopened for review.`, {
          tone: 'success',
          details: skipped ? `${skipped} ${skipped === 1 ? 'application was' : 'applications were'} kept unchanged because ${skipped === 1 ? 'it is' : 'they are'} no longer eligible to reopen.` : undefined,
        });
      } catch (failure) {
        await showAlert(failure.message || 'Unable to reopen expired applications.', { tone: 'error' });
      }
    });
  }

  return (
    <div className="project-browser-page coordinator-module-page deadline-policy-page">
      <section className="project-browser-hero compact-project-hero coordinator-module-hero">
        <div className="project-browser-hero-inner coordinator-hero-inner">
          <div>
            <h1>Deadline</h1>
            <span><Breadcrumb>Deadline</Breadcrumb></span>
          </div>
        </div>
      </section>
      <section className="project-browser-content coordinator-module-content">
      {error && <div className="form-alert error" role="alert">{error}</div>}
      <Card>
        <SectionTitle title="Add activity deadline" />
        <form onSubmit={event => { event.preventDefault(); const formElement = event.currentTarget; run('create', () => save(newEvent, true, formElement)); }}>
          <PolicyFields value={newEvent} errors={fieldErrors.new} disabled={Boolean(busy)} onChange={changes => {
            const next = { ...newEvent, ...changes };
            setNewEvent(next);
            clearCorrectedErrors('new', next);
          }} />
          <div className="deadline-form-actions"><button className="primary-btn" disabled={Boolean(busy) || loading}>{busy === 'create' ? 'Saving…' : 'Add Event'}</button></div>
        </form>
      </Card>
      <section className="deadline-policy-list" aria-label="Saved deadline policies">
        <Card>
          <SectionTitle title="Deadline" />
          {loading ? <p>Loading deadlines…</p> : !events.length ? <p>No deadline events yet.</p> :
            <div className="deadline-table-wrap">
              <table className="deadline-events-table" aria-label="Deadline">
                <thead><tr>
                  <th scope="col" className="deadline-arrow-cell"><span className="sr-only">Details</span></th>
                  <th scope="col">Event title</th>
                  <th scope="col" className="deadline-activity-cell">Linked activity</th>
                  <th scope="col" className="deadline-time-cell">Closing time</th>
                  <th scope="col" className="deadline-status-cell">Status</th>
                  <th scope="col" className="deadline-delete-cell"><span className="sr-only">Delete deadline</span></th>
                </tr></thead>
                {events.map(event => {
                  const status = calendarDeadlineStatus(event.saved, now);
                  const statusLabel = status === 'Not open yet' ? 'Upcoming' : status;
                  const statusTone = status === 'Not open yet' ? 'amber' : ['Open', 'Informational'].includes(status) ? 'green' : 'red';
                  const expanded = expandedEventId === event.id;
                  const review = REVIEW_ACTIVITIES.includes(event.saved.activity_id);
                  const expiredCount = Number(event.saved.expired_applications_count || 0);
                  const reopenableCount = Number(event.saved.reopenable_applications_count || 0);
                  const canReopen = status === 'Open' && event.saved.can_reopen_expired_applications && reopenableCount > 0;
                  const reopenHint = event.editing ? 'Save deadline changes before reopening expired applications.'
                    : event.saved.superseded ? 'This is a previous window. Use the current decision deadline to reopen applications.'
                    : status === 'Closed' ? 'Extend and save the closing time to reopen automatically rejected applications.'
                    : status === 'Not open yet' ? 'Applications can be reopened when the saved decision window opens.'
                    : canReopen ? `${reopenableCount} automatically rejected ${reopenableCount === 1 ? 'application can' : 'applications can'} return to Pending.`
                    : event.saved.reopen_reason || (expiredCount ? 'No automatically rejected applications are eligible to reopen.' : 'No automatically rejected applications to reopen.');
                  return <tbody key={event.id} data-deadline-id={event.id}>
                    <tr className={`deadline-event-row${expanded ? ' expanded' : ''}`}>
                      <td className="deadline-arrow-cell">
                        <button type="button" className="deadline-toggle" aria-expanded={expanded} aria-controls={`deadline-detail-${event.id}`}
                          aria-label={`${expanded ? 'Hide' : 'Show'} details for ${event.saved.title}`}
                          disabled={Boolean(busy)}
                          onClick={() => setExpandedEventId(expanded ? null : event.id)}>
                          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
                        </button>
                      </td>
                      <th scope="row" className="deadline-title-cell">{event.saved.title}</th>
                      <td className="deadline-activity-cell">
                        <div className="deadline-activity-label">
                          <span>{activityLabels[event.saved.activity_id] || event.saved.activity_id}</span>
                          {ROUND_ACTIVITIES.includes(event.saved.activity_id) && <Badge tone="blue">Round {event.saved.application_round || 1}</Badge>}
                          {academicSubmissionLabels[event.saved.activity_id] && <Badge tone="blue">
                            {event.saved.project_phase ? `Academic Project ${event.saved.project_phase}` : 'Academic Projects 1 & 2'}
                          </Badge>}
                        </div>
                      </td>
                      <td className="deadline-time-cell">{event.saved.closes_at ? <time dateTime={event.saved.closes_at}>{tableTime(event.saved.closes_at)}</time> : 'Not set'}</td>
                      <td className="deadline-status-cell"><Badge tone={statusTone}>{statusLabel}</Badge></td>
                      <td className="deadline-delete-cell"><button type="button" className="deadline-delete" aria-label={`Delete ${event.saved.title}`} title={`Delete ${event.saved.title}`}
                        aria-busy={busy === `delete-${event.id}`} disabled={Boolean(busy)} onClick={() => deleteEvent(event)}>
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6l-1 14H6L5 6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M10 10v6M14 10v6" /></svg>
                      </button></td>
                    </tr>
                    {expanded && <tr className="deadline-detail-row"><td colSpan={6}>
                      <div className="deadline-event-details" id={`deadline-detail-${event.id}`}>
                        <div className="deadline-status-line"><h2>{event.saved.title}</h2><Badge tone={statusTone}>{statusLabel}</Badge></div>
                        <form onSubmit={submitEvent => { submitEvent.preventDefault(); const formElement = submitEvent.currentTarget; if (event.editing && !busy) run(`save-${event.id}`, () => save(event, false, formElement)); }}>
                          <PolicyFields value={event} errors={fieldErrors[event.id]} disabled={!event.editing || Boolean(busy)} onChange={changes => {
                            const next = { ...event, ...changes };
                            setEvents(rows => rows.map(row => row.id === event.id ? next : row));
                            clearCorrectedErrors(event.id, next);
                          }} />
                          <div className={`deadline-form-actions${review ? ' deadline-reopen-actions' : ''}`}>
                            {review && <p className="deadline-reopen-hint" id={`deadline-reopen-hint-${event.id}`}>{reopenHint}</p>}
                            {event.editing ? <>
                              <button type="button" className="secondary-btn" disabled={Boolean(busy)} onClick={() => {
                                setEvents(rows => rows.map(row => row.id === event.id ? editable(row.saved) : row));
                                setFieldErrors(current => ({ ...current, [event.id]: {} }));
                                setError('');
                              }}>Cancel</button>
                              <button type="submit" className="primary-btn" disabled={Boolean(busy)}>{busy === `save-${event.id}` ? 'Saving…' : 'Save'}</button>
                            </> : <>
                              {review && <button type="button" className="secondary-btn" aria-describedby={`deadline-reopen-hint-${event.id}`}
                                disabled={Boolean(busy) || !canReopen} onClick={() => reopenExpiredApplications(event)}>
                                {busy === `reopen-${event.id}` ? 'Reopening…' : 'Reopen expired applications'}
                              </button>}
                              <button type="button" className="primary-btn" disabled={Boolean(busy)} onClick={clickEvent => {
                                clickEvent.preventDefault();
                                setEvents(rows => rows.map(row => row.id === event.id ? { ...row, editing: true } : row));
                                setError('');
                              }}>Edit</button></>}
                          </div>
                        </form>
                      </div>
                    </td></tr>}
                  </tbody>;
                })}
              </table>
            </div>}
        </Card>
      </section>
      </section>
    </div>
  );
}
