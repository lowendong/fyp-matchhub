import { useEffect, useState } from 'react';
import { Badge, Breadcrumb, Card, Field, SectionTitle } from '../components/UI.jsx';
import { deadlineApi } from '../services/api';
import { ACTIVITY_OPTIONS, fromMalaysiaInput, livePolicyState, toMalaysiaInput } from '../services/deadlinePolicy.js';

const emptyEvent = () => ({ title: '', activity_id: 'general', opens_at: '', closes_at: '' });
const editable = event => ({ ...event,
  opens_at: toMalaysiaInput(event.opens_at), closes_at: toMalaysiaInput(event.closes_at), editing: false, saved: event });
const activityLabels = Object.fromEntries(ACTIVITY_OPTIONS);
const tableTime = value => value ? new Date(value).toLocaleString('en-MY', {
  timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) : 'Not set';

function PolicyFields({ value, onChange, disabled = false }) {
  const linked = value.activity_id !== 'general';
  return (
    <div className="deadline-policy-fields">
      <Field label="Event title"><input value={value.title} onChange={event => onChange({ title: event.target.value })} required maxLength={255} disabled={disabled} /></Field>
      <Field label="Linked activity"><select aria-label="Linked activity" value={value.activity_id} disabled={disabled} onChange={event => onChange({ activity_id: event.target.value })}>
        {ACTIVITY_OPTIONS.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></Field>
      <Field label="Opening time"><input type="datetime-local" step="1" required={linked} disabled={disabled || !linked} value={value.opens_at}
        onChange={event => onChange({ opens_at: event.target.value })} /></Field>
      <Field label="Closing time">
        <input aria-label="Closing time" type="datetime-local" step="1" required={linked} disabled={disabled} value={value.closes_at} onChange={event => onChange({ closes_at: event.target.value })} />
      </Field>
    </div>
  );
}

export default function DeadlinePage() {
  const [events, setEvents] = useState([]);
  const [newEvent, setNewEvent] = useState(emptyEvent);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [now, setNow] = useState(Date.now());
  const [expandedEventId, setExpandedEventId] = useState(null);

  async function load() {
    setEvents((await deadlineApi.listForCoordinator()).map(editable));
  }
  useEffect(() => {
    load().catch(loadError => setError(loadError.message)).finally(() => setLoading(false));
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function run(key, action) {
    setBusy(key); setError(''); setSuccess('');
    try { await action(); } catch (actionError) { setError(actionError.message || 'Unable to complete this action.'); }
    finally { setBusy(''); }
  }
  async function save(event, isNew = false) {
    if (!isNew && !event.editing) return;
    const linked = event.activity_id !== 'general';
    const payload = {
      title: event.title.trim(), activity_id: event.activity_id, academic_period_id: event.academic_period_id || null,
      opens_at: linked ? fromMalaysiaInput(event.opens_at) : null,
      closes_at: fromMalaysiaInput(event.closes_at),
      deadline_date: event.deadline_date || (event.closes_at ? event.closes_at.slice(0, 10) : null),
    };
    if (!payload.title) throw Error('Please enter an event title.');
    if (linked && (!payload.opens_at || !payload.closes_at)) throw Error('Select opening and closing times.');
    const saved = isNew ? await deadlineApi.create(payload) : await deadlineApi.update(event.id, payload);
    if (isNew) { setEvents(rows => [...rows, editable(saved)]); setNewEvent(emptyEvent()); }
    else setEvents(rows => rows.map(row => row.id === saved.id ? editable(saved) : row));
    setSuccess('Saved. Submission actions now follow this policy.');
  }
  function deleteEvent(event) {
    const policyNote = event.saved.activity_id !== 'general' ? ' This removes its deadline rules.' : '';
    if (!window.confirm(`Delete "${event.saved.title}"?${policyNote} Existing submissions will be kept.`)) return;
    run(`delete-${event.id}`, async () => {
      await deadlineApi.delete(event.id);
      setEvents(rows => rows.filter(row => row.id !== event.id));
      setExpandedEventId(id => id === event.id ? null : id);
      setSuccess('Event deleted.');
    });
  }

  return (
    <div className="project-browser-page coordinator-module-page deadline-policy-page">
      <section className="project-browser-hero compact-project-hero coordinator-module-hero">
        <div className="project-browser-hero-inner coordinator-hero-inner">
          <div>
            <h1>Deadline</h1>
            <span><Breadcrumb>FYP Coordinator • Deadline</Breadcrumb></span>
          </div>
        </div>
      </section>
      <section className="project-browser-content coordinator-module-content">
      {error && <div className="form-alert error" role="alert">{error}</div>}
      {success && <div className="form-alert success" role="status">{success}</div>}
      <Card>
        <SectionTitle title="Add activity deadline" />
        <form onSubmit={event => { event.preventDefault(); run('create', () => save(newEvent, true)); }}>
          <PolicyFields value={newEvent} disabled={Boolean(busy)} onChange={changes => setNewEvent(value => ({ ...value, ...changes }))} />
          <div className="deadline-form-actions"><button className="primary-btn" disabled={Boolean(busy) || loading}>{busy === 'create' ? 'Saving…' : 'Add Event'}</button></div>
        </form>
      </Card>
      <section className="deadline-policy-list" aria-label="Saved deadline policies">
        <Card>
          <SectionTitle title="Saved activity" />
          {loading ? <p>Loading deadlines…</p> : !events.length ? <p>No deadline events yet.</p> :
            <div className="deadline-table-wrap">
              <table className="deadline-events-table" aria-label="Saved activity">
                <thead><tr>
                  <th scope="col" className="deadline-arrow-cell"><span className="sr-only">Details</span></th>
                  <th scope="col">Event title</th>
                  <th scope="col" className="deadline-activity-cell">Linked activity</th>
                  <th scope="col" className="deadline-time-cell">Closing time</th>
                  <th scope="col" className="deadline-status-cell">Status</th>
                  <th scope="col" className="deadline-delete-cell">Actions</th>
                </tr></thead>
                {events.map(event => {
                  const state = livePolicyState(event.saved, now);
                  const expanded = expandedEventId === event.id;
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
                      <td className="deadline-activity-cell">{activityLabels[event.saved.activity_id] || event.saved.activity_id}</td>
                      <td className="deadline-time-cell">{event.saved.closes_at ? <time dateTime={event.saved.closes_at}>{tableTime(event.saved.closes_at)}</time> : 'Not set'}</td>
                      <td className="deadline-status-cell"><Badge tone={state.can_submit ? 'green' : 'red'}>{state.status}</Badge></td>
                      <td className="deadline-delete-cell"><button type="button" className="danger-btn deadline-delete" aria-label={`Delete ${event.saved.title}`}
                        disabled={Boolean(busy)} onClick={() => deleteEvent(event)}>{busy === `delete-${event.id}` ? 'Deleting…' : 'Delete'}</button></td>
                    </tr>
                    {expanded && <tr className="deadline-detail-row"><td colSpan={6}>
                      <div className="deadline-event-details" id={`deadline-detail-${event.id}`}>
                        <div className="deadline-status-line"><h2>{event.saved.title}</h2><Badge tone={state.can_submit ? 'green' : 'red'}>{state.status}</Badge></div>
                        <form onSubmit={submitEvent => { submitEvent.preventDefault(); if (event.editing && !busy) run(`save-${event.id}`, () => save(event)); }}>
                          <PolicyFields value={event} disabled={!event.editing || Boolean(busy)} onChange={changes => setEvents(rows => rows.map(row => row.id === event.id ? { ...row, ...changes } : row))} />
                          <div className="deadline-form-actions">
                            {event.editing ? <>
                              <button type="button" className="secondary-btn" disabled={Boolean(busy)} onClick={() => {
                                setEvents(rows => rows.map(row => row.id === event.id ? editable(row.saved) : row));
                                setError('');
                              }}>Cancel</button>
                              <button type="submit" className="primary-btn" disabled={Boolean(busy)}>{busy === `save-${event.id}` ? 'Saving…' : 'Save'}</button>
                            </> : <button type="button" className="primary-btn" disabled={Boolean(busy)} onClick={() => {
                              setEvents(rows => rows.map(row => row.id === event.id ? { ...row, editing: true } : row));
                              setError(''); setSuccess('');
                            }}>Edit</button>}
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
